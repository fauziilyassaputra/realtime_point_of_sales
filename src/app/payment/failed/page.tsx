import PaymentStatus from "../_components/payment-status";

export const metadata = {
  title: "WPU Cafe | Status Pembayaran",
};

/**
 * Halaman ini tidak lagi menyimpulkan "failed" dari URL. Status sebenarnya
 * ditanyakan ke Midtrans agar tidak ada order yang salah ditandai.
 */
export default function FailedPage() {
  return <PaymentStatus />;
}
