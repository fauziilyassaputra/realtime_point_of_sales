import midtrans from "midtrans-client";
import { createHash, timingSafeEqual } from "crypto";
import { environment } from "@/configs/environment";

export const MIDTRANS_IS_PRODUCTION = false;

// Midtrans membatasi panjang order_id maksimal 50 karakter.
export const MIDTRANS_ORDER_ID_MAX_LENGTH = 50;

// Jumlah order_id cadangan (…-R2, -R3, …) yang dicoba saat Midtrans menolak
// karena order_id sudah dipakai transaksi lain.
const MAX_SNAP_SESSION_RETRY = 5;

export function isMidtransConfigured() {
  return Boolean(
    environment.MIDTRANS_SERVER_KEY && environment.MIDTRANS_CLIENT_KEY
  );
}

export function createMidtransSnap() {
  return new midtrans.Snap({
    isProduction: MIDTRANS_IS_PRODUCTION,
    serverKey: environment.MIDTRANS_SERVER_KEY,
  });
}

export function createMidtransCoreApi() {
  return new midtrans.CoreApi({
    isProduction: MIDTRANS_IS_PRODUCTION,
    serverKey: environment.MIDTRANS_SERVER_KEY,
  });
}

/**
 * settled   : sudah dibayar
 * pending   : transaksi ada tapi belum dibayar
 * failed    : ditolak / dibatalkan / kedaluwarsa
 * not_found : transaksi belum pernah dibuat
 * unknown   : status lain (refund, authorize, dsb) -> jangan buat transaksi baru
 */
export type PaymentStatus =
  | "settled"
  | "pending"
  | "failed"
  | "not_found"
  | "unknown";

const FAILED_TRANSACTION_STATUS = new Set([
  "deny",
  "cancel",
  "expire",
  "failure",
]);

export type MidtransTransactionResponse = {
  transaction_status?: string;
  fraud_status?: string;
  status_code?: string | number;
  status_message?: string;
  order_id?: string;
  transaction_id?: string;
  payment_type?: string;
  gross_amount?: string;
  expiry_time?: string;
};

/**
 * Midtrans mengirim `expiry_time` dalam WIB tanpa zona waktu, contoh
 * "2026-11-30 20:36:24". Transaksi seperti ini sudah tidak bisa dibayar
 * walaupun statusnya masih `pending`, jadi dianggap gagal supaya tombol pay
 * bisa menerbitkan sesi pembayaran baru.
 */
export function isTransactionExpired(
  transaction?: MidtransTransactionResponse | null
) {
  const expiryTime = transaction?.expiry_time;

  if (!expiryTime) return false;

  // "2026-11-30 20:36:24" (WIB) atau "2026-11-30 20:36:24 +0700"
  const normalized = expiryTime
    .trim()
    .replace(/\s+([+-]\d{2}:?\d{2})$/, "$1")
    .replace(" ", "T");
  const withOffset = /[+-]\d{2}:?\d{2}$|Z$/i.test(normalized)
    ? normalized
    : `${normalized}+07:00`;
  const expiryDate = new Date(withOffset);

  if (Number.isNaN(expiryDate.getTime())) return false;

  return expiryDate.getTime() <= Date.now();
}

export function normalizePaymentStatus(
  transaction?: MidtransTransactionResponse | null
): PaymentStatus {
  const transactionStatus = transaction?.transaction_status;

  if (!transactionStatus) return "unknown";

  // kartu kredit: capture baru lunas jika fraud_status bukan "challenge"
  if (transactionStatus === "capture") {
    return transaction?.fraud_status === "challenge" ? "pending" : "settled";
  }

  if (transactionStatus === "settlement") return "settled";

  if (FAILED_TRANSACTION_STATUS.has(transactionStatus)) return "failed";

  if (transactionStatus === "pending" || transactionStatus === "authorize") {
    return "pending";
  }

  return "unknown";
}

type MidtransErrorLike = {
  httpStatusCode?: unknown;
  ApiResponse?: {
    status_code?: unknown;
    status_message?: string;
    error_messages?: string[];
    error?: string;
  };
};

