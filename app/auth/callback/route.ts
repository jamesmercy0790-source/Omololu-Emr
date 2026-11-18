import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const requestedNext = url.searchParams.get("next") || "/invite/accept";
  const next = requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/";
  if (!code && !tokenHash) return NextResponse.redirect(new URL("/invite/accept?invite=invalid", url.origin));

  try {
    const supabase = await createSupabaseServerClient();
    const result = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : ["invite", "magiclink"].includes(url.searchParams.get("type") || "")
        ? await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: url.searchParams.get("type") === "magiclink" ? "magiclink" : "invite" })
        : { error: new Error("Invitation token is invalid.") };
    if (result.error) return NextResponse.redirect(new URL("/invite/accept?invite=expired", url.origin));
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.redirect(new URL("/invite/accept?invite=invalid", url.origin));
    return NextResponse.redirect(new URL(next, url.origin));
  } catch {
    return NextResponse.redirect(new URL("/invite/accept?invite=invalid", url.origin));
  }
}
