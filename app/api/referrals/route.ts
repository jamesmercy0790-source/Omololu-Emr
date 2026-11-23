import { NextRequest } from "next/server";
import PDFDocument from "pdfkit";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const context = await getStaffContext();
  if (!context) return jsonError("Authentication required.",401);
  if (context.staff.role === "associate_doctor") {
    const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
    if(!body||typeof body.patient_id!=="string")return jsonError("A patient is required.");
    const {data,error}=await context.supabase.from("approval_requests").insert({requested_by:context.staff.id,request_type:"referral",patient_id:body.patient_id,title:"Referral letter for approval",payload:body,status:"pending"}).select("id,status").single();
    if(error||!data)return jsonError("Unable to submit the referral letter for approval.",500);
    await writeAudit({actorStaffId:context.staff.id,action:"approval_request.submitted",entityType:"approval_request",entityId:data.id,patientId:body.patient_id,status:"pending",metadata:{request_type:"referral"}});
    return Response.json({ok:true,approval_request:data},{status:201});
  }
  if (context.staff.role !== "doctor" || !context.staff.is_primary_doctor) return jsonError("Only the primary doctor can issue referral letters.",403);
  const body = await request.json().catch(()=>null) as Record<string,unknown>|null;
  const patientId = typeof body?.patient_id === "string" ? body.patient_id : "";
  const facility = typeof body?.facility === "string" ? body.facility.trim().slice(0,180) : "";
  const recipient = typeof body?.recipient === "string" ? body.recipient.trim().slice(0,180) : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,3000) : "";
  const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0,6000) : "";
  const diagnosis = typeof body?.diagnosis === "string" ? body.diagnosis.trim().slice(0,2000) : "";
  const urgency = typeof body?.urgency === "string" ? body.urgency : "routine";
  if (!patientId || !facility || !reason || !summary) return jsonError("Patient, receiving facility, reason and clinical summary are required.");
  if (!["routine","urgent","emergency"].includes(urgency)) return jsonError("Choose a valid referral urgency.");
  const {data:patient,error} = await context.supabase.from("patients").select("id,full_name,card_number,date_of_birth,gender").eq("id",patientId).maybeSingle();
  if (error || !patient) return jsonError("Patient not found.",404);
  const approvalRequestId=typeof body?.approval_request_id==="string"?body.approval_request_id:"";
  if(approvalRequestId){
    const {data:prior}=await context.supabase.from("patient_documents").select("id,storage_key,original_file_name").eq("patient_id",patientId).eq("document_type","Referral Letter").contains("metadata",{approval_request_id:approvalRequestId}).maybeSingle();
    if(prior){
      const downloadUrl=await getSignedUrl(getR2Client(),new GetObjectCommand({Bucket:getR2BucketName(),Key:prior.storage_key,ResponseContentDisposition:"attachment; filename=\""+prior.original_file_name+"\""}),{expiresIn:60});
      return Response.json({ok:true,document_id:prior.id,download_url:downloadUrl},{headers:{"Cache-Control":"no-store, max-age=0"}});
    }
  }
  const documentId=typeof body?.document_id==="string"?body.document_id:"";
  let existingDocument:{id:string;patient_id:string;document_type:string;storage_key:string}|null=null;
  if(documentId){
    const {data:existing,error:existingError}=await context.supabase.from("patient_documents").select("id,patient_id,document_type,storage_key").eq("id",documentId).maybeSingle();
    if(existingError||!existing||existing.patient_id!==patientId||existing.document_type!=="Referral Letter")return jsonError("Only an existing referral letter for this patient can be edited.",404);
    existingDocument=existing;
  }
  const referralMetadata={facility,recipient,reason,summary,diagnosis,urgency,...(approvalRequestId?{approval_request_id:approvalRequestId}:{})};
  const hospitalAddress = process.env.HOSPITAL_ADDRESS?.trim();
  const hospitalPhone = process.env.HOSPITAL_PHONE?.trim();
  const doc = new PDFDocument({size:"A4",margin:52,info:{Title:"Referral Letter - "+patient.full_name,Author:"Omololu Hospital"}});
  const chunks:Buffer[]=[];
  const complete = new Promise<Buffer>((resolve,reject)=>{
    doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));
    doc.on("end",()=>resolve(Buffer.concat(chunks)));
    doc.on("error",reject);
  });
  let favicon:Buffer|null=null;
  try{
    const {data:branding}=await context.supabase.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
    if(branding?.logo_storage_key){const image=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:branding.logo_storage_key}));if(image.Body&&["image/png","image/jpeg"].includes(image.ContentType||""))favicon=Buffer.from(await image.Body.transformToByteArray());}
  }catch{/* Use the built-in hospital mark if branding is unavailable. */}
  const top=doc.y;
  if(favicon){try{doc.image(favicon,58,top+2,{fit:[38,38]});}catch{favicon=null;}}
  if(!favicon){doc.roundedRect(60,top+3,34,34,8).fill("#174E7A");doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(11).text("OH",60,top+14,{width:34,align:"center"});}
  doc.fillColor("#174E7A").font("Times-Bold").fontSize(25).text("OMOLOLU HOSPITAL",100,top+1,{width:443,align:"center"});
  if(hospitalAddress)doc.fillColor("#5B6B78").font("Helvetica").fontSize(8).text(hospitalAddress,{align:"center"});
  doc.fillColor("#174E7A").font("Helvetica").fontSize(9).text("Contact: "+["info@omololuhospital.com",hospitalPhone].filter(Boolean).join("  |  "),{align:"center"});
  doc.moveDown(0.5).moveTo(52,doc.y).lineTo(543,doc.y).strokeColor("#174E7A").lineWidth(1.5).stroke();
  doc.moveDown(1.2).font("Helvetica").fontSize(10).fillColor("#243746").text("Date: "+new Date().toLocaleDateString("en-NG"));
  doc.moveDown(0.8).font("Helvetica-Bold").fontSize(11).text("To: "+(recipient||"The attending clinician"));
  doc.font("Helvetica").fontSize(10).text(facility);
  doc.moveDown(1).font("Helvetica-Bold").fontSize(11).text("RE: REFERRAL FOR "+patient.full_name.toUpperCase());
  doc.font("Helvetica").fontSize(10).text("Patient card: "+patient.card_number+"    Date of birth: "+(patient.date_of_birth||"Not recorded")+"    Gender: "+(patient.gender||"Not recorded"));
  doc.moveDown(1).font("Helvetica-Bold").fontSize(10).text("Urgency: "+urgency.toUpperCase());
  const section=(title:string,value:string)=>{doc.moveDown(0.8).font("Helvetica-Bold").fontSize(10).fillColor("#174E7A").text(title);doc.moveDown(0.25).font("Helvetica").fontSize(10).fillColor("#243746").text(value,{lineGap:4});};
  section("Reason for referral",reason);
  if(diagnosis)section("Working diagnosis",diagnosis);
  section("Relevant clinical summary",summary);
  doc.moveDown(1.2).font("Helvetica").fontSize(10).fillColor("#243746").text("Thank you for assessing this patient and providing the necessary care. Kindly share your findings and recommendations with Omololu Hospital.");
  doc.moveDown(2).font("Helvetica-Bold").fontSize(10).text(context.staff.is_primary_doctor?"Dr. Omololu-Aso":context.staff.full_name);
  doc.font("Helvetica").fontSize(9).text("Authorized clinician · Omololu Hospital");
  doc.end();
  const bytes=await complete;
  const key="patients/"+patientId+"/documents/"+crypto.randomUUID()+"_referral.pdf";
  const client=getR2Client();
  await client.send(new PutObjectCommand({Bucket:getR2BucketName(),Key:key,Body:bytes,ContentType:"application/pdf",ContentLength:bytes.byteLength}));
  const documentFields={
    patient_id:patientId,document_type:"Referral Letter",description:"Referral to "+facility+" ("+urgency+")",metadata:referralMetadata,
    storage_key:key,original_file_name:patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_referral_letter.pdf",
    content_type:"application/pdf",file_size_bytes:bytes.byteLength,uploaded_by:context.staff.id,
    review_status:"approved",reviewed_by:context.staff.id,reviewed_at:new Date().toISOString(),review_note:null
  };
  const documentDb=existingDocument?createSupabaseAdminClient():context.supabase;
  const saved=existingDocument
    ? await documentDb.from("patient_documents").update(documentFields).eq("id",existingDocument.id).eq("patient_id",patientId).select("id").single()
    : await documentDb.from("patient_documents").insert(documentFields).select("id").single();
  if(saved.error||!saved.data){await client.send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:key}));return jsonError("The referral letter could not be saved to the patient record.",500);}
  if(existingDocument)await client.send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:existingDocument.storage_key})).catch(()=>undefined);
  const record=saved.data;
  await writeAudit({actorStaffId:context.staff.id,action:existingDocument?"referral_letter.updated":"referral_letter.created",entityType:"patient_document",entityId:record.id,patientId,metadata:{facility,urgency}});
  const downloadUrl=await getSignedUrl(client,new (await import("@aws-sdk/client-s3")).GetObjectCommand({Bucket:getR2BucketName(),Key:key,ResponseContentDisposition:`attachment; filename="${patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")}_referral_letter.pdf"`}),{expiresIn:60});
  return Response.json({ok:true,document_id:record.id,download_url:downloadUrl},{status:201,headers:{"Cache-Control":"no-store, max-age=0"}});
}
