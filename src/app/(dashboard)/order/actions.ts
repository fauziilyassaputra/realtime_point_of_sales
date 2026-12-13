"use server";
import { createClient } from "@/lib/supabase/server";
import { FormState } from "@/types/general";
import { Cart, OrderFormState, GeneratePaymentState } from "@/types/order";
import {
  orderFormSchema,
  orderTakeawayFormSchema,
} from "@/validations/order-validation";
import { redirect } from "next/navigation";
import {
  createSnapPaymentSession,
  describeMidtransError,
  expireTransaction,
  findLatestPaymentOrderId,
  getNextPaymentAttempt,
  isMidtransConfigured,
  isOrderIdTakenError,
  resolvePaymentState,
  type ResolvedPaymentState,
  type SnapPaymentSession,
} from "@/lib/midtrans";
import { revalidatePath } from "next/cache";
import { denyAction, getCurrentProfile } from "@/lib/auth/session";
import { canWriteModule, isGuestRole } from "@/constants/role-constant";

export async function createOrder(
  prevState: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "order")) {
    return denyAction(prevState, "Anda tidak diizinkan membuat order.");
  }

  const validatedFields = orderFormSchema.safeParse({
    customer_name: formData.get("customer_name"),
    table_id: formData.get("table_id"),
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
  const isDemo = isGuestRole(profile?.role);
  const OrderId = `WPUCAFE-${Date.now()}`;

  const { error: orderError } = await supabase.from("orders").insert({
    order_id: OrderId,
    customer_name: validatedFields.data.customer_name,
    table_id: validatedFields.data.table_id,
    status: validatedFields.data.status,
    is_demo: isDemo,
    created_by: profile?.id ?? null,
  });

  if (orderError) {
    return {
      status: "error",
      errors: { ...prevState.errors, _form: [orderError.message] },
    };
  }

  if (!isDemo) {
    const { error: tableError } = await supabase
      .from("tables")
      .update({
        status:
          validatedFields.data.status === "reserved"
            ? "reserved"
            : "unavailable",
      })
      .eq("id", validatedFields.data.table_id);

    if (tableError) {
      return {
        status: "error",
        errors: { ...prevState.errors, _form: [tableError.message] },
      };
    }
  }

  return { status: "success" };
}
export async function createOrderTakeaway(
  prevState: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "order")) {
    return denyAction(prevState, "Anda tidak diizinkan membuat order.");
  }

  const validatedFields = orderTakeawayFormSchema.safeParse({
    customer_name: formData.get("customer_name"),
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

  const OrderId = `WPUCAFE-${Date.now()}`;

  const { error } = await supabase.from("orders").insert({
    order_id: OrderId,
    customer_name: validatedFields.data.customer_name,
    status: "process",
    is_demo: isGuestRole(profile?.role),
    created_by: profile?.id ?? null,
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

export async function updateReservation(
  prevState: FormState,
  formData: FormData,
): Promise<FormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "reservation")) {
    return denyAction(
      prevState,
      "Proses reservasi dinonaktifkan pada mode demo.",
    );
  }

  const supabase = await createClient();

  const [orderResult, tableResult] = await Promise.all([
    supabase
      .from("orders")
      .update({
        status: formData.get("status"),
      })
      .eq("id", formData.get("id")),
    supabase
      .from("tables")
      .update({
        status:
          formData.get("status") === "process" ? "unavailable" : "available",
      })
      .eq("id", formData.get("table_id")),
  ]);

  const orderError = orderResult.error;
  const tableError = tableResult.error;

  if (orderError || tableError) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [
          ...(orderError ? [orderError.message] : []),
          ...(tableError ? [tableError.message] : []),
        ],
      },
    };
  }

  return {
    status: "success",
  };
}

