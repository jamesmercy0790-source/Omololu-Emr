import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type StaffRole = "doctor" | "associate_doctor" | "pharmacy_staff" | "records_staff" | "laboratory_staff" | "receptionist" | "nurse";
export type StaffContext = {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: { id: string; email?: string };
  staff: { id: string; full_name: string; email: string; role: StaffRole; is_active: boolean; is_primary_doctor: boolean; phone: string|null; qualifications: string|null; signature: string|null };
};

export async function getStaffContext(): Promise<StaffContext | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user?.id) return null;

  const { data: staff, error } = await supabase
    .from("staff_profiles")
    .select("id,full_name,email,role,is_active,is_primary_doctor,phone,qualifications,signature")
    .eq("auth_user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !staff) return null;

  // Supabase's verified user session is the authentication authority. The
  // staff_sessions table is only an activity log and must never invalidate a
  // valid Supabase session when a refresh rotates the session_id or a logging
  // write briefly fails.
  try {
    const { data: claimsData } = await supabase.auth.getClaims();
    const sessionId = claimsData?.claims?.session_id;
    if (typeof sessionId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      const admin = createSupabaseAdminClient();
      const now = new Date().toISOString();
      const { data: session } = await admin.from("staff_sessions")
        .select("session_id")
        .eq("session_id", sessionId)
        .eq("auth_user_id", user.id)
        .maybeSingle();
      if (session) {
        await admin.from("staff_sessions").update({ last_seen_at: now }).eq("session_id", sessionId);
      } else {
        await admin.from("staff_sessions").upsert({
          session_id: sessionId,
          auth_user_id: user.id,
          staff_id: staff.id,
          started_at: now,
          last_seen_at: now,
        }, { onConflict: "session_id" });
      }
    }
  } catch {
    // Activity logging is best-effort; it cannot interrupt clinical work.
  }
  return { supabase, user: { id: user.id, email: user.email }, staff };
}

export function jsonError(message: string, status = 400) {
  return Response.json({ ok: false, error: message }, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function writeAudit(input: {
  actorStaffId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  patientId?: string | null;
  metadata?: Record<string, unknown>;
  status?: string;
}) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("audit_logs").insert({
    actor_staff_id: input.actorStaffId,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    patient_id: input.patientId ?? null,
    metadata: input.metadata ?? {},
    status: input.status ?? "successful",
  });
  if (error) throw new Error("The audit event could not be recorded.");
}
