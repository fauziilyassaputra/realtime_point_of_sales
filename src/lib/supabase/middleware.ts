import { environment } from "@/configs/environment";
import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

// Endpoint yang dipanggil pihak ketiga (Midtrans) tidak punya sesi login,
// jadi tidak boleh diarahkan ke /login.
const PUBLIC_PATH_PREFIXES = ["/login", "/api/midtrans"];
const ADMIN_ONLY_PREFIXES = ["/admin/user"];
const ADMIN_ONLY_EXACT = ["/admin"];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = environment;
  const supabase = createServerClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isPublicPath = PUBLIC_PATH_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix),
  );

  // jika belum login (!user) dan tidak di halaman publik
  if (!user && !isPublicPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user) {
    const needsAdmin =
      ADMIN_ONLY_EXACT.includes(pathname) ||
      ADMIN_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix));

    if (needsAdmin) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();

      if (profile?.role !== "admin") {
        const url = request.nextUrl.clone();
        url.pathname = "/order";
        return NextResponse.redirect(url);
      }
    }
  }

  // jika sudah login
  if (user && pathname.startsWith("/login")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
