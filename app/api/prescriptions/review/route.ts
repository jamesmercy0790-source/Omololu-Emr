import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic="force-dynamic";

export async function GET(){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(context.staff.role!=="doctor"||!context.staff.is_primary_doctor)return jsonError("Only the primary doctor can review prescription requests.",403);
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("prescription_requests").select("id,patient_id,submitted_by,payload,status,created_at,patients(full_name,card_number),submitter:staff_profiles!prescription_requests_submitted_by_fkey(full_name,role)").eq("status","pending").order("created_at",{ascending:false}).limit(100);
  if(error)return jsonError("Unable to load prescription approval requests.",500);
  return Response.json({ok:true,requests:data??[]},{headers:{"Cache-Control":"no-store, max-age=0"}});
}

export async function POST(request:NextRequest){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(context.staff.role!=="doctor"||!context.staff.is_primary_doctor)return jsonError("Only the primary doctor can approve prescriptions.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid request body.");
  const id=typeof body?.request_id==="string"?body.request_id:"";
  const decision=body?.decision==="approved"?"approved":body?.decision==="rejected"?"rejected":null;
  if(!id||!decision)return jsonError("A prescription request and decision are required.");
  const admin=createSupabaseAdminClient();
  const {data:item,error}=await admin.from("prescription_requests").select("id,patient_id,payload,status").eq("id",id).eq("status","pending").maybeSingle();
  if(error||!item)return jsonError("This prescription request is no longer pending. Refresh the queue.",409);
  if(decision==="rejected"){
    const note=typeof body.note==="string"?body.note.trim().slice(0,1000):"Returned by primary doctor";
    const {error:updateError}=await admin.from("prescription_requests").update({status:"rejected",reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),review_note:note}).eq("id",id).eq("status","pending");
    if(updateError)return jsonError("Unable to reject this prescription request.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"prescription.rejected",entityType:"prescription_request",entityId:id,patientId:item.patient_id,status:"rejected",metadata:{note}});
    return Response.json({ok:true,decision},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }
  const payload=item.payload as Record<string,unknown>;
  const medication=typeof payload.medication_name==="string"?payload.medication_name.trim():"";
  if(medication.length<2)return jsonError("The requested medication details are incomplete.");
  const {data:prescription,error:prescriptionError}=await admin.from("prescriptions").insert({
    patient_id:item.patient_id,encounter_id:typeof payload.encounter_id==="string"?payload.encounter_id:null,
    prescribed_by:context.staff.id,medication_catalog_id:typeof payload.medication_catalog_id==="string"?payload.medication_catalog_id:null,
    medication_name:medication,dosage:typeof payload.dosage==="string"?payload.dosage:null,
    route:typeof payload.route==="string"?payload.route:null,frequency:typeof payload.frequency==="string"?payload.frequency:null,
    duration:typeof payload.duration==="string"?payload.duration:null,quantity:typeof payload.quantity==="string"?payload.quantity:null,
    refills:Number(payload.refills??0),instructions:typeof payload.instructions==="string"?payload.instructions:null
  }).select("id").single();
  if(prescriptionError||!prescription)return jsonError("Unable to create the approved prescription.",500);
  const {error:updateError}=await admin.from("prescription_requests").update({status:"approved",reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),prescription_id:prescription.id}).eq("id",id).eq("status","pending");
  if(updateError)return jsonError("The prescription was created but the approval request could not be updated. Contact the administrator.",500);
  await writeAudit({actorStaffId:context.staff.id,action:"prescription.approved",entityType:"prescription",entityId:prescription.id,patientId:item.patient_id,status:"accepted",metadata:{request_id:id}});
  return Response.json({ok:true,decision,prescription_id:prescription.id},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
