"use client";

import { resetDemoOrders } from "@/actions/demo-action";
import { Button } from "@/components/ui/button";
import { isGuestRole } from "@/constants/role-constant";
import { useAuthStore } from "@/stores/auth-store";
import { FlaskConical, RotateCcw } from "lucide-react";
import { useState } from "react";
import DialogResetDemo from "./dialog-reset-demo";

export default function DemoModeBanner() {
  const role = useAuthStore((state) => state.profile.role);
  const [isResetOpen, setIsResetOpen] = useState(false);

  if (!isGuestRole(role)) return null;

  return (
    <div className="flex w-full flex-col items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 sm:flex-row sm:items-center dark:text-amber-400">
      <FlaskConical className="mt-0.5 size-4 shrink-0 sm:mt-0" />
      <span className="flex-1">
        <b>Mode demo.</b> Anda masuk sebagai guest. Order yang Anda buat adalah
        data demo: tidak mengubah status meja, tidak masuk laporan keuangan, dan
        pembayaran dinonaktifkan. Menu, meja, dan user hanya bisa dilihat.
      </span>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0 cursor-pointer"
        onClick={() => setIsResetOpen(true)}
      >
        <RotateCcw /> Reset data demo
      </Button>
      <DialogResetDemo
        open={isResetOpen}
        onOpenChange={setIsResetOpen}
        action={resetDemoOrders}
        scope="guest"
      />
    </div>
  );
}