/**
 * Midtrans membalas HTTP 200 dengan `status_code: "404"` di body ketika
 * transaksi belum pernah dibuat (mis. user menutup halaman Snap sebelum
 * memilih metode pembayaran). midtrans-client melempar error dengan
 * `httpStatusCode` berupa string "404" pada kasus tersebut.
 */
export function isTransactionNotFoundError(error: unknown) {
  const { httpStatusCode, ApiResponse } = (error ?? {}) as MidtransErrorLike;
  return (
    `${httpStatusCode}` === "404" || `${ApiResponse?.status_code}` === "404"
  );
}

function getMidtransErrorMessage(error: unknown) {
  const { ApiResponse } = (error ?? {}) as MidtransErrorLike;
  return [
    ...(ApiResponse?.error_messages ?? []),
    ApiResponse?.error ?? "",
    ApiResponse?.status_message ?? "",
    error instanceof Error ? error.message : "",
  ]
    .join(" ")
    .toLowerCase();
}

/**
 * `order_id` sudah dipakai transaksi lain sehingga Snap menolak membuat sesi
 * baru. Pesan aslinya bisa berupa:
 * - "transaction_details.order_id has already been taken"
 * - "order_id has been paid and utilized, please use another order ID"
 * - "order_id not unique"
 * - HTTP 406 "conflict with the current state of the target resource"
 */
export function isOrderIdTakenError(error: unknown) {
  const { httpStatusCode, ApiResponse } = (error ?? {}) as MidtransErrorLike;

  if (`${httpStatusCode}` === "406" || `${ApiResponse?.status_code}` === "406") {
    return true;
  }

  const message = getMidtransErrorMessage(error);

  return (
    message.includes("already been taken") ||
    message.includes("has been paid and utilized") ||
    message.includes("order_id not unique") ||
    message.includes("order id has been taken")
  );
}

/**
 * order_id Midtrans untuk percobaan ke-`attempt` sebuah order.
 *
 * Percobaan pertama memakai order_id asli (kompatibel dengan order lama),
 * percobaan berikutnya diberi akhiran `-R2`, `-R3`, dst. Midtrans mengunci
 * order_id per transaksi, jadi akhiran ini yang membuat tombol "pay" bisa
 * ditekan ulang tanpa error "order_id has already been taken".
 */
export function buildPaymentOrderId(baseOrderId: string, attempt = 0) {
  const base = `${baseOrderId}`.trim();
  const suffix = attempt > 0 ? `-R${attempt + 1}` : "";

  return `${base}${suffix}`.slice(0, MIDTRANS_ORDER_ID_MAX_LENGTH);
}

/**
 * Kembalikan order_id asli dari order_id Midtrans (buang akhiran percobaan).
 * Dipakai webhook & verifikasi status supaya order tetap ketemu walaupun yang
 * dikirim Midtrans adalah order_id percobaan ke-2/ke-3.
 */
export function getBaseOrderId(paymentOrderId?: string | null) {
  const id = `${paymentOrderId ?? ""}`.trim();

  if (!id) return "";

  return id.replace(/-R\d+$/i, "");
}

/**
 * Indeks percobaan sebuah order_id Midtrans (0 = order_id asli, 1 = …-R2, ...).
 */
export function getPaymentAttemptIndex(paymentOrderId?: string | null) {
  const match = `${paymentOrderId ?? ""}`.match(/-R(\d+)$/i);

  if (!match) return 0;

  return Math.max(Number(match[1]) - 1, 0);
}

/**
 * Tentukan indeks percobaan (order_id) yang harus dipakai untuk sesi pembayaran
 * berikutnya.
 *
 * Aturannya mengikuti penguncian order_id di Midtrans:
 * - order_id percobaan terakhir belum punya transaksi -> boleh dipakai lagi
 *   (membuat sesi baru pada order_id yang sama akan menggantikan token lama).
 * - transaksinya sudah `failed`/`expired` -> order_id terkunci, jadi pakai
 *   order_id percobaan berikutnya (…-R2, -R3, dst).
 */
export function getNextPaymentAttempt({
  state,
  latestOrderId,
}: {
  state: ResolvedPaymentState;
  latestOrderId?: string | null;
}) {
  const latestIndex = getPaymentAttemptIndex(latestOrderId);
  const latestStatus = state.results.find(
    (item) => item.orderId === latestOrderId
  )?.status;

  if (latestStatus === "failed") return latestIndex + 1;

  return latestIndex;
}

