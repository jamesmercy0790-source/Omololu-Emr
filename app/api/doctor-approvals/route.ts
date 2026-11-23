import { NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStaffContext,isPrimaryDoctor,jsonError,writeAudit } from "@/lib/server/auth";
import { createReferralDocument } from "@/lib/server/referral";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName,getR2Client } from "@/lib/server/r2";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"no-store, max-age=0"};
const requestTypes=["prescription.create","referral.create","appointment.create","appointment.update","patient.create","patient.update","questionnaire.create","medication.create","medication.update"];
export async function GET(){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);if(!isPrimaryDoctor(c))return jsonError("Only the primary doctor can review approval requests.",403);
 const admin=createSupabaseAdminClient();
 const {data,error}=await admin.from("doctor_approval_requests").select("id,request_type,payload,requested_by,status,created_at,review_note,requester:staff_profiles!doctor_approval_requests_requested_by_fkey(full_name,email,role)").eq("status","pending").order("created_at",{ascending:true}).limit(200);
 if(error)return jsonError("Unable to load doctor approval requests.",500);
 return Response.json({ok:true,requests:data??[]},{headers:noStore});
}
export async function POST(req:NextRequest){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);
 if(c.staff.role!=="doctor"||isPrimaryDoctor(c))return jsonError("Only an associate doctor can submit actions for primary approval.",403);
 const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
 const type=typeof b?.request_type==="string"?b.request_type:"";
 const payload=b?.payload;
 if(!requestTypes.includes(type)||!payload||typeof payload!=="object"||Array.isArray(payload))return jsonError("A valid approval request and its details are required.");
 const {data,error}=await c.supabase.from("doctor_approval_requests").insert({request_type:type,payload,requested_by:c.staff.id}).select("id").single();
 if(error||!data)return jsonError("Unable to submit this action for the primary doctor's approval.",500);
 await writeAudit({actorStaffId:c.staff.id,action:"doctor_approval.submitted",entityType:"doctor_approval_request",entityId:data.id,patientId:typeof (payload as Record<string,unknown>).patient_id==="string"?(payload as Record<string,unknown>).patient_id as string:null,status:"pending",metadata:{request_type:type}});
 return Response.json({ok:true,request_id:data.id,submitted_for_approval:true},{status:202,headers:noStore});
}
export async function PATCH(req:NextRequest){
 const c=await getStaffContext();if(!c)return jsonError("Authentication required.",401);if(!isPrimaryDoctor(c))return jsonError("Only the primary doctor can decide approval requests.",403);
 const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
 const id=typeof b?.request_id==="string"?b.request_id:"";
 const decision=b?.decision==="approved"?"approved":b?.decision==="rejected"?"rejected":"";
 const editedPayload=b?.payload&&typeof b.payload==="object"&&!Array.isArray(b.payload)?b.payload as Record<string,unknown>:null;
 if(!id||!decision)return jsonError("Select a request and a valid approval decision.");
 const admin=createSupabaseAdminClient();
 const {data:request,error}=await admin.from("doctor_approval_requests").select("*").eq("id",id).eq("status","pending").maybeSingle();
 if(error||!request)return jsonError("This request is no longer pending.",409);
 if(decision==="rejected"){
  const note=typeof b?.review_note==="string"?b.review_note.trim().slice(0,1000):"";
  if(note.length<3)return jsonError("Add a short reason for rejecting this request.");
  const {error:updateError}=await admin.from("doctor_approval_requests").update({status:"rejected",reviewed_by:c.staff.id,reviewed_at:new Date().toISOString(),review_note:note}).eq("id",id).eq("status","pending");
  if(updateError)return jsonError("Unable to save the rejection decision.",500);
  if(request.request_type==="questionnaire.create"&&typeof request.payload?.storage_key==="string")await getR2Client().send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:request.payload.storage_key})).catch(()=>{});
  await writeAudit({actorStaffId:c.staff.id,action:"doctor_approval.rejected",entityType:"doctor_approval_request",entityId:id,status:"rejected",metadata:{request_type:request.request_type,review_note:note}});
  return Response.json({ok:true,decision},{headers:noStore});
 }
 const payload=editedPayload??request.payload as Record<string,unknown>;
 let referralResult:{document_id:string;download_url:string}|null=null;
 const {data:claimed,error:claimError}=await admin.from("doctor_approval_requests").update({status:"approved",reviewed_by:c.staff.id,reviewed_at:new Date().toISOString(),review_note:typeof b?.review_note==="string"?b.review_note.trim().slice(0,1000):null}).eq("id",id).eq("status","pending").select("id").maybeSingle();
 if(claimError||!claimed)return jsonError("This request has already been reviewed.",409);
 try{
  const type=String(request.request_type);
  if(type==="prescription.create"){
   const patientId=String(payload.patient_id||""),medication=String(payload.medication_name||"").trim(),refills=Number(payload.refills??0);
   if(!patientId||medication.length<2||!Number.isInteger(refills)||refills<0||refills>20)throw new Error("The prescription details are invalid.");
   const {error}=await admin.from("prescriptions").insert({patient_id:patientId,encounter_id:typeof payload.encounter_id==="string"?payload.encounter_id:null,prescribed_by:c.staff.id,medication_catalog_id:typeof payload.medication_catalog_id==="string"?payload.medication_catalog_id:null,medication_name:medication,dosage:typeof payload.dosage==="string"?payload.dosage.trim():null,route:typeof payload.route==="string"?payload.route.trim():null,frequency:typeof payload.frequency==="string"?payload.frequency.trim():null,duration:typeof payload.duration==="string"?payload.duration.trim():null,quantity:typeof payload.quantity==="string"?payload.quantity.trim():null,refills,instructions:typeof payload.instructions==="string"?payload.instructions.trim():null});
   if(error)throw new Error("The approved prescription could not be created.");
  }else if(type==="referral.create"){
   const result=await createReferralDocument(c.supabase,c.staff.id,"Dr. Omololu-Aso",payload);referralResult={document_id:result.document_id,download_url:result.download_url};
   await writeAudit({actorStaffId:c.staff.id,action:"referral_letter.created",entityType:"patient_document",entityId:result.document_id,patientId:result.patient_id,metadata:{facility:result.facility,urgency:result.urgency,approved_request_id:id}}).catch(()=>undefined);
  }else if(type==="appointment.create"){
   const patientId=String(payload.patient_id||""),scheduledAt=String(payload.scheduled_at||""),duration=Number(payload.duration_minutes||30);
   if(!patientId||Number.isNaN(Date.parse(scheduledAt))||!Number.isInteger(duration)||duration<5||duration>480)throw new Error("The appointment details are invalid.");
   const {error}=await admin.from("appointments").insert({patient_id:patientId,scheduled_at:new Date(scheduledAt).toISOString(),duration_minutes:duration,reason:typeof payload.reason==="string"?payload.reason:null,notes:typeof payload.notes==="string"?payload.notes:null,assigned_to:c.staff.id,created_by:c.staff.id});
   if(error)throw new Error(error.code==="23P01"?"The appointment overlaps another active booking.":"The approved appointment could not be created.");
  }else if(type==="appointment.update"){
   const appointmentId=String(payload.appointment_id||"");const updates=payload.updates as Record<string,unknown>|undefined;
   if(!appointmentId||!updates||typeof updates!=="object")throw new Error("The appointment change is invalid.");
   const safe:Record<string,unknown>={};
   if(typeof updates.scheduled_at==="string"&&!Number.isNaN(Date.parse(updates.scheduled_at)))safe.scheduled_at=new Date(updates.scheduled_at).toISOString();
   if(Number.isInteger(Number(updates.duration_minutes))&&Number(updates.duration_minutes)>=5&&Number(updates.duration_minutes)<=480)safe.duration_minutes=Number(updates.duration_minutes);
   for(const k of ["reason","notes"] as const)if(typeof updates[k]==="string")safe[k]=updates[k];
   if(typeof updates.status==="string"&&["scheduled","confirmed","checked_in","in_progress","completed","cancelled","no_show"].includes(updates.status))safe.status=updates.status;
   if(!Object.keys(safe).length)throw new Error("No valid appointment changes were supplied.");
   const {error}=await admin.from("appointments").update(safe).eq("id",appointmentId);if(error)throw new Error("The approved appointment update could not be saved.");
  }else if(type==="patient.create"){
   const fullName=String(payload.full_name||"").trim(),cardNumber=String(payload.card_number||"").trim();
   if(fullName.length<2||!cardNumber)throw new Error("The patient registration details are incomplete.");
   let familyGroupId: string|null=null;
   if(payload.category==="family"){
    const base=String(payload.family_base_card_number||"").trim(),suffix=String(payload.family_suffix||"").trim().toLowerCase(),relationship=String(payload.family_relationship||"").trim().toLowerCase();
    if(!base||!/^[a-z]$/.test(suffix)||!["father","mother","son","daughter","child","guardian","other"].includes(relationship))throw new Error("The family card details are invalid.");
    const {data:existingGroup}=await admin.from("family_groups").select("id").eq("base_card_number",base).maybeSingle();
    if(existingGroup)familyGroupId=existingGroup.id;else{const {data:group,error:groupError}=await admin.from("family_groups").insert({base_card_number:base,family_name:fullName,created_by:c.staff.id}).select("id").single();if(groupError||!group)throw new Error("The family card group could not be created.");familyGroupId=group.id;}
   }
   const input={...payload,card_number:cardNumber,full_name:fullName,family_group_id:familyGroupId,created_by:c.staff.id};
   delete (input as Record<string,unknown>).family_base_card_number;
   const {data:patient,error}=await admin.from("patients").insert(input).select("id").single();
   if(error||!patient)throw new Error(error?.code==="23505"?"That patient card number already exists.":"The approved patient registration could not be saved.");
   await writeAudit({actorStaffId:c.staff.id,action:"patient.created",entityType:"patient",entityId:patient.id,patientId:patient.id,metadata:{approved_request_id:id,category:payload.category}}).catch(()=>undefined);
  }else if(type==="patient.update"){
   const patientId=String(payload.patient_id||"");const updates=payload.updates as Record<string,unknown>|undefined;
   const allowed=["full_name","card_number","date_of_birth","gender","phone","email","address","occupation","marital_status","blood_group","genotype","insurance_provider","insurance_number","emergency_contact_name","emergency_contact_relationship","emergency_contact_phone","notes","status"];
   const safe:Record<string,unknown>={};if(updates)for(const key of allowed)if(key in updates)safe[key]=updates[key];
   if(!patientId||!Object.keys(safe).length)throw new Error("The patient update is invalid.");
   if(typeof safe.card_number==="string"){const {data:duplicate}=await admin.from("patients").select("id").eq("card_number",safe.card_number).neq("id",patientId).maybeSingle();if(duplicate)throw new Error("The requested patient card number is already in use.");}
   const {error}=await admin.from("patients").update(safe).eq("id",patientId);if(error)throw new Error("The approved patient update could not be saved.");
  }else if(type==="questionnaire.create"){
   const title=String(payload.title||"").trim(),schema=payload.schema;
   if(title.length<2||!Array.isArray(schema))throw new Error("The questionnaire details are invalid.");
   const insert={title,description:typeof payload.description==="string"?payload.description:null,schema,created_by:c.staff.id,storage_key:typeof payload.storage_key==="string"?payload.storage_key:null,original_file_name:typeof payload.original_file_name==="string"?payload.original_file_name:null,content_type:typeof payload.content_type==="string"?payload.content_type:null,file_size_bytes:Number.isFinite(Number(payload.file_size_bytes))?Number(payload.file_size_bytes):null,uploaded_by:typeof payload.uploaded_by==="string"?payload.uploaded_by:null};
   const {error}=await admin.from("questionnaires").insert(insert);if(error)throw new Error("The approved questionnaire could not be created.");
  }else if(type==="medication.create"){
   const name=String(payload.name||"").trim();if(name.length<2)throw new Error("The medication name is invalid.");
   const optional=(v:unknown,max=160)=>typeof v==="string"&&v.trim()?v.trim().slice(0,max):null;
   const {error}=await admin.from("medication_catalog").insert({name,generic_name:optional(payload.generic_name),brand_name:optional(payload.brand_name),strength:optional(payload.strength,80),dosage_form:optional(payload.dosage_form,80),route:optional(payload.route,80),notes:optional(payload.notes,2000),created_by:c.staff.id});
   if(error)throw new Error("The approved medication could not be added.");
  }else if(type==="medication.update"){
   const medicationId=String(payload.id||"");if(!medicationId||typeof payload.is_active!=="boolean")throw new Error("The medication update is invalid.");
   const {error}=await admin.from("medication_catalog").update({is_active:payload.is_active}).eq("id",medicationId);if(error)throw new Error("The approved medication update could not be saved.");
  }else throw new Error("Unsupported approval request type.");
  await writeAudit({actorStaffId:c.staff.id,action:"doctor_approval.approved",entityType:"doctor_approval_request",entityId:id,status:"accepted",patientId:typeof payload.patient_id==="string"?payload.patient_id:null,metadata:{request_type:request.request_type}}).catch(()=>undefined);
  return Response.json({ok:true,decision,...(referralResult??{})},{headers:noStore});
 }catch(error){
  await admin.from("doctor_approval_requests").update({status:"pending",reviewed_by:null,reviewed_at:null,review_note:null}).eq("id",id).eq("status","approved");
  return jsonError(error instanceof Error?error.message:"The approved action could not be completed. The request remains pending.",500);
 }
}
