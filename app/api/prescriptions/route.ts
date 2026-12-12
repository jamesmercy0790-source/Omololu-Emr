import { NextRequest } from "next/server";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","associate_doctor","pharmacy_staff","nurse","records_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view prescriptions.", 403);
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
  if (staff.staff.role === "associate_doctor") {
    const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
    if (!body || typeof body.patient_id !== "string") return jsonError("A patient is required.");
    const {data:patient}=await staff.supabase.from("patients").select("id").eq("id",body.patient_id).maybeSingle();
    if(!patient)return jsonError("Patient not found.",404);
    const {data,error}=await staff.supabase.from("approval_requests").insert({requested_by:staff.staff.id,request_type:"prescription",patient_id:body.patient_id,title:"Prescription for approval",payload:body,status:"pending"}).select("id,status").single();
    if(error||!data)return jsonError("Unable to submit the prescription for approval.",500);
    await writeAudit({actorStaffId:staff.staff.id,action:"approval_request.submitted",entityType:"approval_request",entityId:data.id,patientId:body.patient_id,status:"pending",metadata:{request_type:"prescription"}});
    return Response.json({ok:true,approval_request:data},{status:201});
  }
  if (staff.staff.role !== "doctor" || !staff.staff.is_primary_doctor) return jsonError("Only the primary doctor can issue prescriptions directly.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const medication = typeof body.medication_name === "string" ? body.medication_name.trim() : "";
  if (!patientId || medication.length < 2) return jsonError("A patient and medication name are required.");
  const refills = Number(body.refills ?? 0);
  if (!Number.isInteger(refills) || refills < 0 || refills > 20) return jsonError("Refills must be between 0 and 20.");
  const optionalUuid = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
  const { data, error } = await staff.supabase.from("prescriptions").insert({
    patient_id: patientId,
    encounter_id: optionalUuid(body.encounter_id),
    prescribed_by: staff.staff.id,
    medication_catalog_id: optionalUuid(body.medication_catalog_id),
    medication_name: medication,
    dosage: typeof body.dosage === "string" ? body.dosage.trim() : null,
    route: typeof body.route === "string" ? body.route.trim() : null,
    frequency: typeof body.frequency === "string" ? body.frequency.trim() : null,
    duration: typeof body.duration === "string" ? body.duration.trim() : null,
    quantity: typeof body.quantity === "string" ? body.quantity.trim() : null,
    refills,
    instructions: typeof body.instructions === "string" ? body.instructions.trim().slice(0,12000).replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi,"").replace(/<(?!\/?(?:b|strong|u|i|em|p|div|br|ul|ol|li)\b)[^>]*>/gi,"").replace(/<(b|strong|u|i|em|p|div|br|ul|ol|li)\b[^>]*>/gi,"<$1>") : null,
  }).select("*").single();
  if (error || !data) return jsonError("Unable to save prescription.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "prescription.issued", entityType: "prescription", entityId: data.id, patientId });
  return Response.json({ ok: true, prescription: data }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
