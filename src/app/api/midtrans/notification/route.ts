import { createClient } from "@/lib/supabase/server";
import {
  getBaseOrderId,
  getTransactionStatus,
  normalizePaymentStatus,
  resolvePaymentState,
  verifyMidtransSignature,
} from "@/lib/midtrans";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

type MidtransNotification = {
  order_id?: string;
  status_code?: string;
  gross_amount?: string;
  signature_key?: string;
  transaction_status?: string;
  fraud_status?: string;
  payment_type?: string;
};

/**
 * Webhook status pembayaran Midtrans.
 *
 * Tanpa endpoint ini, status order hanya berubah ketika user membuka halaman
 * pembayaran. Jika user menutup browser setelah membayar, order akan tertahan
 * di "process" padahal uangnya sudah masuk.
 *
 * Keamanan: `signature_key` diverifikasi, lalu status ditanyakan ulang ke
 * Midtrans (rekomendasi resmi) sehingga body notifikasi tidak dipercaya
 * mentah-mentah.
 */
export async function POST(request: Request) {
  let notification: MidtransNotification;

  try {
    notification = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const orderId = notification.order_id;

  if (!orderId) {
    return NextResponse.json(
      { message: "order_id is required." },
      { status: 400 }
    );
  }

  const isAuthentic = verifyMidtransSignature({
    orderId,
    statusCode: notification.status_code,
    grossAmount: notification.gross_amount,
    signatureKey: notification.signature_key,
  });

  if (!isAuthentic) {
    return NextResponse.json({ message: "Invalid signature." }, { status: 401 });
  }

  let transaction;
  try {
    transaction = await getTransactionStatus(orderId);
  } catch (error) {
    console.error("Midtrans notification: gagal cek status", error);
    return NextResponse.json(
      { message: "Failed to verify transaction status." },
      { status: 502 }
    );
  }

  if (!transaction) {
    return NextResponse.json({ message: "Transaction not found." }, { status: 404 });
  }

  const supabase = await createClient({ isAdmin: true });

  // Notifikasi bisa datang dengan order_id percobaan ulang (…-R2, -R3) karena
  // Midtrans mengunci order_id per transaksi. Order lokal dicari lewat
  // payment_order_id (percobaan terakhir) maupun order_id asli.
  const baseOrderId = getBaseOrderId(orderId);

  const { data: orderByPaymentId, error: paymentIdLookupError } = await supabase
    .from("orders")
    .select("id, order_id, table_id, payment_order_id")
    .eq("payment_order_id", orderId)
    .maybeSingle();

  const { data: orderByOrderId } = orderByPaymentId
    ? { data: null }
    : await supabase
        .from("orders")
        .select("id, order_id, table_id, payment_order_id")
        .eq("order_id", baseOrderId)
        .maybeSingle();

  // migration 007 belum dijalankan: cari order tanpa kolom payment_order_id
  const { data: legacyOrder } =
    !orderByPaymentId && !orderByOrderId && paymentIdLookupError?.code === "42703"
      ? await supabase
          .from("orders")
          .select("id, order_id, table_id")
          .eq("order_id", baseOrderId)
          .maybeSingle()
      : { data: null };

  const order = (orderByPaymentId ?? orderByOrderId ?? legacyOrder) as {
    id: number;
    order_id: string | null;
    table_id: number | null;
    payment_order_id?: string | null;
  } | null;

  if (!order) {
    return NextResponse.json({ message: "Order not found." }, { status: 404 });
  }

  // Status final ditentukan dari seluruh order_id order ini (order_id asli,
  // order_id percobaan terakhir, dan order_id pada notifikasi), bukan hanya
  // dari order_id yang kebetulan dikirim Midtrans.
  let paymentStatus = normalizePaymentStatus(transaction);

  try {
    const resolved = await resolvePaymentState([
      order.payment_order_id,
      orderId,
      order.order_id ?? baseOrderId,
    ]);

    if (resolved.transaction) paymentStatus = resolved.status;
  } catch (error) {
    console.error("Midtrans notification: gagal resolve status", error);
  }

  if (paymentStatus === "settled") {
    // idempotent: Midtrans dapat mengirim notifikasi berulang kali
    await supabase
      .from("orders")
      .update({ status: "settled" })
      .eq("id", order.id);

    if (order.table_id) {
      await supabase
        .from("tables")
        .update({ status: "available" })
        .eq("id", order.table_id);
    }
  }

  revalidatePath(`/order/${order.order_id ?? baseOrderId}`);
  revalidatePath("/order");

  return NextResponse.json({
    message: "OK",
    order_id: orderId,
    payment_status: paymentStatus,
  });
}