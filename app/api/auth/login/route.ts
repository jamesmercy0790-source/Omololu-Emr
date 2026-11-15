import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
async function throttle(admin: ReturnType<typeof createSupabaseAdminClient>, key: string, action: "check"|"failure"|"success") {
  const { data, error } = await admin.rpc("record_login_attempt", { p_key: key, p_action: action });
  if (error) throw new Error("Login protection is temporarily unavailable.");
  return Array.isArray(data) ? data[0] : data;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || password.length > 128) {
    return Response.json({ ok: false, error: "The email or password is incorrect, or this account is not enabled." }, { status: 401 });
  }

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = request.headers.get("x-real-ip")?.trim() || forwarded || "unknown";
  const accountKey = "account:" + hash(email);
  const ipKey = "ip:" + hash(ip);
  const admin = createSupabaseAdminClient();
  try {
    const [account, network] = await Promise.all([throttle(admin, accountKey, "check"), throttle(admin, ipKey, "check")]);
    if (account?.is_locked || network?.is_locked) {
      return Response.json({ ok: false, error: "Sign-in is temporarily unavailable. Try again later or contact the hospital administrator." }, { status: 429 });
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      await Promise.all([throttle(admin, accountKey, "failure"), throttle(admin, ipKey, "failure")]);
      return Response.json({ ok: false, error: "The email or password is incorrect, or this account is not enabled." }, { status: 401 });
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      await supabase.auth.signOut();
      return Response.json({ ok: false, error: "Your session could not be verified. Please sign in again." }, { status: 401 });
    }
    const { data: profile, error: profileError } = await supabase.from("staff_profiles")
      .select("id,is_active").eq("auth_user_id", user.id).maybeSingle();
    if (profileError || !profile?.is_active) {
      await supabase.auth.signOut();
      await Promise.all([throttle(admin, accountKey, "failure"), throttle(admin, ipKey, "failure")]);
      return Response.json({ ok: false, error: "The email or password is incorrect, or this account is not enabled." }, { status: 401 });
    }
    await Promise.all([throttle(admin, accountKey, "success"), throttle(admin, ipKey, "success")]);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return Response.json({ ok: false, error: "Sign-in protection is temporarily unavailable. Please try again shortly." }, { status: 503 });
  }
}
