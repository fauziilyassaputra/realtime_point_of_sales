"use server";
import { canDeleteRole, canWriteModule } from "@/constants/role-constant";
import { denyAction, getCurrentProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { TableFormState } from "@/types/table";
import { tableSchema } from "@/validations/table-validation";

export async function createTable(
  prevState: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "table")) {
    return denyAction(prevState, "table hanya bisa dilihat pada mode demo.");
  }

  const validatedFields = tableSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    capacity: parseInt(formData.get("capacity") as string),
    status: formData.get("status"),
  });

  if (!validatedFields.success) {
    return {
      status: "error",
      errors: {
        ...validatedFields.error.flatten().fieldErrors,
        _form: [],
      },
    };
  }

  const supabase = await createClient();

  // Kolom position_x/position_y nullable tanpa nilai default (migration 006),
  // sedangkan ReactFlow tidak dapat merender node yang tidak punya koordinat.
  // Tabel baru diletakkan mengikuti grid supaya tidak menumpuk di satu titik
  // dan langsung terlihat pada peta meja.
  const { count } = await supabase
    .from("tables")
    .select("id", { count: "exact" });

  const gridIndex = count ?? 0;
  const position_x = (gridIndex % 4) * 320;
  const position_y = Math.floor(gridIndex / 4) * 200;

  const { error } = await supabase.from("tables").insert({
    name: validatedFields.data.name,
    description: validatedFields.data.description,
    capacity: validatedFields.data.capacity,
    status: validatedFields.data.status,
    position_x,
    position_y,
  });

  if (error) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [error.message],
      },
    };
  }

  return {
    status: "success",
  };
}

export async function UpdateTable(
  prevState: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "table")) {
    return denyAction(prevState, "table hanya bisa dilihat pada mode demo.");
  }
  const validatedFields = tableSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    capacity: parseInt(formData.get("capacity") as string),
    status: formData.get("status"),
  });

  if (!validatedFields.success) {
    return {
      status: "error",
      errors: {
        ...validatedFields.error.flatten().fieldErrors,
        _form: [],
      },
    };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("tables")
    .update({
      name: validatedFields.data.name,
      description: validatedFields.data.description,
      capacity: validatedFields.data.capacity,
      status: validatedFields.data.status,
    })
    .eq("id", formData.get("id"));

  if (error) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [error.message],
      },
    };
  }

  return {
    status: "success",
  };
}

export async function deleteTable(
  prevState: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const profile = await getCurrentProfile();
  if (!canDeleteRole(profile?.role)) {
    return denyAction(prevState, "Menghapus data hanya boleh dilakukan admin.");
  }
  const supabase = await createClient();

  const { error } = await supabase
    .from("tables")
    .delete()
    .eq("id", formData.get("id"));

  if (error) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [error.message],
      },
    };
  }

  return { status: "success" };
}
