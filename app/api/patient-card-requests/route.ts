import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (context.staff.role !== "doctor") return jsonError("Only the doctor can review patient card changes.", 403);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("patient_card_number_requests")
    .select("id,patient_id,old_card_number,new_card_number,created_at,requested_by,patients(full_name),requester:staff_profiles!patient_card_number_requests_requested_by_fkey(full_name)")
    .eq("status", "pending").order("created_at", { ascending: true });
  if (error) return jsonError("Unable to load patient card change requests.", 500);
  return Response.json({ ok: true, requests: data ?? [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (context.staff.role !== "records_staff") return jsonError("Only Records Staff can submit card number changes for approval.", 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const patientId = typeof body?.patient_id === "string" ? body.patient_id : "";
  const nextNumber = typeof body?.card_number === "string" ? body.card_number.trim() : "";
  if (!patientId || nextNumber.length < 2 || nextNumber.length > 40) return jsonError("Enter a valid patient card number.");
  const admin = createSupabaseAdminClient();
  const { data: patient } = await admin.from("patients").select("id,card_number").eq("id", patientId).maybeSingle();
  if (!patient) return jsonError("Patient record not found.", 404);
  if (patient.card_number === nextNumber) return jsonError("The new card number is the same as the current number.");
  const { data: duplicate } = await admin.from("patients").select("id").eq("card_number", nextNumber).neq("id", patientId).maybeSingle();
  if (duplicate) return jsonError("That patient card number is already in use.", 409);
  const { data: pending } = await admin.from("patient_card_number_requests").select("id").eq("patient_id", patientId).eq("status", "pending").maybeSingle();
  if (pending) return jsonError("A card number change is already awaiting doctor review.", 409);
  const { data: row, error } = await admin.from("patient_card_number_requests").insert({
    patient_id: patientId, old_card_number: patient.card_number, new_card_number: nextNumber,
    requested_by: context.staff.id, status: "pending",
  }).select("id").single();
  if (error || !row) return jsonError("Unable to submit the card number change for review.", 500);
  await writeAudit({ actorStaffId: context.staff.id, action: "patient.card_number_change_requested", entityType: "patient", entityId: patientId, patientId, metadata: { old_card_number: patient.card_number, new_card_number: nextNumber } });
  return Response.json({ ok: true, request_id: row.id }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function PATCH(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (context.staff.role !== "doctor") return jsonError("Only the doctor can approve patient card changes.", 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const requestId = typeof body?.request_id === "string" ? body.request_id : "";
  const decision = body?.decision === "approved" ? "approved" : body?.decision === "rejected" ? "rejected" : "";
  if (!requestId || !decision) return jsonError("A valid request and review decision are required.");
  const admin = createSupabaseAdminClient();
  const { data: change, error } = await admin.from("patient_card_number_requests").select("*").eq("id", requestId).eq("status", "pending").maybeSingle();
  if (error || !change) return jsonError("This card number request is no longer pending.", 404);
  if (decision === "approved") {
    const { data: duplicate } = await admin.from("patients").select("id").eq("card_number", change.new_card_number).neq("id", change.patient_id).maybeSingle();
    if (duplicate) return jsonError("That card number has since been assigned to another patient.", 409);
    const { error: updateError } = await admin.from("patients").update({ card_number: change.new_card_number }).eq("id", change.patient_id);
    if (updateError) return jsonError("Unable to update the patient card number.", 500);
  }
  const { error: reviewError } = await admin.from("patient_card_number_requests").update({
    status: decision, reviewed_by: context.staff.id, reviewed_at: new Date().toISOString(),
  }).eq("id", requestId).eq("status", "pending");
  if (reviewError) return jsonError("Unable to save the review decision.", 500);
  await writeAudit({ actorStaffId: context.staff.id, action: "patient.card_number_change_" + decision, entityType: "patient", entityId: change.patient_id, patientId: change.patient_id, metadata: { old_card_number: change.old_card_number, new_card_number: change.new_card_number, request_id: requestId } });
  return Response.json({ ok: true, decision }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