export function describeMidtransError(error: unknown, fallback: string) {
  const { ApiResponse } = (error ?? {}) as MidtransErrorLike;
  const apiMessage =
    ApiResponse?.error_messages?.join(", ") || ApiResponse?.error;

  if (apiMessage) return apiMessage;
  if (error instanceof Error && error.message) return error.message;

  return fallback;
}

/**
 * Ambil status transaksi langsung dari Midtrans (source of truth).
 * `null` berarti transaksi belum pernah dibuat untuk order tersebut.
 */
export async function getTransactionStatus(
  orderId: string
): Promise<MidtransTransactionResponse | null> {
  const coreApi = createMidtransCoreApi();

  try {
    return await coreApi.transaction.status(orderId);
  } catch (error) {
    if (isTransactionNotFoundError(error)) return null;
    throw error;
  }
}

// prioritas saat sebuah order punya beberapa order_id Midtrans (percobaan ulang)
const PAYMENT_STATUS_PRIORITY: Record<PaymentStatus, number> = {
  settled: 4,
  pending: 3,
  unknown: 2,
  failed: 1,
  not_found: 0,
};

export type ResolvedPaymentState = {
  status: PaymentStatus;
  /** order_id Midtrans yang punya transaksi terpilih (null = belum ada) */
  paymentOrderId: string | null;
  transaction: MidtransTransactionResponse | null;
  /** hasil pemeriksaan tiap order_id, dipakai untuk menentukan order_id berikutnya */
  results: {
    orderId: string;
    status: PaymentStatus;
    transaction: MidtransTransactionResponse | null;
  }[];
};

/**
 * Tentukan status pembayaran sebuah order dari beberapa order_id Midtrans.
 *
 * Satu order bisa punya lebih dari satu order_id: order_id asli dan order_id
 * percobaan ulang (…-R2, -R3). Yang dipakai adalah status paling menentukan,
 * sehingga pembayaran yang sudah lunas tidak tertutup oleh percobaan yang
 * gagal, dan tagihan yang masih aktif tidak dianggap gagal.
 */
export async function resolvePaymentState(
  orderIds: (string | null | undefined)[]
): Promise<ResolvedPaymentState> {
  const candidates = orderIds.filter(
    (value, index, list): value is string =>
      Boolean(`${value ?? ""}`.trim()) &&
      list.indexOf(value) === index
  );

  const results: ResolvedPaymentState["results"] = [];
  let resolved: ResolvedPaymentState = {
    status: "not_found",
    paymentOrderId: null,
    transaction: null,
    results,
  };

  for (const orderId of candidates) {
    const transaction = await getTransactionStatus(orderId);
    // transaksi pending yang sudah lewat `expiry_time` tidak bisa dibayar lagi
    const status = transaction
      ? isTransactionExpired(transaction)
        ? "failed"
        : normalizePaymentStatus(transaction)
      : "not_found";

    results.push({ orderId, status, transaction });

    if (!transaction) continue;

    if (
      resolved.transaction === null ||
      PAYMENT_STATUS_PRIORITY[status] > PAYMENT_STATUS_PRIORITY[resolved.status]
    ) {
      resolved = {
        status,
        paymentOrderId: transaction.order_id ?? orderId,
        transaction,
        results,
      };
    }
  }

  return resolved;
}

/**
 * Cari order_id Midtrans percobaan terakhir sebuah order dengan menanyakan
 * status ke Midtrans (…-R2, …-R3, dst).
 *
 * Dipakai sebagai cadangan bila kolom `payment_order_id` belum ada di database
 * (migration 007 belum dijalankan), supaya tombol pay tetap bisa diulang.
 */
export async function findLatestPaymentOrderId(orderId: string) {
  const baseOrderId = getBaseOrderId(orderId) || orderId;
  const probes = Array.from({ length: MAX_SNAP_SESSION_RETRY }, (_, index) =>
    buildPaymentOrderId(baseOrderId, index + 1)
  );

  const results = await Promise.all(
    probes.map(async (probeId) => ({
      probeId,
      transaction: await getTransactionStatus(probeId),
    }))
  );

  const existing = results
    .filter((result) => result.transaction)
    .map((result) => result.probeId);

  return existing.length ? existing[existing.length - 1] : baseOrderId;
}

