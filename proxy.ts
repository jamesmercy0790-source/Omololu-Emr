import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    if (request.nextUrl.pathname === "/login") return NextResponse.next();
    return NextResponse.redirect(new URL("/login?setup=missing", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const isLogin = request.nextUrl.pathname.startsWith("/login");
  const isSetup = request.nextUrl.pathname.startsWith("/setup");
  const isAuthCallback = request.nextUrl.pathname.startsWith("/auth/callback");
  const isInviteAccept = request.nextUrl.pathname.startsWith("/invite/accept");

  if (!claims) {
    if (isLogin || isSetup || isAuthCallback || isInviteAccept) return response;
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const { data: staff } = await supabase
    .from("staff_profiles")
    .select("id,is_active")
    .eq("auth_user_id", String(claims.sub))
    .maybeSingle();

  if (!staff?.is_active) {
    if (isLogin || isSetup || isAuthCallback || isInviteAccept) return response;
    return NextResponse.redirect(new URL("/login?unauthorized=1", request.url));
  }

  if (isLogin || isSetup) return NextResponse.redirect(new URL("/", request.url));
  return response;
}

export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
