import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!["doctor","receptionist"].includes(context.staff.role)) return jsonError("You do not have permission to view appointments.", 403);
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  let query = context.supabase.from("appointments")
    .select("id,patient_id,scheduled_at,duration_minutes,reason,status,notes,assigned_to,created_by,created_at,patients(id,card_number,full_name,phone)")
    .order("scheduled_at", { ascending: true }).limit(300);
  if (from && !Number.isNaN(Date.parse(from))) query = query.gte("scheduled_at", from);
  if (to && !Number.isNaN(Date.parse(to))) query = query.lt("scheduled_at", to);
  const { data, error } = await query;
  if (error) return jsonError("Unable to load appointments.", 500);
  const visibleAppointments = context.staff.role === "receptionist" ? (data ?? []).map(({status: _status, ...appointment}) => appointment) : (data ?? []);
  return Response.json({ ok: true, appointments: visibleAppointments }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.", 401);
  if (!["doctor","receptionist"].includes(context.staff.role)) return jsonError("You do not have permission to schedule appointments.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const scheduledAt = typeof body.scheduled_at === "string" ? body.scheduled_at : "";
  const duration = Number(body.duration_minutes ?? 30);
  if (!patientId || Number.isNaN(Date.parse(scheduledAt))) return jsonError("Select a patient and a valid appointment date/time.");
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) return jsonError("Appointment duration must be between 5 and 480 minutes.");
  if(context.staff.role==="doctor"&&!isPrimaryDoctor(context)){
    const payload={patient_id:patientId,scheduled_at:new Date(scheduledAt).toISOString(),duration_minutes:duration,reason:typeof body.reason==="string"?body.reason.trim():"",notes:typeof body.notes==="string"?body.notes.trim():""};
    const {data:request,error:requestError}=await context.supabase.from("doctor_approval_requests").insert({request_type:"appointment.create",payload,requested_by:context.staff.id}).select("id").single();
    if(requestError||!request)return jsonError("Unable to submit the appointment for primary doctor approval.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"appointment.submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,patientId,status:"pending"});
    return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:noStore});
  }
  const { data: appointment, error } = await context.supabase.from("appointments").insert({
    patient_id: patientId,
    scheduled_at: new Date(scheduledAt).toISOString(),
    duration_minutes: duration,
    reason: typeof body.reason === "string" ? body.reason.trim() : null,
    notes: typeof body.notes === "string" ? body.notes.trim() : null,
    assigned_to: typeof body.assigned_to === "string" ? body.assigned_to : context.staff.id,
    created_by: context.staff.id,
  }).select("id,patient_id,scheduled_at,duration_minutes,reason,status,notes,assigned_to,created_at,patients(id,card_number,full_name,phone)").single();
  if (error || !appointment) return jsonError(error?.code === "23P01" ? "This time slot overlaps with another active appointment. Choose a different time." : "Unable to create the appointment. Verify the patient and time.", error?.code === "23P01" ? 409 : 500);
  try { await writeAudit({ actorStaffId: context.staff.id, action: "appointment.created", entityType: "appointment", entityId: appointment.id, patientId, status: appointment.status || "scheduled" }); }
  catch { return jsonError("The appointment was saved but its audit event failed. Contact the system administrator.", 500); }
  return Response.json({ ok: true, appointment }, { status: 201, headers: noStore });
}