/**
 * Batalkan transaksi yang masih `pending` supaya tagihannya tidak menggantung.
 *
 * Kegagalan di sini tidak fatal: pemanggil tetap membuat sesi pembayaran baru
 * dengan order_id percobaan berikutnya. Transaksi yang belum pernah dibuat
 * (`404`) memang tidak perlu di-expire, jadi tidak dianggap error.
 */
export async function expireTransaction(orderId: string) {
  const coreApi = createMidtransCoreApi();

  try {
    await coreApi.transaction.expire(orderId);
    return true;
  } catch (error) {
    if (!isTransactionNotFoundError(error)) {
      console.error("Midtrans expire transaction gagal", orderId, error);
    }
    return false;
  }
}

export type SnapPaymentSession = {
  token: string;
  redirectUrl: string | null;
  /** order_id yang benar-benar diterima Midtrans (bisa berakhiran -R2, -R3, ...) */
  paymentOrderId: string;
  /** percobaan ke-berapa (0 = percobaan pertama) */
  attempt: number;
};

/**
 * Terbitkan sesi pembayaran Snap yang SELALU bisa dipakai.
 *
 * `orderId` adalah order_id asli order; `startAttempt` adalah indeks percobaan
 * yang dicoba lebih dulu (0 = order_id asli, 1 = …-R2, dst).
 *
 * Pemanggil sudah memastikan transaksi pada `startAttempt` tidak lagi aktif
 * (belum pernah dibuat / sudah gagal / sudah kedaluwarsa). Jika ternyata
 * Midtrans masih menolak karena order_id terpakai, percobaan berikutnya
 * otomatis memakai order_id baru.
 */
export async function createSnapPaymentSession({
  orderId,
  startAttempt = 0,
  grossAmount,
  customerName,
}: {
  orderId: string;
  startAttempt?: number;
  grossAmount: number;
  customerName: string;
}): Promise<SnapPaymentSession> {
  const snap = createMidtransSnap();
  const baseOrderId = getBaseOrderId(orderId);
  const firstAttempt = Math.max(startAttempt, 0);
  const lastAttempt = firstAttempt + MAX_SNAP_SESSION_RETRY;

  for (let current = firstAttempt; current <= lastAttempt; current += 1) {
    const paymentOrderId = buildPaymentOrderId(baseOrderId, current);

    try {
      const result = await snap.createTransaction({
        transaction_details: {
          order_id: paymentOrderId,
          gross_amount: grossAmount,
        },
        customer_details: {
          first_name: customerName,
        },
      });

      if (result?.error_messages?.length) {
        throw Object.assign(new Error(result.error_messages.join(", ")), {
          ApiResponse: { error_messages: result.error_messages },
        });
      }

      return {
        token: `${result.token}`,
        redirectUrl: result.redirect_url ?? null,
        paymentOrderId,
        attempt: current,
      };
    } catch (error) {
      if (isOrderIdTakenError(error) && current < lastAttempt) continue;
      throw error;
    }
  }

  throw new Error("Gagal membuat sesi pembayaran Midtrans.");
}

/**
 * Verifikasi signature HTTP notification Midtrans:
 * sha512(order_id + status_code + gross_amount + server_key)
 */
export function verifyMidtransSignature({
  orderId,
  statusCode,
  grossAmount,
  signatureKey,
}: {
  orderId?: string | null;
  statusCode?: string | null;
  grossAmount?: string | null;
  signatureKey?: string | null;
}) {
  const serverKey = environment.MIDTRANS_SERVER_KEY;

  if (!serverKey || !orderId || !statusCode || !grossAmount || !signatureKey) {
    return false;
  }

  const expected = createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest("hex");

  const expectedBuffer = Buffer.from(expected, "utf8");
  const providedBuffer = Buffer.from(signatureKey, "utf8");

  if (expectedBuffer.length !== providedBuffer.length) return false;

  return timingSafeEqual(expectedBuffer, providedBuffer);
}
