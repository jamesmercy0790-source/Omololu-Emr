import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type StaffRole = "doctor" | "records_staff" | "laboratory_staff" | "receptionist" | "nurse";
export type StaffContext = {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: { id: string; email?: string };
  staff: { id: string; full_name: string; email: string; role: StaffRole; is_active: boolean };
};

export async function getStaffContext(): Promise<StaffContext | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user?.id) return null;

  const { data: staff, error } = await supabase
    .from("staff_profiles")
    .select("id,full_name,email,role,is_active")
    .eq("auth_user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (error || !staff) return null;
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
}) {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("audit_logs").insert({
    actor_staff_id: input.actorStaffId,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    patient_id: input.patientId ?? null,
    metadata: input.metadata ?? {},
  });
  if (error) throw new Error("The audit event could not be recorded.");
}
