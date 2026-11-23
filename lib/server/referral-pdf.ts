import "server-only";
import PDFDocument from "pdfkit";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";

export type ReferralPayload = {
  facility:string; recipient:string; reason:string; summary:string; diagnosis:string; urgency:string;
};

export async function createReferralDocument(
  supabase:SupabaseClient,
  patientId:string,
  payload:ReferralPayload,
  staffId:string,
  authorName:string,
){
  const {data:patient,error}=await supabase.from("patients").select("id,full_name,card_number,date_of_birth,gender").eq("id",patientId).maybeSingle();
  if(error||!patient)throw new Error("Patient not found.");
  const hospitalAddress=process.env.HOSPITAL_ADDRESS?.trim()||"The Beacon Plaza, Opposite Grandmart Store, Akobo Ojuirin, Ibadan, Oyo State, Nigeria";
  const hospitalPhone=process.env.HOSPITAL_PHONE?.trim()||"+234 806 748 9645";
  const doc=new PDFDocument({size:"A4",margin:52,info:{Title:"Referral Letter - "+patient.full_name,Author:"Omololu Hospital"}});
  const chunks:Buffer[]=[];
  const complete=new Promise<Buffer>((resolve,reject)=>{doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
  let logo:Buffer|null=null;
  try{
    const {data:branding}=await supabase.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
    if(branding?.logo_storage_key){
      const image=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:branding.logo_storage_key}));
      if(image.Body&&["image/png","image/jpeg"].includes(image.ContentType||""))logo=Buffer.from(await image.Body.transformToByteArray());
    }
  }catch{/* Keep the letterhead text-only if no uploaded logo is available. */}
  const top=doc.y;
  if(logo){try{doc.image(logo,58,top+2,{fit:[38,38]});}catch{logo=null;}}
  doc.fillColor("#174E7A").font("Times-Bold").fontSize(25).text("OMOLOLU HOSPITAL",100,top+1,{width:443,align:"center"});
  doc.fillColor("#5B6B78").font("Helvetica").fontSize(8).text(hospitalAddress,48,top+44,{width:495,align:"center"});
  doc.fillColor("#174E7A").font("Helvetica").fontSize(9).text("Contact: "+["info@omololuhospital.com",hospitalPhone].filter(Boolean).join("  |  "),48,top+56,{width:495,align:"center"});
  doc.moveTo(52,top+72).lineTo(543,top+72).strokeColor("#174E7A").lineWidth(1.5).stroke();
  doc.y=top+86;
  doc.font("Helvetica").fontSize(10).fillColor("#243746").text("Date: "+new Date().toLocaleDateString("en-NG"));
  doc.moveDown(0.8).font("Helvetica-Bold").fontSize(11).text("To: "+(payload.recipient||"The attending clinician"));
  doc.font("Helvetica").fontSize(10).text(payload.facility);
  doc.moveDown(1).font("Helvetica-Bold").fontSize(11).text("RE: REFERRAL FOR "+patient.full_name.toUpperCase());
  doc.font("Helvetica").fontSize(10).text("Patient card: "+patient.card_number+"    Date of birth: "+(patient.date_of_birth||"Not recorded")+"    Gender: "+(patient.gender||"Not recorded"));
  doc.moveDown(1).font("Helvetica-Bold").fontSize(10).text("Urgency: "+payload.urgency.toUpperCase());
  const section=(title:string,value:string)=>{doc.moveDown(0.8).font("Helvetica-Bold").fontSize(10).fillColor("#174E7A").text(title);doc.moveDown(0.25).font("Helvetica").fontSize(10).fillColor("#243746").text(value,{lineGap:4});};
  section("Reason for referral",payload.reason);
  if(payload.diagnosis)section("Working diagnosis",payload.diagnosis);
  section("Relevant clinical summary",payload.summary);
  doc.moveDown(1.2).font("Helvetica").fontSize(10).fillColor("#243746").text("Thank you for assessing this patient and providing the necessary care. Kindly share your findings and recommendations with Omololu Hospital.");
  doc.moveDown(2).font("Helvetica-Bold").fontSize(10).text(authorName);
  doc.font("Helvetica").fontSize(9).text("Authorized clinician · Omololu Hospital");
  doc.end();
  const bytes=await complete;
  const key="patients/"+patientId+"/documents/"+crypto.randomUUID()+"_referral.pdf";
  const client=getR2Client(),bucket=getR2BucketName();
  await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:"application/pdf",ContentLength:bytes.byteLength}));
  const {data:record,error:saveError}=await supabase.from("patient_documents").insert({
    patient_id:patientId,document_type:"Referral Letter",description:"Referral to "+payload.facility+" ("+payload.urgency+")",
    storage_key:key,original_file_name:patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_referral_letter.pdf",
    content_type:"application/pdf",file_size_bytes:bytes.byteLength,uploaded_by:staffId,
    review_status:"approved",reviewed_by:staffId,reviewed_at:new Date().toISOString()
  }).select("id").single();
  if(saveError||!record){await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key})).catch(()=>undefined);throw new Error("The referral letter could not be saved to the patient record.");}
  const downloadUrl=await getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key,ResponseContentDisposition:'attachment; filename="'+patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+'_referral_letter.pdf"'}),{expiresIn:60});
  return {documentId:record.id,downloadUrl,patient};
}
