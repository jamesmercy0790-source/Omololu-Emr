import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","receptionist"].includes(staff.staff.role)) return jsonError("You cannot update appointments.", 403);
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const updates: Record<string, unknown> = {};
  if (typeof body.scheduled_at === "string") {
    if (Number.isNaN(Date.parse(body.scheduled_at))) return jsonError("Invalid appointment date/time.");
    updates.scheduled_at = new Date(body.scheduled_at).toISOString();
  }
  if (body.duration_minutes !== undefined) {
    const duration = Number(body.duration_minutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) return jsonError("Duration must be between 5 and 480 minutes.");
    updates.duration_minutes = duration;
  }
  if (typeof body.status === "string") {
    if (staff.staff.role !== "doctor") return jsonError("Only the doctor can change appointment confirmation or progress status.", 403);
    if (!["scheduled","confirmed","checked_in","in_progress","completed","cancelled","no_show"].includes(body.status)) return jsonError("Invalid appointment status.");
    updates.status = body.status;
  }
  if (typeof body.reason === "string") updates.reason = body.reason.trim();
  if (typeof body.notes === "string") updates.notes = body.notes.trim();
  if (!Object.keys(updates).length) return jsonError("No valid appointment changes were supplied.");
  if(staff.staff.role==="doctor"&&!isPrimaryDoctor(staff)){
    const {data:request,error:requestError}=await staff.supabase.from("doctor_approval_requests").insert({request_type:"appointment.update",payload:{appointment_id:id,updates},requested_by:staff.staff.id}).select("id").single();
    if(requestError||!request)return jsonError("Unable to submit the appointment change for primary approval.",500);
    await writeAudit({actorStaffId:staff.staff.id,action:"appointment.update_submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,status:"pending"});
    return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const { data, error } = await staff.supabase.from("appointments").update(updates).eq("id", id)
    .select("id,patient_id,scheduled_at,duration_minutes,reason,status,notes,assigned_to").maybeSingle();
  if (error || !data) return jsonError(error?.code === "23P01" ? "This reschedule overlaps with another active appointment. Choose a different time." : "Appointment was not found or could not be updated.", error?.code === "23P01" ? 409 : 404);
  await writeAudit({ actorStaffId: staff.staff.id, action: "appointment.updated", entityType: "appointment", entityId: id, patientId: data.patient_id, status: typeof body.status === "string" ? body.status : "successful", metadata: { fields: Object.keys(updates) } });
  return Response.json({ ok: true, appointment: data }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!isPrimaryDoctor(staff)) return jsonError("Only the primary doctor can delete appointments.", 403);
  const { id } = await context.params;
  const { data: existing } = await staff.supabase.from("appointments").select("patient_id").eq("id", id).maybeSingle();
  if (!existing) return jsonError("Appointment not found.", 404);
  const { error } = await staff.supabase.from("appointments").delete().eq("id", id);
  if (error) return jsonError("Unable to delete appointment.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "appointment.deleted", entityType: "appointment", entityId: id, patientId: existing.patient_id });
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
