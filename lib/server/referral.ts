import PDFDocument from "pdfkit";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function createReferralDocument(supabase:Supabase,actorStaffId:string,actorName:string,body:Record<string,unknown>){
 const patientId=typeof body.patient_id==="string"?body.patient_id:"";
 const facility=typeof body.facility==="string"?body.facility.trim().slice(0,180):"";
 const recipient=typeof body.recipient==="string"?body.recipient.trim().slice(0,180):"";
 const reason=typeof body.reason==="string"?body.reason.trim().slice(0,3000):"";
 const summary=typeof body.summary==="string"?body.summary.trim().slice(0,6000):"";
 const diagnosis=typeof body.diagnosis==="string"?body.diagnosis.trim().slice(0,2000):"";
 const urgency=typeof body.urgency==="string"?body.urgency:"routine";
 if(!patientId||!facility||!reason||!summary)throw new Error("Patient, receiving facility, reason and clinical summary are required.");
 if(!["routine","urgent","emergency"].includes(urgency))throw new Error("Choose a valid referral urgency.");
 const {data:patient,error}=await supabase.from("patients").select("id,full_name,card_number,date_of_birth,gender").eq("id",patientId).maybeSingle();
 if(error||!patient)throw new Error("Patient not found.");
 const doc=new PDFDocument({size:"A4",margin:52,info:{Title:"Referral Letter - "+patient.full_name,Author:"Omololu Hospital"}});
 const chunks:Buffer[]=[];
 const complete=new Promise<Buffer>((resolve,reject)=>{doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
 let logo:Buffer|null=null;
 try{const {data:branding}=await supabase.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();if(branding?.logo_storage_key){const image=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:branding.logo_storage_key}));if(image.Body&&["image/png","image/jpeg"].includes(image.ContentType||""))logo=Buffer.from(await image.Body.transformToByteArray());}}catch{}
 const top=doc.y;
 if(logo){try{doc.image(logo,58,top+2,{fit:[38,38]});}catch{logo=null;}}
 doc.fillColor("#174E7A").font("Times-Bold").fontSize(25).text("OMOLOLU HOSPITAL",100,top+1,{width:443,align:"center"});
 const address="The Beacon Plaza, Opposite Grandmart Store, Akobo Ojuirin, Ibadan, Oyo State, Nigeria";
 const contactLine="+234 806 748 9645  |  +234 803 377 0933  |  info@omololuhospital.com";
 doc.fillColor("#5B6B78").font("Helvetica").fontSize(8).text(address,{align:"center"});
 doc.fillColor("#174E7A").font("Helvetica").fontSize(8).text("Contact: "+contactLine,{align:"center"});
 doc.moveDown(.5).moveTo(52,doc.y).lineTo(543,doc.y).strokeColor("#174E7A").lineWidth(1.5).stroke();
 doc.moveDown(1.2).font("Helvetica").fontSize(10).fillColor("#243746").text("Date: "+new Date().toLocaleDateString("en-NG"));
 doc.moveDown(.8).font("Helvetica-Bold").fontSize(11).text("To: "+(recipient||"The attending clinician"));
 doc.font("Helvetica").fontSize(10).text(facility);
 doc.moveDown(1).font("Helvetica-Bold").fontSize(11).text("RE: REFERRAL FOR "+patient.full_name.toUpperCase());
 doc.font("Helvetica").fontSize(10).text("Patient card: "+patient.card_number+"    Date of birth: "+(patient.date_of_birth||"Not recorded")+"    Gender: "+(patient.gender||"Not recorded"));
 doc.moveDown(1).font("Helvetica-Bold").fontSize(10).text("Urgency: "+urgency.toUpperCase());
 const section=(title:string,value:string)=>{doc.moveDown(.8).font("Helvetica-Bold").fontSize(10).fillColor("#174E7A").text(title);doc.moveDown(.25).font("Helvetica").fontSize(10).fillColor("#243746").text(value,{lineGap:4});};
 section("Reason for referral",reason);if(diagnosis)section("Working diagnosis",diagnosis);section("Relevant clinical summary",summary);
 doc.moveDown(1.2).font("Helvetica").fontSize(10).fillColor("#243746").text("Thank you for assessing this patient and providing the necessary care. Kindly share your findings and recommendations with Omololu Hospital.");
 doc.moveDown(2).font("Helvetica-Bold").fontSize(10).text(actorName);doc.font("Helvetica").fontSize(9).text("Authorized clinician · Omololu Hospital");
 doc.end();const bytes=await complete;
 const key="patients/"+patientId+"/documents/"+crypto.randomUUID()+"_referral.pdf",client=getR2Client();
 await client.send(new PutObjectCommand({Bucket:getR2BucketName(),Key:key,Body:bytes,ContentType:"application/pdf",ContentLength:bytes.byteLength}));
 const {data:record,error:saveError}=await supabase.from("patient_documents").insert({patient_id:patientId,document_type:"Referral Letter",description:"Referral to "+facility+" ("+urgency+")",storage_key:key,original_file_name:patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_referral_letter.pdf",content_type:"application/pdf",file_size_bytes:bytes.byteLength,uploaded_by:actorStaffId,review_status:"approved",reviewed_by:actorStaffId,reviewed_at:new Date().toISOString()}).select("id").single();
 if(saveError||!record){await client.send(new DeleteObjectCommand({Bucket:getR2BucketName(),Key:key})).catch(()=>{});throw new Error("The referral letter could not be saved to the patient record.");}
 const downloadUrl=await getSignedUrl(client,new GetObjectCommand({Bucket:getR2BucketName(),Key:key,ResponseContentDisposition:'attachment; filename="'+patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+'_referral_letter.pdf"'}),{expiresIn:60});
 return {document_id:record.id,download_url:downloadUrl,patient_id:patientId,facility,urgency};
}
