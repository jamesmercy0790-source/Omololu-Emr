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
function drawOfficialLetterhead(doc:InstanceType<typeof PDFDocument>){
 doc.save();
 doc.rect(0,0,595.28,17).fill("#12377f");doc.rect(0,825,595.28,17).fill("#12377f");
 doc.save().fillColor("#12377f").moveTo(435,17).lineTo(595,17).lineTo(595,88).lineTo(490,88).closePath().fill();
 doc.moveTo(435,33).lineTo(490,88).lineTo(545,33).moveTo(490,17).lineTo(545,72).lineTo(595,17).lineWidth(1).strokeColor("#fff").stroke().restore();
 doc.save().lineWidth(2).strokeColor("#377e82");
 doc.moveTo(43,43).lineTo(43,60).bezierCurveTo(43,78,72,78,72,60).lineTo(72,43).stroke();
 doc.moveTo(43,43).bezierCurveTo(32,35,31,52,42,54).moveTo(72,43).bezierCurveTo(83,35,84,52,73,54).stroke();
 doc.moveTo(57,74).lineTo(57,83).bezierCurveTo(57,92,70,94,74,87).stroke();doc.circle(78,86,5).stroke();doc.restore();
 doc.save().fillColor("#d32626").font("Times-Bold").fontSize(11).text("Omololu",77,42,{width:75,align:"center"}).fillColor("#173b7b").text("Hospital",77,55,{width:75,align:"center"}).font("Times-Bold").fontSize(9).text("Quality healthcare for you",25,91,{width:115,align:"center"}).restore();
 doc.fillColor("#173b7b").font("Times-Bold").fontSize(14).text("OMOLOLU HOSPITAL",135,62,{width:330,align:"center"});
 doc.fontSize(13).text("AND DIAGNOSTIC",135,78,{width:330,align:"center"});doc.text("SERVICES",135,94,{width:330,align:"center"});
 doc.fillColor("#c52d35").fontSize(11).text("Office of the Chief Medical Director",135,112,{width:330,align:"center"});
 doc.fillColor("#173b7b").fontSize(11).text("Prof. & Dr. (Mrs.) Omololu-Aso",135,127,{width:330,align:"center"});
 doc.fontSize(10).text("B.Sc; M.Sc; MBChB; MPH; Ph.D (Ife)",135,142,{width:330,align:"center"});
 doc.font("Times-Bold").fontSize(11).text("RC: 3377575",475,92,{width:90,align:"center"});
 doc.fillColor("#111").font("Times-Bold").fontSize(10).text("Our Ref……………………………………………… Your Ref…………………………………………………………",36,178,{width:525});
 doc.font("Times-Roman").fontSize(10).text("3rd December, 2026",420,195,{width:140,align:"right"});
 doc.fillColor("#111").font("Times-Roman").fontSize(11).text("Yours faithfully,",36,675);
 doc.save().strokeColor("#4768b2").lineWidth(1.8).moveTo(42,695).bezierCurveTo(52,672,66,705,81,686).bezierCurveTo(96,670,108,712,127,687).bezierCurveTo(143,674,153,702,174,687).stroke().restore();
 doc.fillColor("#111").font("Times-Roman").fontSize(11).text("Dr. (Mrs.) O.O Omololu-Aso",36,711);
 doc.text("Chief Medical Director",36,725);
 doc.fillColor("#173b7b").font("Times-Bold").fontSize(8.7).text("The beacon plaza, opposite CPM Int’l IELTS branch office, Akobo Oju-Irin, Ibadan, Oyo State,",36,790,{width:520});
 doc.text("Nigeria.  +234-806-748-9645; omololuaso@gmail.com; info@omololuhospital.com",36,803,{width:520});
 doc.restore();doc.x=48;doc.y=215;
}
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
  if (!patientId || !letterText) return jsonError("Enter the referral letter before saving.");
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
  const doc = new PDFDocument({size:"A4",margin:0,info:{Title:"Referral Letter - "+patient.full_name,Author:"Omololu Hospital"}});
  const chunks:Buffer[]=[];
  const complete = new Promise<Buffer>((resolve,reject)=>{doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
  drawOfficialLetterhead(doc);
  doc.x=48;doc.y=215;doc.font("Helvetica").fontSize(10).fillColor("#243746");
  if(rawLetterHtml)drawRichLetterBody(doc,rawLetterHtml);
  else doc.text(letterText,{width:499,lineGap:3});
  if(doc.y>660)return jsonError("This referral letter is too long for the single-page A4 letterhead. Shorten the text and try again.");
  doc.end();
  const bytes=await complete;
  const key="patients/"+patientId+"/documents/"+crypto.randomUUID()+"_referral.pdf";
  const client=getR2Client();
  await client.send(new PutObjectCommand({Bucket:getR2BucketName(),Key:key,Body:bytes,ContentType:"application/pdf",ContentLength:bytes.byteLength}));
  const documentFields={
    patient_id:patientId,document_type:"Referral Letter",description:"Referral Letter",metadata:referralMetadata,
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
