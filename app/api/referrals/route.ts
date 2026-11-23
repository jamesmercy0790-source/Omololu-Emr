import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createReferralDocument, type ReferralPayload } from "@/lib/server/referral-pdf";

export const runtime="nodejs";
export const dynamic="force-dynamic";

function parsePayload(body:Record<string,unknown>):ReferralPayload|null{
  const facility=typeof body.facility==="string"?body.facility.trim().slice(0,180):"";
  const recipient=typeof body.recipient==="string"?body.recipient.trim().slice(0,180):"";
  const reason=typeof body.reason==="string"?body.reason.trim().slice(0,3000):"";
  const summary=typeof body.summary==="string"?body.summary.trim().slice(0,6000):"";
  const diagnosis=typeof body.diagnosis==="string"?body.diagnosis.trim().slice(0,2000):"";
  const urgency=typeof body.urgency==="string"?body.urgency:"routine";
  if(!facility||!reason||!summary||!["routine","urgent","emergency"].includes(urgency))return null;
  return {facility,recipient,reason,summary,diagnosis,urgency};
}

export async function GET(){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(context.staff.role!=="doctor"||!context.staff.is_primary_doctor)return jsonError("Only the primary doctor can review referral requests.",403);
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("referral_requests").select("id,patient_id,submitted_by,payload,status,created_at,patients(full_name,card_number),submitter:staff_profiles!referral_requests_submitted_by_fkey(full_name,role)").eq("status","pending").order("created_at",{ascending:false}).limit(100);
  if(error)return jsonError("Unable to load referral approval requests.",500);
  return Response.json({ok:true,referrals:data??[]},{headers:{"Cache-Control":"no-store, max-age=0"}});
}

export async function POST(request:NextRequest){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid referral request.");
  const patientId=typeof body.patient_id==="string"?body.patient_id:"";
  const payload=parsePayload(body);
  if(!patientId||!payload)return jsonError("Patient, receiving facility, reason and clinical summary are required.");
  const {data:patient,error}=await context.supabase.from("patients").select("id").eq("id",patientId).maybeSingle();
  if(error||!patient)return jsonError("Patient not found.",404);

  if(context.staff.role==="associate_doctor"){
    const admin=createSupabaseAdminClient();
    const {data:requestRow,error:saveError}=await admin.from("referral_requests").insert({patient_id:patientId,submitted_by:context.staff.id,payload,status:"pending"}).select("id").single();
    if(saveError||!requestRow)return jsonError("The referral could not be submitted for primary doctor approval.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"referral_letter.submitted",entityType:"referral_request",entityId:requestRow.id,patientId,status:"pending"});
    return Response.json({ok:true,pending_approval:true,request_id:requestRow.id},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
  }

  if(context.staff.role!=="doctor"||!context.staff.is_primary_doctor)return jsonError("Only doctors can issue referral letters.",403);
  try{
    const result=await createReferralDocument(context.supabase,patientId,payload,context.staff.id,"Dr. Omololu-Aso");
    await writeAudit({actorStaffId:context.staff.id,action:"referral_letter.created",entityType:"patient_document",entityId:result.documentId,patientId,metadata:{facility:payload.facility,urgency:payload.urgency}});
    return Response.json({ok:true,document_id:result.documentId,download_url:result.downloadUrl},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
  }catch(error){
    return jsonError(error instanceof Error?error.message:"Unable to create the referral letter.",500);
  }
}
