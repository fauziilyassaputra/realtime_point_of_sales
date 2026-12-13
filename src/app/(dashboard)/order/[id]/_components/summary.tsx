import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { usePricing } from "@/hooks/use-pricing";
import { convertIDR } from "@/lib/utils";
import { Menu } from "@/validations/menu-validation";
import { startTransition, useActionState, useEffect, useMemo } from "react";
import { generatePayment } from "../../actions";
import { INITIAL_STATE_GENERATE_PAYMENT } from "@/constants/order-constant";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Info, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth-store";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { usePermission } from "@/hooks/use-permission";

export default function Summary({
  order,
  orderMenu,
  id,
}: {
  order: {
    customer_name: string;
    tables: { name: string }[];
    status: string;
    payment_token: string;
    payment_order_id?: string | null;
  };
  orderMenu:
    | {
        menus: Menu;
        quantity: number;
        status: string;
        nominal: number;
      }[]
    | null
    | undefined;
  id: string;
}) {
  const { service, tax, totalPrice, grandTotal } = usePricing(orderMenu);
  const profile = useAuthStore((state) => state.profile);
  const { can } = usePermission();
  const canPay = can("payment");
  const router = useRouter();
  const queryClient = useQueryClient();
  const isAllServed = useMemo(() => {
    return orderMenu?.every((item) => item.status === "served");
  }, [orderMenu]);

  // true setelah user menutup / gagal di halaman Midtrans -> tombol pay tetap
  // bisa dipakai untuk mencoba lagi (dan diberi keterangan)
  const [didCloseSnap, setDidCloseSnap] = useState(false);
  // mencegah satu klik menghasilkan lebih dari satu sesi pembayaran
  const isSubmittingRef = useRef(false);

  const [
    genereratePaymentState,
    generatePaymentAction,
    isPendingGeneratePayment,
  ] = useActionState(generatePayment, INITIAL_STATE_GENERATE_PAYMENT);

  const isRetryable =
    didCloseSnap || genereratePaymentState?.status === "error";

  // Satu-satunya tempat yang menentukan lunas/tidak: halaman status yang
  // menanyakan ulang ke Midtrans. Query string redirect Snap tidak dipercaya.
  const goToPaymentStatus = () => {
    router.push(`/payment/status?order_id=${encodeURIComponent(id)}`);
    router.refresh();
  };

  // Snap.js hanya memanggil SATU callback. Popup yang ditutup memicu `onClose`,
  // bukan `onSuccess`, jadi order tidak akan pernah dianggap lunas dari sini.
  // Status resmi tetap diverifikasi ulang di halaman /payment/status.
  const handlePayWithSnap = (paymentToken: string) => {
    if (!paymentToken) return;

    if (typeof window === "undefined" || !window.snap) {
      toast.error("Payment gateway belum siap", {
        description: "Snap.js Midtrans belum termuat, coba lagi beberapa saat.",
      });
      return;
    }

    window.snap.pay(paymentToken, {
      onSuccess: () => {
        setDidCloseSnap(false);
        toast.success("Pembayaran berhasil", {
          description: "Status pembayaran sedang diverifikasi.",
        });
        goToPaymentStatus();
      },
      onPending: () => {
        setDidCloseSnap(true);
        toast.info("Pembayaran belum diselesaikan", {
          description:
            "Selesaikan pembayaran untuk melunasi order ini, atau tekan pay untuk membuka kembali halaman pembayaran.",
        });
        queryClient.invalidateQueries({ queryKey: ["order", id] });
        router.refresh();
      },
      onError: () => {
        setDidCloseSnap(true);
        toast.error("Pembayaran gagal", {
          description:
            "Terjadi kesalahan saat memproses pembayaran. Tekan pay untuk mencoba lagi.",
        });
        queryClient.invalidateQueries({ queryKey: ["order", id] });
        router.refresh();
      },
      onClose: () => {
        // User menutup halaman pembayaran tanpa membayar. Order TIDAK dianggap
        // lunas dan tombol "pay" langsung bisa dipakai lagi: sesi pembayaran
        // yang masih aktif akan dibuka ulang oleh server.
        setDidCloseSnap(true);
        toast.warning("Pembayaran dibatalkan", {
          description:
            "Anda menutup halaman pembayaran. Tekan pay untuk melanjutkan pembayaran.",
        });
        queryClient.invalidateQueries({ queryKey: ["order", id] });
        router.refresh();
      },
    });
  };

  const handleGeneratePayment = () => {
    // cegah request ganda: satu klik = satu sesi pembayaran
    if (isSubmittingRef.current || isPendingGeneratePayment) return;
    isSubmittingRef.current = true;
    setDidCloseSnap(false);

    const formData = new FormData();
    formData.append("id", id || "");
    formData.append("gross_amount", grandTotal.toString());
    formData.append("customer_name", order?.customer_name || "");
    formData.append("payment_token", order?.payment_token || "");
    startTransition(() => {
      generatePaymentAction(formData);
    });
  };

  useEffect(() => {
    // request sudah selesai: klik berikutnya boleh diteruskan
    if (!isPendingGeneratePayment) isSubmittingRef.current = false;
  }, [isPendingGeneratePayment]);

  useEffect(() => {
    if (genereratePaymentState?.status === "error") {
      toast.error("Generate Payment Failed ", {
        description: genereratePaymentState.errors?._form?.[0],
      });
    }

    if (genereratePaymentState?.status === "success") {
      handlePayWithSnap(genereratePaymentState.data.payment_token);
    }

    // order sudah dibayar sebelumnya: jangan buka Snap lagi
    if (genereratePaymentState?.status === "paid") {
      toast.success("Order ini sudah dibayar", {
        description: "Status pembayaran telah diperbarui.",
      });
      queryClient.invalidateQueries({ queryKey: ["order", id] });
      goToPaymentStatus();
    }
  }, [genereratePaymentState]);

  return (
    <Card className="w-full shadow-sm">
      <CardContent className="space-y-4">
        <h3 className="text-lg font-semibold">Customer Information</h3>
        {order && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={order?.customer_name} disabled />
            </div>
            <div className="space-y-2">
              <Label>Table</Label>
              <Input
                value={
                  (order?.tables as unknown as { name: string })?.name ||
                  "Takeaway"
                }
                disabled
              />
            </div>
          </div>
        )}
        <Separator />
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Order Summary</h3>
          <div className="flex justify-between items-center">
            <p className="text-sm">Subtotal</p>
            <p className="text-sm"> {convertIDR(totalPrice)} </p>
          </div>
          <div className="flex justify-between items-center">
            <p className="text-sm">Tax (12%)</p>
            <p className="text-sm"> {convertIDR(tax)} </p>
          </div>
          <div className="flex justify-between items-center">
            <p className="text-sm">Service (5%)</p>
            <p className="text-sm"> {convertIDR(service)} </p>
          </div>
          <Separator />
          <div className="flex justify-between items-center">
            <p className="text-lg font-semibold ">Total</p>
            <p className="text-lg font-semibold"> {convertIDR(grandTotal)} </p>
          </div>
          {order?.status === "process" && !canPay && (
            <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
              Pembayaran dinonaktifkan pada mode demo.
            </p>
          )}
          {order?.status === "process" && canPay && (
            <div className="space-y-2">
              {isRetryable && (
                <p className="flex items-start gap-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Pembayaran belum selesai. Tekan <b>pay</b> untuk membuka
                    kembali halaman pembayaran.
                  </span>
                </p>
              )}
              <Button
                type="button"
                onClick={handleGeneratePayment}
                disabled={
                  !isAllServed ||
                  isPendingGeneratePayment ||
                  orderMenu?.length === 0
                }
                className="w-full font-semibold bg-teal-500 hover:bg-teal-600 text-white cursor-pointer"
              >
                {isPendingGeneratePayment ? (
                  <Loader2 className="animate-spin" />
                ) : isRetryable ? (
                  "pay again"
                ) : (
                  "pay"
                )}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
