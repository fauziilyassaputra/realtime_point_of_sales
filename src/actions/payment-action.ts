"use server";

import { createClient } from "@/lib/supabase/server";
import { FormState } from "@/types/general";
import {
  describeMidtransError,
  findLatestPaymentOrderId,
  getBaseOrderId,
  isMidtransConfigured,
  resolvePaymentState,
  type PaymentStatus,
  type ResolvedPaymentState,
} from "@/lib/midtrans";
import { revalidatePath } from "next/cache";

export type VerifyPaymentResult = {
  status: "success" | "error";
  paymentStatus?: PaymentStatus;
  orderStatus?: string;
  tableId?: number | null;
  transactionStatus?: string | null;
  paymentType?: string | null;
  grossAmount?: string | null;
  message?: string;
};

/**
 * Sumber kebenaran status pembayaran ada di Midtrans, bukan pada query string
 * halaman redirect. Fungsi ini menanyakan status transaksi langsung ke API
 * Midtrans supaya order tidak pernah dianggap "settled" tanpa pembayaran nyata.
 */
export async function verifyPayment(
  prevState: FormState,
  formData: FormData
): Promise<VerifyPaymentResult> {
  const orderId = formData.get("order_id");

  if (!orderId) {
    return { status: "error", paymentStatus: "unknown", message: "Order ID kosong." };
  }

  if (!isMidtransConfigured()) {
    return {
      status: "error",
      paymentStatus: "unknown",
      message: "Kredensial Midtrans belum dikonfigurasi.",
    };
  }

  const supabase = await createClient();

  // Order dicari lewat order_id asli ATAU order_id Midtrans percobaan
  // terakhir (…-R2, -R3). Tanpa ini, pembayaran yang berhasil pada percobaan
  // ulang tidak akan pernah menandai order sebagai lunas.
  const orderSelect = "id, order_id, table_id, payment_order_id";
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select(orderSelect)
    .eq("order_id", orderId)
    .single();

  // migration 007 belum dijalankan: ambil order tanpa kolom baru, lalu cari
  // order_id percobaan terakhir langsung ke Midtrans.
  const { data: legacyOrder } =
    orderError?.code === "42703"
      ? await supabase
          .from("orders")
          .select("id, order_id, table_id")
          .eq("order_id", orderId)
          .single()
      : { data: null };

  const orderRecord = ((order ?? legacyOrder) ?? null) as {
    id: number;
    order_id: string;
    table_id: number | null;
    payment_order_id?: string | null;
  } | null;

  const latestPaymentOrderId =
    orderError?.code === "42703"
      ? await findLatestPaymentOrderId(`${orderId}`)
      : orderRecord?.payment_order_id;

  // Semua order_id yang mungkin dipakai di Midtrans: percobaan terakhir lebih
  // dulu, lalu order_id asli (kompatibel dengan order lama).
  let paymentState: ResolvedPaymentState;

  try {
    paymentState = await resolvePaymentState([
      latestPaymentOrderId,
      `${orderId}`,
      getBaseOrderId(`${orderId}`),
    ]);
  } catch (error) {
    return {
      status: "error",
      paymentStatus: "unknown",
      message: describeMidtransError(
        error,
        "Gagal memeriksa status pembayaran ke Midtrans."
      ),
    };
  }

  const { transaction, status: paymentStatus } = paymentState;

  // `null` = Midtrans tidak mengenali order ini sama sekali. Ini kondisi normal
  // ketika user menutup halaman Snap sebelum benar-benar memilih pembayaran.
  if (!transaction) {
    return {
      status: "success",
      paymentStatus: "not_found",
      transactionStatus: null,
      message: "Transaksi belum pernah dibuat.",
    };
  }

  const baseResult = {
    transactionStatus: transaction.transaction_status ?? null,
    paymentType: transaction.payment_type ?? null,
    grossAmount: transaction.gross_amount ?? null,
  };

  if (paymentStatus !== "settled") {
    return { status: "success", paymentStatus, ...baseResult };
  }

  if (!orderRecord) {
    return {
      status: "error",
      paymentStatus: "unknown",
      message: "Order tidak ditemukan.",
    };
  }

  // idempotent: aman dipanggil berulang kali
  await supabase
    .from("orders")
    .update({ status: "settled" })
    .eq("id", orderRecord.id);

  if (orderRecord.table_id) {
    await supabase
      .from("tables")
      .update({ status: "available" })
      .eq("id", orderRecord.table_id);
  }

  revalidatePath(`/order/${orderRecord.order_id ?? orderId}`);
  revalidatePath("/order");

  return {
    status: "success",
    paymentStatus: "settled",
    orderStatus: "settled",
    tableId: orderRecord.table_id,
    ...baseResult,
  };
}
