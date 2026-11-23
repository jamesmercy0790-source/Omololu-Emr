import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createReferralDocument, type ReferralPayload } from "@/lib/server/referral-pdf";

export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request:NextRequest){
  const context=await getStaffContext();
  if(!context)return jsonError("Authentication required.",401);
  if(context.staff.role!=="doctor"||!context.staff.is_primary_doctor)return jsonError("Only the primary doctor can approve referral letters.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return jsonError("Invalid request body.");
  const requestId=typeof body?.request_id==="string"?body.request_id:"";
  const decision=body?.decision==="approved"?"approved":body?.decision==="rejected"?"rejected":null;
  const note=typeof body?.note==="string"?body.note.trim().slice(0,1000):"";
  if(!requestId||!decision)return jsonError("A referral request and decision are required.");
  if(decision==="rejected"&&note.length<3)return jsonError("Add a reason before rejecting this referral.");
  const admin=createSupabaseAdminClient();
  const {data:item,error}=await admin.from("referral_requests").select("id,patient_id,submitted_by,payload,status").eq("id",requestId).eq("status","pending").maybeSingle();
  if(error||!item)return jsonError("This referral request is no longer pending. Refresh the queue.",409);
  let payload={...(item.payload as ReferralPayload)};
  if(body.edited_payload&&typeof body.edited_payload==="object"&&!Array.isArray(body.edited_payload)){
    const edits=body.edited_payload as Record<string,unknown>;
    payload={
      facility:typeof edits.facility==="string"?edits.facility.trim().slice(0,180):payload.facility,
      recipient:typeof edits.recipient==="string"?edits.recipient.trim().slice(0,180):payload.recipient,
      reason:typeof edits.reason==="string"?edits.reason.trim().slice(0,3000):payload.reason,
      summary:typeof edits.summary==="string"?edits.summary.trim().slice(0,6000):payload.summary,
      diagnosis:typeof edits.diagnosis==="string"?edits.diagnosis.trim().slice(0,2000):payload.diagnosis,
      urgency:typeof edits.urgency==="string"?edits.urgency:payload.urgency,
    };
  }
  if(decision==="approved"){
    if(!payload.facility||!payload.reason||!payload.summary||!["routine","urgent","emergency"].includes(payload.urgency))return jsonError("Complete the referral facility, reason, summary and urgency before approval.");
    try{
      const generated=await createReferralDocument(admin,item.patient_id,payload,context.staff.id,"Dr. Omololu-Aso");
      const {error:updateError}=await admin.from("referral_requests").update({payload,status:"approved",reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),review_note:note||null,document_id:generated.documentId}).eq("id",requestId).eq("status","pending");
      if(updateError)return jsonError("The referral PDF was created but the request status could not be updated. Contact the administrator.",500);
      await writeAudit({actorStaffId:context.staff.id,action:"referral_letter.approved",entityType:"referral_request",entityId:requestId,patientId:item.patient_id,status:"accepted",metadata:{document_id:generated.documentId,edited_by_primary:true}});
      return Response.json({ok:true,decision,download_url:generated.downloadUrl,document_id:generated.documentId},{headers:{"Cache-Control":"no-store, max-age=0"}});
    }catch(error){return jsonError(error instanceof Error?error.message:"Unable to generate the approved referral letter.",500);}
  }
  const {error:updateError}=await admin.from("referral_requests").update({payload,status:"rejected",reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),review_note:note}).eq("id",requestId).eq("status","pending");
  if(updateError)return jsonError("Unable to reject this referral request.",500);
  await writeAudit({actorStaffId:context.staff.id,action:"referral_letter.rejected",entityType:"referral_request",entityId:requestId,patientId:item.patient_id,status:"rejected",metadata:{note}});
  return Response.json({ok:true,decision},{headers:{"Cache-Control":"no-store, max-age=0"}});
}
