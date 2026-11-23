import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.",401);
  const admin = createSupabaseAdminClient();
  if (context.staff.is_primary_doctor) {
    const {data,error}=await admin.from("approval_requests").select("*,patients(full_name,card_number),requester:staff_profiles!approval_requests_requested_by_fkey(full_name,role)").order("created_at",{ascending:false}).limit(150);
    if(error)return jsonError("Unable to load approval requests.",500);
    return Response.json({ok:true,requests:data??[]},{headers:noStore});
  }
  if(context.staff.role!=="associate_doctor")return jsonError("You do not have access to approval requests.",403);
  const {data,error}=await admin.from("approval_requests").select("id,request_type,patient_id,title,payload,status,review_note,created_at,reviewed_at").eq("requested_by",context.staff.id).order("created_at",{ascending:false}).limit(100);
  if(error)return jsonError("Unable to load your approval requests.",500);
  return Response.json({ok:true,requests:data??[]},{headers:noStore});
}

export async function POST(request:NextRequest) {
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(context.staff.role!=="associate_doctor")return jsonError("Only an associate doctor can submit a clinical approval request.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body||!["prescription","referral","questionnaire"].includes(String(body.request_type)))return jsonError("Choose a supported approval request type.");
  const patientId=typeof body.patient_id==="string"?body.patient_id:"";
  const title=typeof body.title==="string"?body.title.trim().slice(0,180):"";
  const payload=body.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload as Record<string,unknown>:null;
  if(!patientId||!title||!payload)return jsonError("Patient, title and request details are required.");
  const {data:patient}=await context.supabase.from("patients").select("id").eq("id",patientId).maybeSingle();
  if(!patient)return jsonError("Patient not found.",404);
  if(body.request_type==="prescription"&&(!String(payload.medication_name||"").trim()||!String(payload.dosage||"").trim()))return jsonError("Medication name and dosage are required.");
  if(body.request_type==="questionnaire"&&(!String(payload.title||"").trim()||!Array.isArray(payload.schema)||!(payload.schema as unknown[]).length))return jsonError("Questionnaire title and questions are required.");
  if(body.request_type==="referral"&&(!String(payload.facility||"").trim()||!String(payload.reason||"").trim()||!String(payload.summary||"").trim()))return jsonError("Referral facility, reason and clinical summary are required.");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("approval_requests").insert({requested_by:context.staff.id,request_type:body.request_type,patient_id:patientId,title,payload,status:"pending"}).select("id,request_type,title,status,created_at").single();
  if(error||!data)return jsonError("Unable to submit the approval request.",500);
  await writeAudit({actorStaffId:context.staff.id,action:"approval_request.submitted",entityType:"approval_request",entityId:data.id,patientId,status:"pending",metadata:{request_type:data.request_type,title}});
  return Response.json({ok:true,request:data},{status:201,headers:noStore});
}

export async function PATCH(request:NextRequest) {
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(!context.staff.is_primary_doctor)return jsonError("Only the primary doctor can review these requests.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const id=typeof body?.id==="string"?body.id:"";
  const decision=body?.decision==="approved"?"approved":body?.decision==="rejected"?"rejected":null;
  const note=typeof body?.note==="string"?body.note.trim().slice(0,1000):"";
  const payload=body?.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload as Record<string,unknown>:undefined;
  if(!id||!decision)return jsonError("Select a request and an approval decision.");
  if(decision==="rejected"&&note.length<3)return jsonError("Add a reason before rejecting the request.");
  const admin=createSupabaseAdminClient();
  const {data:existing,error:readError}=await admin.from("approval_requests").select("id,request_type,patient_id,requested_by,title,payload,status").eq("id",id).eq("status","pending").maybeSingle();
  if(readError||!existing)return jsonError("This request is no longer pending. Refresh the queue.",409);
  const nextPayload=payload??existing.payload;
  if(decision==="approved"&&existing.request_type==="questionnaire"){
    const p=nextPayload as Record<string,unknown>;
    const {error:insertError}=await admin.from("questionnaires").insert({title:String(p.title).trim(),description:typeof p.description==="string"?p.description:null,schema:p.schema,created_by:existing.requested_by});
    if(insertError)return jsonError("The questionnaire could not be created from this request.",500);
  }
  if(decision==="approved"&&existing.request_type==="prescription"){
    const p=nextPayload as Record<string,unknown>;
    if(!String(p.medication_name||"").trim()||!String(p.dosage||"").trim())return jsonError("The prescription needs a medication name and dosage before approval.");
    const {error:insertError}=await admin.from("prescriptions").insert({patient_id:existing.patient_id,prescribed_by:existing.requested_by,medication_name:String(p.medication_name).trim(),dosage:String(p.dosage).trim(),route:typeof p.route==="string"?p.route:null,frequency:typeof p.frequency==="string"?p.frequency:null,duration:typeof p.duration==="string"?p.duration:null,quantity:typeof p.quantity==="string"?p.quantity:null,refills:Math.min(20,Math.max(0,Number(p.refills)||0)),instructions:typeof p.instructions==="string"?p.instructions:null,status:"active"});
    if(insertError)return jsonError("The prescription could not be created from this request. No approval was recorded.",500);
  }
  const {data,error}=await admin.from("approval_requests").update({payload:nextPayload,status:decision,reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),review_note:note||null}).eq("id",id).eq("status","pending").select("id,patient_id,request_type,title,status,payload").maybeSingle();
  if(error||!data)return jsonError("The approval decision could not be saved.",409);
  await writeAudit({actorStaffId:context.staff.id,action:"approval_request.reviewed",entityType:"approval_request",entityId:id,patientId:data.patient_id,status:decision==="approved"?"accepted":"rejected",metadata:{request_type:data.request_type,title:data.title,note,edited_before_approval:Boolean(payload)}});
  return Response.json({ok:true,request:data},{headers:noStore});
}