export async function addOrderItem(
  prevState: OrderFormState,
  data: {
    order_id: string;
    items: Cart[];
  },
): Promise<OrderFormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "order-item")) {
    return denyAction(prevState, "Anda tidak diizinkan menambah item.");
  }

  if (data.items.length === 0) {
    return {
      status: "error",
      errors: { ...prevState.errors, _form: ["Cart masih kosong."] },
    };
  }
  const supabase = await createClient();

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, is_demo, created_by")
    .eq("order_id", data.order_id)
    .single();

  if (orderError || !order) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [orderError?.message ?? "Order tidak ditemukan"],
      },
    };
  }

  if (
    isGuestRole(profile?.role) &&
    (!order.is_demo || order.created_by !== profile?.id)
  ) {
    return denyAction(prevState, "Mode demo: order ini bukan milik anda");
  }

  const payload = data.items.map(({ menu, ...item }) => ({
    ...item,
    order_id: order.id,
  }));

  const { error } = await supabase.from("orders_menus").insert(payload);

  if (error) {
    return {
      status: "error",
      errors: { ...prevState.errors, _form: [error.message] },
    };
  }

  revalidatePath(`/order/${data.order_id}`);
  redirect(`/order/${data.order_id}`);
}

export async function updateStatusOrderItem(
  prevState: FormState,
  formData: FormData,
): Promise<FormState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "order-status")) {
    return denyAction(prevState, "Anda tidak diizinkan mengubah status item.");
  }
  const supabase = await createClient();
  const itemId = formData.get("id");

  if (isGuestRole(profile?.role)) {
    const { data: item } = await supabase
      .from("orders_menus")
      .select("id, orders (is_demo, created_by)")
      .eq("id", itemId)
      .single();
    const parent =
      (item?.orders as unknown as {
        is_demo: boolean;
        created_by: string;
      } | null) ?? null;

    if (!parent?.is_demo || parent.created_by !== profile?.id) {
      return denyAction(prevState, "Mode demo: order ini bukan milik anda");
    }
  }

  const { error } = await supabase
    .from("orders_menus")
    .update({ status: formData.get("status") })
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

