import PaymentStatus from "../_components/payment-status";

export const metadata = {
  title: "WPU Cafe | Status Pembayaran",
};

/**
 * URL lama redirect Snap tetap dipertahankan, tetapi judul halaman sengaja
 * netral. Label "Payment Success" hanya muncul setelah Midtrans mengonfirmasi
 * transaksi benar-benar settlement.
 */
export default function SuccessPage() {
  return <PaymentStatus />;
}
