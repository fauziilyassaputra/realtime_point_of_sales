"use client";
import { Button } from "@/components/ui/button";
import { verifyPayment } from "@/actions/payment-action";
import { INITIAL_STATE_ACTION } from "@/constants/general-constant";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle, Clock, Loader2, RefreshCw, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

/**
 * Halaman ini TIDAK memutuskan apa pun dari query string redirect Snap.
 * Status resmi selalu ditanyakan ulang ke Midtrans lewat `verifyPayment`,
 * sehingga halaman tidak pernah menampilkan "lunas" untuk order yang belum
 * benar-benar dibayar (mis. user menutup popup Snap).
 */
export default function PaymentStatus() {
  const searchParams = useSearchParams();
  const order_id = searchParams.get("order_id");
  const hasVerified = useRef(false);

  const { mutate, isPending, data } = useMutation({
    mutationKey: ["verifyPayment", order_id],
    mutationFn: async () => {
      const formData = new FormData();
      formData.append("order_id", order_id || "");
      return verifyPayment(INITIAL_STATE_ACTION, formData);
    },
  });

  const verify = useCallback(() => mutate(), [mutate]);

  useEffect(() => {
    // guard: jangan verifikasi ulang pada re-render / StrictMode
    if (!order_id || hasVerified.current) return;
    hasVerified.current = true;
    verify();
  }, [order_id, verify]);

  const orderLink = order_id ? `/order/${order_id}` : "/order";

  if (!order_id) {
    return (
      <div className="w-full flex flex-col justify-center items-center gap-4">
        <XCircle className="size-16 text-red-400" />
        <h1 className="text-2xl font-bold">Order ID Tidak Ditemukan</h1>
        <p className="text-sm text-muted-foreground text-center">
          Halaman ini membutuhkan parameter <code>order_id</code>.
        </p>
        <Link href="/order">
          <Button> Back To Order </Button>
        </Link>
      </div>
    );
  }

  if (isPending || !data) {
    return (
      <div className="w-full flex flex-col justify-center items-center gap-4">
        <Loader2 className="size-16 text-muted-foreground animate-spin" />
        <h1 className="text-2xl font-bold">Memeriksa pembayaran...</h1>
        <p className="text-sm text-muted-foreground text-center">
          Mohon tunggu, kami sedang memverifikasi status pembayaran ke Midtrans.
        </p>
      </div>
    );
  }

  // Gagal verifikasi (mis. kredensial / jaringan) -> jangan klaim sukses
  if (data.status === "error") {
    return (
      <div className="w-full flex flex-col justify-center items-center gap-4">
        <XCircle className="size-16 text-amber-500" />
        <h1 className="text-2xl font-bold">Status Belum Dapat Dipastikan</h1>
        <p className="text-sm text-muted-foreground text-center">
          {data.message ?? "Gagal memverifikasi pembayaran."}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={verify}>
            <RefreshCw /> Cek Ulang
          </Button>
          <Link href={orderLink}>
            <Button> Cek Detail Order </Button>
          </Link>
        </div>
      </div>
    );
  }

  // Belum dibayar: user menutup halaman Snap, masih pending, kedaluwarsa, dsb.
  if (data.paymentStatus !== "settled") {
    const isFailed = data.paymentStatus === "failed";
    const isNotFound = data.paymentStatus === "not_found";

    return (
      <div className="w-full flex flex-col justify-center items-center gap-4">
        {isFailed ? (
          <XCircle className="size-16 text-red-400" />
        ) : (
          <Clock className="size-16 text-amber-500" />
        )}
        <h1 className="text-2xl font-bold">
          {isFailed ? "Payment Failed" : "Payment Not Completed"}
        </h1>
        <p className="text-sm text-muted-foreground text-center">
          {isFailed
            ? "Transaksi ditolak, dibatalkan, atau kedaluwarsa."
            : isNotFound
            ? "Belum ada transaksi yang dibuat untuk order ini. Pembayaran Anda belum masuk."
            : "Pembayaran belum diselesaikan. Order Anda belum lunas."}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={verify}>
            <RefreshCw /> Cek Ulang
          </Button>
          <Link href={orderLink}>
            <Button> Back To Order </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col justify-center items-center gap-4">
      <CheckCircle className="size-16 text-green-400" />
      <h1 className="text-2xl font-bold">Payment Success</h1>
      <p className="text-sm text-muted-foreground text-center">
        Pembayaran terverifikasi di Midtrans. Order Anda sudah lunas.
      </p>
      <Link href="/order">
        <Button> Back To Order </Button>
      </Link>
    </div>
  );
}