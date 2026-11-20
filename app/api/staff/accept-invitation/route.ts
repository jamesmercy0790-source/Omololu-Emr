import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { writeAudit } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user?.id || !user.email) {
    return Response.json({ ok: false, error: "Open the invitation link again to verify your account." }, { status: 401 });
  }
  if (!user.email_confirmed_at) {
    return Response.json({ ok: false, error: "Your email invitation has not been verified. Open the latest invitation email." }, { status: 403 });
  }

  const admin = createSupabaseAdminClient();
  const { data: staff, error: staffError } = await admin.from("staff_profiles")
    .select("id,email,is_active,deleted_at")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (staffError || !staff || staff.email.toLowerCase() !== user.email.toLowerCase() || staff.deleted_at) {
    return Response.json({ ok: false, error: "No valid pending staff invitation was found for this account. Contact the hospital administrator." }, { status: 403 });
  }

  if (staff.is_active) {
    return Response.json({ ok: true, already_active: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  }

  const acceptedAt = new Date().toISOString();
  const { data: activated, error: activateError } = await admin.from("staff_profiles")
    .update({ is_active: true, invitation_accepted_at: acceptedAt, deleted_at: null })
    .eq("id", staff.id)
    .eq("is_active", false)
    .select("id")
    .maybeSingle();
  if (activateError || !activated) {
    return Response.json({ ok: false, error: "Your password was saved, but your staff access could not be activated. Contact the hospital administrator." }, { status: 500 });
  }

  try {
    await writeAudit({
      actorStaffId: staff.id,
      action: "staff.invitation_accepted",
      entityType: "staff_profile",
      entityId: staff.id,
      status: "accepted",
      metadata: { email: staff.email },
    });
  } catch {
    await admin.from("staff_profiles").update({ is_active: false, invitation_accepted_at: null }).eq("id", staff.id);
    return Response.json({ ok: false, error: "Your invitation could not be fully recorded. Contact the hospital administrator before signing in." }, { status: 500 });
  }

  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
