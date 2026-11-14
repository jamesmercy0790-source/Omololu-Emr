import { NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeTokenMatch(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const expectedToken = process.env.INITIAL_DOCTOR_SETUP_TOKEN;
  if (!expectedToken || expectedToken.length < 32) {
    return Response.json({ ok: false, error: "First-run setup is not enabled. Contact the system administrator." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return Response.json({ ok: false, error: "Invalid setup request." }, { status: 400 });
  }
  const token = typeof body.setup_token === "string" ? body.setup_token : "";
  if (!safeTokenMatch(token, expectedToken)) {
    return Response.json({ ok: false, error: "The setup token is invalid." }, { status: 403 });
  }

  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (fullName.length < 2 || fullName.length > 120) return Response.json({ ok: false, error: "Enter the doctor's full name." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ ok: false, error: "Enter a valid doctor email address." }, { status: 400 });
  if (password.length < 12 || password.length > 128) return Response.json({ ok: false, error: "Choose a password with at least 12 characters." }, { status: 400 });

  const admin = createSupabaseAdminClient();
  const { count, error: countError } = await admin.from("staff_profiles").select("id", { count: "exact", head: true });
  if (countError) return Response.json({ ok: false, error: "Unable to verify first-run setup status." }, { status: 500 });
  if ((count ?? 0) > 0) return Response.json({ ok: false, error: "First-run setup is already complete." }, { status: 409 });

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError || !created.user) {
    return Response.json({ ok: false, error: createError?.message ?? "Unable to create the doctor account." }, { status: 400 });
  }

  const { data: profile, error: profileError } = await admin.from("staff_profiles").insert({
    auth_user_id: created.user.id,
    full_name: fullName,
    email,
    role: "doctor",
    is_active: true,
    is_primary_doctor: true,
  }).select("id").single();

  if (profileError || !profile) {
    await admin.auth.admin.deleteUser(created.user.id);
    return Response.json({ ok: false, error: "The doctor profile could not be created. The authentication account was rolled back." }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    actor_staff_id: profile.id,
    action: "system.initial_doctor_created",
    entity_type: "staff_profile",
    entity_id: profile.id,
    metadata: { role: "doctor", setup: "first_run" },
  });

  return Response.json({ ok: true, message: "The primary doctor account has been created. Sign in with the email and password you just set." }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
