import { NextRequest } from "next/server";
import PDFDocument from "pdfkit";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeLetterHtml(input:string){return input.slice(0,30000).replace(/<(script|style|iframe|object)[^>]*>[\s\S]*?<\/\1>/gi,"").replace(/<\/?(?!p\b|br\b|strong\b|b\b|u\b|em\b|i\b|ul\b|ol\b|li\b|div\b)[^>]*>/gi,"").replace(/<(p|br|strong|b|u|em|i|ul|ol|li|div)\b[^>]*>/gi,"<$1>");}
function letterPlainText(html:string){return html.replace(/<br\s*\/?\s*>/gi,"\n").replace(/<\/(p|div|li)>/gi,"\n").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/[ \t]+/g," ").replace(/\n\s+/g,"\n").trim();}
function drawOfficialLetterhead(doc:InstanceType<typeof PDFDocument>){doc.save();doc.rect(0,0,595.28,17).fill("#12377F");doc.rect(0,825,595.28,17).fill("#12377F");doc.fillColor("#C92E36").font("Helvetica-Bold").fontSize(23).text("♥",34,34,{width:65,align:"center"});doc.fillColor("#173B7B").font("Times-Bold").fontSize(12).text("Omololu Hospital",25,62,{width:85,align:"center"});doc.fontSize(8).text("Quality healthcare for you",20,78,{width:95,align:"center"});doc.fillColor("#173B7B").font("Times-Bold").fontSize(14).text("OMOLOLU HOSPITAL",135,31,{width:330,align:"center"});doc.fontSize(13).text("AND DIAGNOSTIC SERVICES",135,47,{width:330,align:"center"});doc.fillColor("#C92E36").font("Times-Bold").fontSize(10).text("Office of the Chief Medical Director",135,64,{width:330,align:"center"});doc.fillColor("#173B7B").font("Times-Bold").fontSize(10).text("Prof. & Dr. (Mrs.) Omololu-Aso",135,78,{width:330,align:"center"});doc.font("Times-Bold").fontSize(9).text("B.Sc; M.Sc; MBChB; MPH; Ph.D (Ife)",135,91,{width:330,align:"center"});doc.font("Helvetica-Bold").fontSize(9).text("RC: 3377575",475,80,{width:80,align:"center"});doc.moveTo(44,126).lineTo(551,126).lineWidth(.5).strokeColor("#B8C7D8").stroke();doc.font("Times-Bold").fontSize(9).fillColor("#222222").text("Our Ref…………………………………… Your Ref……………………………………",40,134,{width:510});doc.font("Times-Roman").fontSize(9).text(new Date().toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}),390,149,{width:160,align:"right"});doc.restore();doc.y=178;}
function drawRichLetterBody(doc:InstanceType<typeof PDFDocument>,html:string){const tokens=html.match(/<[^>]+>|[^<]+/g)||[];let bold=false,underline=false,italic=false;for(const token of tokens){const tag=token.toLowerCase();if(tag.startsWith("<strong")||tag.startsWith("<b")){bold=true;continue;}if(tag.startsWith("</strong")||tag.startsWith("</b")){bold=false;continue;}if(tag.startsWith("<u")){underline=true;continue;}if(tag.startsWith("</u")){underline=false;continue;}if(tag.startsWith("<em")||tag.startsWith("<i")){italic=true;continue;}if(tag.startsWith("</em")||tag.startsWith("</i")){italic=false;continue;}if(tag.startsWith("<br")||tag.startsWith("</p")||tag.startsWith("</div")||tag.startsWith("</li")){doc.text("",{continued:false});continue;}if(token.startsWith("<"))continue;const text=token.replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'");if(text)doc.font(bold?(italic?"Helvetica-BoldOblique":"Helvetica-Bold"):(italic?"Helvetica-Oblique":"Helvetica")).fontSize(10).fillColor("#243746").text(text,{continued:true,underline,lineGap:3});}doc.text("",{continued:false});}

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
  const rawLetterHtml=typeof body?.letter_html==="string"?safeLetterHtml(body.letter_html):"";
  const letterText=letterPlainText(rawLetterHtml);
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0,3000) : letterText.slice(0,3000);
  const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0,6000) : letterText.slice(0,6000);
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
  const referralMetadata={facility,recipient,reason,summary,diagnosis,urgency,...(rawLetterHtml?{letter_html:rawLetterHtml}:{}),...(approvalRequestId?{approval_request_id:approvalRequestId}:{})};
  const doc = new PDFDocument({size:"A4",margin:42,info:{Title:"Referral Letter - "+patient.full_name,Author:"Omololu Hospital"}});
  const chunks:Buffer[]=[];
  const complete = new Promise<Buffer>((resolve,reject)=>{doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
  drawOfficialLetterhead(doc);
  doc.font("Helvetica").fontSize(10).fillColor("#243746").text("To: "+(recipient||"The attending clinician"));doc.text(facility);
  doc.moveDown(.8).font("Helvetica-Bold").fontSize(11).text("RE: REFERRAL FOR "+patient.full_name.toUpperCase());
  doc.font("Helvetica").fontSize(9).text("Patient card: "+patient.card_number+"    Date of birth: "+(patient.date_of_birth||"Not recorded")+"    Gender: "+(patient.gender||"Not recorded"));
  doc.moveDown(.4).font("Helvetica-Bold").fontSize(9).text("Urgency: "+urgency.toUpperCase());if(diagnosis)doc.moveDown(.3).font("Helvetica-Bold").fontSize(9).text("Working diagnosis: "+diagnosis);
  doc.moveDown(.7);if(rawLetterHtml)drawRichLetterBody(doc,rawLetterHtml);else{doc.font("Helvetica").fontSize(10).text(reason,{lineGap:3});doc.moveDown(.5).text(summary,{lineGap:3});}
  doc.moveDown(1).font("Helvetica").fontSize(10).text("Thank you for assessing this patient and providing the necessary care. Kindly share your findings and recommendations with Omololu Hospital.");
  doc.moveDown(1.2).font("Helvetica").fontSize(10).text("Yours faithfully,");doc.moveDown(.4).font("Times-Italic").fontSize(19).fillColor("#173B7B").text("O. Omololu-Aso");
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#243746").text("Dr. (Mrs.) O.O Omololu-Aso");doc.font("Helvetica").fontSize(9).text("Chief Medical Director");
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
