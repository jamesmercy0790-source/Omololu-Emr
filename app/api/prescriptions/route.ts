import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit };
import { createSupabaseAdminClient } from "@/lib/supabase/admin"; from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor","nurse","records_staff","pharmacy_staff"].includes(staff.staff.role)) return jsonError("You do not have permission to view prescriptions.", 403);
  const patientId = request.nextUrl.searchParams.get("patient_id");
  if(staff.staff.role==="pharmacy_staff"){
    const admin=createSupabaseAdminClient();
    let pharmacyQuery=admin.from("prescriptions").select("id,patient_id,medication_name,dosage,route,frequency,duration,quantity,refills,instructions,status,created_at,patients(full_name,card_number)").order("created_at",{ascending:false}).limit(200);
    if(patientId)pharmacyQuery=pharmacyQuery.eq("patient_id",patientId);
    const {data,error}=await pharmacyQuery;
    if(error)return jsonError("Unable to retrieve pharmacy prescriptions.",500);
    return Response.json({ok:true,prescriptions:data??[]},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  let query = staff.supabase.from("prescriptions").select("*").order("created_at", { ascending: false }).limit(200);
  if (patientId) query = query.eq("patient_id", patientId);
  const { data, error } = await query;
  if (error) return jsonError("Unable to retrieve prescriptions.", 500);
  return Response.json({ ok: true, prescriptions: data ?? [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (staff.staff.role !== "doctor") return jsonError("Only doctors can prepare prescriptions.", 403);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const patientId = typeof body.patient_id === "string" ? body.patient_id : "";
  const medication = typeof body.medication_name === "string" ? body.medication_name.trim() : "";
  if (!patientId || medication.length < 2) return jsonError("A patient and medication name are required.");
  const refills = Number(body.refills ?? 0);
  if (!Number.isInteger(refills) || refills < 0 || refills > 20) return jsonError("Refills must be between 0 and 20.");
  if(!isPrimaryDoctor(staff)){
    const {data:request,error:requestError}=await staff.supabase.from("doctor_approval_requests").insert({request_type:"prescription.create",requested_by:staff.staff.id,payload:body}).select("id").single();
    if(requestError||!request)return jsonError("Unable to submit this prescription for the primary doctor's approval.",500);
    await writeAudit({actorStaffId:staff.staff.id,action:"prescription.submitted_for_approval",entityType:"doctor_approval_request",entityId:request.id,patientId,status:"pending"});
    return Response.json({ok:true,submitted_for_approval:true,request_id:request.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const { data, error } = await staff.supabase.from("prescriptions").insert({
    patient_id: patientId,
    encounter_id: typeof body.encounter_id === "string" ? body.encounter_id : null,
    prescribed_by: staff.staff.id,
    medication_catalog_id: typeof body.medication_catalog_id === "string" ? body.medication_catalog_id : null,
    medication_name: medication,
    dosage: typeof body.dosage === "string" ? body.dosage.trim() : null,
    route: typeof body.route === "string" ? body.route.trim() : null,
    frequency: typeof body.frequency === "string" ? body.frequency.trim() : null,
    duration: typeof body.duration === "string" ? body.duration.trim() : null,
    quantity: typeof body.quantity === "string" ? body.quantity.trim() : null,
    refills,
    instructions: typeof body.instructions === "string" ? body.instructions.trim() : null,
  }).select("*").single();
  if (error || !data) return jsonError("Unable to save prescription.", 500);
  await writeAudit({ actorStaffId: staff.staff.id, action: "prescription.issued", entityType: "prescription", entityId: data.id, patientId });
  return Response.json({ ok: true, prescription: data }, { status: 201, headers: { "Cache-Control": "no-store, max-age=0" } });
}
