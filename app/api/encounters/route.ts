import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","nurse","records_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view consultations.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  if (!patientId) return jsonError("A patient ID is required.");
  const { data, error } = await staff.supabase.from("encounters")
    .select("*,encounter_diagnoses(*),patient_vitals(*)")
    .eq("patient_id", patientId).order("encounter_date", { ascending: false }).limit(100);
  if (error) return jsonError("Unable to retrieve consultations.", 500);
  return Response.json({ ok: true, encounters: data ?? [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","nurse"].includes(staff.staff.role)) return jsonError("Only clinical staff can create consultations.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  if (!patientId) return jsonError("A patient is required.");
  const { data, error } = await staff.supabase.from("encounters").insert({
    patient_id: patientId,
    appointment_id: typeof body.appointment_id === "string" ? body.appointment_id : null,
    clinician_id: staff.staff.id,
    chief_complaint: typeof body.chief_complaint === "string" ? body.chief_complaint.trim() : null,
    history_of_present_illness: typeof body.history_of_present_illness === "string" ? body.history_of_present_illness.trim() : null,
    review_of_systems: body.review_of_systems && typeof body.review_of_systems === "object" ? body.review_of_systems : {},
    examination_notes: typeof body.examination_notes === "string" ? body.examination_notes.trim() : null,
    assessment: typeof body.assessment === "string" ? body.assessment.trim() : null,
    diagnosis: typeof body.diagnosis === "string" ? body.diagnosis.trim() : null,
    treatment_plan: typeof body.treatment_plan === "string" ? body.treatment_plan.trim() : null,
    follow_up_date: typeof body.follow_up_date === "string" ? body.follow_up_date : null,
    status: "draft",
  }).select("*").single();
  if (error || !data) return jsonError("Unable to save consultation.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "encounter.created", entityType: "encounter", entityId: data.id, patientId });
  return Response.json({ ok: true, encounter: data }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
