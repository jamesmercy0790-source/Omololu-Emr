import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type StaffRole = "doctor" | "records_staff" | "laboratory_staff" | "receptionist" | "nurse" | "pharmacy_staff";
export type StaffContext = {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: { id: string; email?: string };
  staff: { id: string; full_name: string; email: string; role: StaffRole; is_active: boolean; is_primary_doctor: boolean };
};

export async function getStaffContext(): Promise<StaffContext | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user?.id) return null;

  const { data: staff, error } = await supabase
    .from("staff_profiles")
    .select("id,full_name,email,role,is_active,is_primary_doctor")
    .eq("auth_user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !staff) return null;

  const { data: claimsData } = await supabase.auth.getClaims();
  const sessionId = claimsData?.claims?.session_id;
  if (typeof sessionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) return null;

  const admin = createSupabaseAdminClient();
  const now = Date.now();
  // Sessions expire after 12 hours of total age. Activity does not shorten the session.
  const absoluteLimit = 12;
  const { data: session } = await admin.from("staff_sessions")
    .select("session_id,started_at,last_seen_at")
    .eq("session_id", sessionId)
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (session) {
    const ageMs = now - new Date(session.started_at).getTime();
    if (!Number.isFinite(ageMs) || ageMs > absoluteLimit * 60 * 60_000) {
      await admin.from("staff_sessions").delete().eq("session_id", sessionId);
      await supabase.auth.signOut();
      return null;
    }
    await admin.from("staff_sessions").update({ last_seen_at: new Date(now).toISOString() }).eq("session_id", sessionId);
  } else {
    const { error: sessionError } = await admin.from("staff_sessions").insert({
      session_id: sessionId,
      auth_user_id: user.id,
      staff_id: staff.id,
      started_at: new Date(now).toISOString(),
      last_seen_at: new Date(now).toISOString(),
    });
    if (sessionError) {
      const { data: concurrentSession } = await admin.from("staff_sessions").select("session_id").eq("session_id", sessionId).maybeSingle();
      if (!concurrentSession) return null;
    }
  }
  return { supabase, user: { id: user.id, email: user.email }, staff: { ...staff, full_name: staff.is_primary_doctor ? "Dr. Omololu-Aso" : staff.full_name } };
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

export function isPrimaryDoctor(context: StaffContext) {
  return context.staff.role === "doctor" && context.staff.is_primary_doctor === true;
}
