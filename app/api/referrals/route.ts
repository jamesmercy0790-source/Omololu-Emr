import { NextRequest } from "next/server";
import { getStaffContext, isPrimaryDoctor, jsonError, writeAudit } from "@/lib/server/auth";
import { createReferralDocument } from "@/lib/server/referral";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:NextRequest){
 const context=await getStaffContext();if(!context)return jsonError("Authentication required.",401);
 if(context.staff.role!=="doctor")return jsonError("Only doctors can prepare referral letters.",403);
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
 if(!body)return jsonError("Invalid referral details.");
 if(!isPrimaryDoctor(context)){
  const {data,error}=await context.supabase.from("doctor_approval_requests").insert({request_type:"referral.create",payload:body,requested_by:context.staff.id}).select("id").single();
  if(error||!data)return jsonError("The referral letter could not be submitted for the primary doctor's approval.",500);
  await writeAudit({actorStaffId:context.staff.id,action:"referral.submitted_for_approval",entityType:"doctor_approval_request",entityId:data.id,patientId:typeof body.patient_id==="string"?body.patient_id:null,status:"pending"});
  return Response.json({ok:true,submitted_for_approval:true,request_id:data.id},{status:202,headers:{"Cache-Control":"no-store, max-age=0"}});
 }
 try{
  const result=await createReferralDocument(context.supabase,context.staff.id,"Dr. Omololu-Aso",body);
  await writeAudit({actorStaffId:context.staff.id,action:"referral_letter.created",entityType:"patient_document",entityId:result.document_id,patientId:result.patient_id,metadata:{facility:result.facility,urgency:result.urgency}});
  return Response.json({ok:true,...result},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error){return jsonError(error instanceof Error?error.message:"Unable to generate the referral letter.",500);}
}
