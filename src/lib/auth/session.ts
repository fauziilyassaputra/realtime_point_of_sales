// membaca role lewat tabel profiles, bukan cookie. dibaca  memakai sesi user yang login

import { Profile } from "@/types/auth";
import { createClient } from "../supabase/server";
import { canWriteModule, PermissionModule } from "@/constants/role-constant";

export async function getCurrentProfile(): Promise<Profile | null> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, name, role, avatar_url")
    .eq("id", user.id)
    .single();

  return profile ?? null;
}

type StateWithFormError = {
  errors?: { _form?: string[] };
};

// penolakan dengan pola FormState

export function denyAction<T extends StateWithFormError>(
  prevState: T,
  message = "Mode demo: fitur ini dinonaktifkan untuk akun guest",
) {
  return {
    status: "error",
    errors: {
      ...prevState.errors,
      _form: [message],
    },
  };
}

export async function assertCanWrite(module: PermissionModule){
    const profile = await getCurrentProfile();
    return {
        profile, allowed: canWriteModule(profile?.role, module)
    }
}