export async function generatePayment(
  prevState: FormState,
  formData: FormData,
): Promise<GeneratePaymentState> {
  const profile = await getCurrentProfile();
  if (!canWriteModule(profile?.role, "payment")) {
    return {
      ...denyAction(prevState, "Pembayaran dinonaktifkan pada mode demo."),
      data: { payment_token: "" },
    };
  }
  const supabase = await createClient();
  const orderId = formData.get("id");
  const grossAmount = formData.get("gross_amount");
  const customerName = formData.get("customer_name");
  // dipakai hanya jika kolom baru (migration 007) belum ada di database
  const cachedPaymentToken = `${formData.get("payment_token") ?? ""}`.trim();

  if (!isMidtransConfigured()) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [
          "MIDTRANS_SERVER_KEY / NEXT_PUBLIC_MIDTRANS_CLIENT_KEY belum diset. Tambahkan kredensial Midtrans pada file .env.",
        ],
      },
      data: {
        payment_token: "",
      },
    };
  }

  const amount = parseFloat(`${grossAmount}`);

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: ["Total pembayaran tidak valid."],
      },
      data: { payment_token: "" },
    };
  }

  // Data order lokal: token sesi terakhir + order_id Midtrans yang dipakai.
  // Kolom payment_order_id berasal dari migration 007. Bila kolom tersebut
  // belum ada, order diambil tanpa kolom itu dan order_id percobaan terakhir
  // dicari langsung ke Midtrans supaya tombol pay tetap bisa diulang.
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id, payment_token, payment_order_id")
    .eq("order_id", orderId)
    .single();

  const { data: legacyOrder } =
    orderError?.code === "42703"
      ? await supabase
          .from("orders")
          .select("id, payment_token")
          .eq("order_id", orderId)
          .single()
      : { data: null };

  const orderRecord = (order ?? legacyOrder ?? null) as {
    id: number;
    payment_token: string | null;
    payment_order_id?: string | null;
  } | null;

  const latestPaymentOrderId =
    orderError?.code === "42703"
      ? await findLatestPaymentOrderId(`${orderId}`)
      : orderRecord?.payment_order_id;

  // Status resmi selalu ditanya ke Midtrans lebih dulu. Ini yang mencegah order
  // dianggap lunas hanya karena tombol "pay" ditekan ulang.
  // Order bisa punya beberapa order_id Midtrans (order_id asli + percobaan
  // ulang …-R2, -R3), jadi semuanya ikut diperiksa.
  let paymentState: ResolvedPaymentState;

  try {
    paymentState = await resolvePaymentState([
      latestPaymentOrderId,
      `${orderId}`,
    ]);
  } catch (error) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [
          describeMidtransError(
            error,
            "Gagal memeriksa status transaksi Midtrans.",
          ),
        ],
      },
      data: { payment_token: "" },
    };
  }

  const existingStatus = paymentState.status;
  const existingTransactionStatus =
    paymentState.transaction?.transaction_status ?? undefined;
  const existingTransactionOrderId = paymentState.paymentOrderId ?? undefined;

  if (existingStatus === "settled") {
    await supabase
      .from("orders")
      .update({ status: "settled" })
      .eq("order_id", orderId);

    revalidatePath(`/order/${orderId}`);
    revalidatePath("/order");

    return {
      status: "paid",
      errors: { ...prevState.errors },
      data: { payment_token: "" },
    };
  }

  if (existingStatus === "unknown") {
    // refund / authorize / status tak dikenal: jangan buat transaksi baru
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [
          `Status transaksi Midtrans untuk order ini tidak dapat diproses ulang (${
            existingTransactionStatus ?? "tidak diketahui"
          }). Hubungi admin.`,
        ],
      },
      data: { payment_token: "" },
    };
  }

  // Sesi pembayaran lama dipakai ulang bila tagihannya masih `pending`.
  // Inilah kasus "halaman Midtrans ditutup": transaksi sudah ada tapi belum
  // dibayar. Membuat sesi baru dengan order_id yang sama ditolak Midtrans
  // ("order_id has already been taken"), jadi token lama dibuka kembali.
  const reusablePaymentToken = orderRecord?.payment_token || cachedPaymentToken;

  if (existingStatus === "pending") {
    if (reusablePaymentToken) {
      revalidatePath(`/order/${orderId}`);

      return {
        status: "success",
        errors: { ...prevState.errors },
        data: {
          payment_token: reusablePaymentToken,
          payment_order_id:
            existingTransactionOrderId ?? latestPaymentOrderId ?? "",
          is_reused: true,
        },
      };
    }

    // Tagihan pending tapi token sesinya tidak tersimpan: tutup tagihan lama
    // (best-effort) supaya tidak ada dua tagihan aktif untuk order yang sama.
    await expireTransaction(existingTransactionOrderId ?? `${orderId}`);
  }

  // `not_found` / `failed` -> terbitkan sesi pembayaran baru.
  //
  // Midtrans mengunci order_id per transaksi. Bila order_id percobaan terakhir
  // sudah terpakai transaksi yang gagal/kedaluwarsa, sesi baru WAJIB memakai
  // order_id berikutnya (…-R2, -R3, dst). Tanpa ini tombol pay akan terus
  // gagal dengan "transaction_details.order_id has already been taken".
  const startAttempt = getNextPaymentAttempt({
    state: paymentState,
    latestOrderId: latestPaymentOrderId ?? `${orderId}`,
  });

  let session: SnapPaymentSession;

  try {
    session = await createSnapPaymentSession({
      orderId: `${orderId}`,
      startAttempt,
      grossAmount: amount,
      customerName: `${customerName ?? ""}`,
    });
  } catch (error) {
    return {
      status: "error",
      errors: {
        ...prevState.errors,
        _form: [
          isOrderIdTakenError(error)
            ? "Pembayaran sebelumnya masih terkunci di Midtrans. Coba tekan pay lagi beberapa saat."
            : describeMidtransError(error, "Gagal membuat transaksi Midtrans."),
        ],
      },
      data: {
        payment_token: "",
      },
    };
  }

  const { error: updateOrderError } = await supabase
    .from("orders")
    .update({
      payment_token: session.token,
      payment_order_id: session.paymentOrderId,
    })
    .eq("order_id", orderId);

  if (updateOrderError) {
    // migration 007 belum dijalankan: tetap simpan token supaya pembayaran
    // tidak gagal hanya karena kolom tambahan belum ada.
    await supabase
      .from("orders")
      .update({ payment_token: session.token })
      .eq("order_id", orderId);
  }

  revalidatePath(`/order/${orderId}`);

  return {
    status: "success",
    data: {
      payment_token: session.token,
      payment_order_id: session.paymentOrderId,
      is_reused: false,
    },
  };
}
