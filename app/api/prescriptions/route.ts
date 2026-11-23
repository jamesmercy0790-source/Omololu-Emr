import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","nurse","records_staff","pharmacy_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view prescriptions.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  let query = staff.supabase.from("prescriptions").select("*").order("created_at", { ascending: false }).limit(200);
  if (patientId) query = query.eq("patient_id", patientId);
  const { data, error } = await query;
  if (error) return jsonError("Unable to retrieve prescriptions.", 500);
  return Response.json({ ok: true, prescriptions: data ?? [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor"].includes(staff.staff.role)) return jsonError("Only authorized doctors can submit prescriptions.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const medication = typeof body.medication_name === "string" ? body.medication_name.trim() : "";
  if (!patientId || medication.length < 2) return jsonError("A patient and medication name are required.");
  const refills = Number(body.refills ?? 0);
  if (!Number.isInteger(refills) || refills < 0 || refills > 20) return jsonError("Refills must be between 0 and 20.");
  const payload = {
    encounter_id: typeof body.encounter_id === "string" ? body.encounter_id : null,
    medication_catalog_id: typeof body.medication_catalog_id === "string" ? body.medication_catalog_id : null,
    medication_name: medication,
    dosage: typeof body.dosage === "string" ? body.dosage.trim() : null,
    route: typeof body.route === "string" ? body.route.trim() : null,
    frequency: typeof body.frequency === "string" ? body.frequency.trim() : null,
    duration: typeof body.duration === "string" ? body.duration.trim() : null,
    quantity: typeof body.quantity === "string" ? body.quantity.trim() : null,
    refills,
    instructions: typeof body.instructions === "string" ? body.instructions.trim() : null,
  };
  if (staff.staff.role === "associate_doctor") {
    const admin = createSupabaseAdminClient();
    const { data: requestRow, error: requestError } = await admin.from("prescription_requests").insert({ patient_id: patientId, submitted_by: staff.staff.id, payload, status: "pending" }).select("id").single();
    if (requestError || !requestRow) return jsonError("Unable to submit this prescription for primary doctor approval.", 500);
    await writeAudit({ actorStaffId: staff.staff.id, action: "prescription.submitted", entityType: "prescription_request", entityId: requestRow.id, patientId, status: "pending" });
    return Response.json({ ok: true, pending_approval: true, request_id: requestRow.id }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  if (!staff.staff.is_primary_doctor) return jsonError("Only the primary doctor can issue prescriptions directly.", 403);
  const { data, error } = await staff.supabase.from("prescriptions").insert({ patient_id: patientId, prescribed_by: staff.staff.id, ...payload }).select("*").single();
  if (error || !data) return jsonError("Unable to save prescription.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "prescription.issued", entityType: "prescription", entityId: data.id, patientId });
  return Response.json({ ok: true, prescription: data }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
