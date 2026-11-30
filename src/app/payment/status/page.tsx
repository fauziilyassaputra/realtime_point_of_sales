import PaymentStatus from "../_components/payment-status";

export const metadata = {
  title: "WPU Cafe | Status Pembayaran",
};

/**
 * Halaman netral untuk semua hasil pembayaran (settlement, pending, gagal,
 * atau popup Snap yang ditutup). Isi halaman ditentukan oleh verifikasi ke
 * Midtrans, bukan oleh query string redirect.
 */
export default function PaymentStatusPage() {
  return <PaymentStatus />;
}