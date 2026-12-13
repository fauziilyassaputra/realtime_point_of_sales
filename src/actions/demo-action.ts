"use server";

import { canDeleteRole, isGuestRole } from "@/constants/role-constant";
import { denyAction, getCurrentProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { isMissingRpcError } from "@/lib/utils";
import { ResetDemoState } from "@/types/order";
import { revalidatePath } from "next/cache";

/**
 * Reset data demo.
 *
 * Penghapusan tidak dikerjakan langsung dari sini karena RLS `orders` dan
 * `orders_menus` (migration 000) sengaja tidak memberi izin delete kepada
 * guest. Operasi sebenarnya ada di function `security definer`
 * (migration 009) yang menjaga urutan hapus anak -> induk supaya tidak
 * meninggalkan item orphan.
 */

/** Guest: hapus order demo miliknya sendiri. */
export async function resetDemoOrders(
  prevState: ResetDemoState,
): Promise<ResetDemoState> {
  const profile = await getCurrentProfile();

  if (!isGuestRole(profile?.role)) {
    return denyAction(prevState, "Reset data demo hanya untuk akun guest.");
  }

  return runReset(prevState, "reset_demo_orders");
}

/** Admin: hapus seluruh order demo dari semua akun guest. */
export async function resetAllDemoOrders(
  prevState: ResetDemoState,
): Promise<ResetDemoState> {
  const profile = await getCurrentProfile();

  if (!canDeleteRole(profile?.role)) {
    return denyAction(prevState, "Reset seluruh data demo hanya untuk admin.");
  }

  return runReset(prevState, "reset_all_demo_orders");
}

async function runReset(
  prevState: ResetDemoState,
  rpcName: "reset_demo_orders" | "reset_all_demo_orders",
): Promise<ResetDemoState> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc(rpcName);

  if (error) {
    const message = isMissingRpcError(error)
      ? "Fitur reset belum aktif. Jalankan migrasi 009-reset-demo-orders.sql di Supabase, lalu coba lagi."
      : error.message;

    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [message],
      },
    };
  }

  revalidatePath("/order");
  revalidatePath("/admin");

  return {
    status: "success",
    data: { deleted: (data as number | null) ?? 0 },
  };
}
