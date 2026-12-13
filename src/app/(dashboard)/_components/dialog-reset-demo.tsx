"use client";

import { INITIAL_STATE_ACTION } from "@/constants/general-constant";
import { ResetDemoState } from "@/types/order";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Dialog konfirmasi reset data demo.
 *
 * Dipakai dua tempat dengan satu implementasi:
 *   - scope "guest" (banner mode demo)  -> hapus order demo milik sendiri
 *   - scope "admin" (dashboard admin)   -> hapus seluruh order demo
 * Action-nya dikirim dari pemanggil agar komponen ini tidak bergantung pada
 * salah satu role.
 */
export default function DialogResetDemo({
  open,
  onOpenChange,
  action,
  scope,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: (
    prevState: ResetDemoState,
    formData: FormData,
  ) => Promise<ResetDemoState>;
  scope: "guest" | "admin";
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [resetState, resetAction, isPendingReset] = useActionState(
    action,
    INITIAL_STATE_ACTION as ResetDemoState,
  );

  const isAdminScope = scope === "admin";

  useEffect(() => {
    if (resetState?.status === "error") {
      toast.error("Reset data demo gagal", {
        description: resetState.errors?._form?.[0],
      });
    }

    if (resetState?.status === "success") {
      const deleted = resetState.data?.deleted ?? 0;

      toast.success(
        deleted > 0
          ? `${deleted} order demo dihapus`
          : "Tidak ada order demo untuk dihapus",
      );

      // Server component di-refresh lewat revalidatePath, sedangkan data yang
      // di-fetch client lewat React Query perlu di-invalidate manual karena
      // provider mematikan refetchOnMount / refetchOnWindowFocus.
      [
        ["orders"],
        ["active-orders"],
        ["tables"],
        ["all-tables"],
        ["order"],
        ["orders_menu"],
        ["orders-per-day"],
        ["revenue"],
        ["total-order"],
        ["last-order"],
      ].forEach((queryKey) => {
        queryClient.invalidateQueries({ queryKey });
      });

      onOpenChange(false);
      router.refresh();
    }
  }, [resetState]);

  const onSubmit = () => {
    startTransition(() => {
      resetAction(new FormData());
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <form className="grid gap-6">
          <DialogHeader>
            <DialogTitle>Reset data demo</DialogTitle>
            <DialogDescription>
              {isAdminScope ? (
                <>
                  Semua order demo dari <b>seluruh akun guest</b> akan dihapus
                  permanen. Order asli (non-demo) tidak tersentuh.
                </>
              ) : (
                <>
                  Semua order demo milik akun ini beserta itemnya akan dihapus.
                  Meja, menu, dan data asli tidak berubah.
                </>
              )}{" "}
              Tindakan ini tidak bisa dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant={isAdminScope ? "destructive" : "default"}
              type="button"
              onClick={onSubmit}
              disabled={isPendingReset}
            >
              {isPendingReset ? (
                <>
                  <Loader2 className="animate-spin" /> Mereset...
                </>
              ) : (
                <>
                  {isAdminScope ? <TriangleAlert /> : <RotateCcw />} Reset
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
