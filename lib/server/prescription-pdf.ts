import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import PDFDocument from "pdfkit";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
type PrescriptionRow={id:string;patient_id:string;prescribed_by:string;created_at:string;medication_name:string;dosage:string|null;route:string|null;frequency:string|null;duration:string|null;quantity:number|null;refills:number;instructions:string|null};
type PatientRow={id:string;full_name:string;card_number:string;date_of_birth:string|null;gender:string|null;phone:string|null};
function ageFromDob(dob:string|null){if(!dob)return "—";const birth=new Date(dob);if(Number.isNaN(birth.getTime()))return "—";const now=new Date();let age=now.getFullYear()-birth.getFullYear();if(now.getMonth()<birth.getMonth()||(now.getMonth()===birth.getMonth()&&now.getDate()<birth.getDate()))age--;return age>=0?String(age):"—";}
async function loadHospitalLogo():Promise<Buffer|null>{
 try{
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.from("hospital_branding").select("logo_storage_key").eq("id",1).maybeSingle();
  const key=data?.logo_storage_key;
  if(!error&&typeof key==="string"&&key.startsWith("hospital/branding/")){
   const object=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:key}));
   if(object.Body&&["image/jpeg","image/png"].includes(object.ContentType??"")&&(object.ContentLength??0)<=5*1024*1024){
    const bytes=await object.Body.transformToByteArray();
    if(bytes.byteLength>0&&bytes.byteLength<=5*1024*1024)return Buffer.from(bytes);
   }
  }
 }catch{}
 try{
  const bytes=await readFile(path.join(process.cwd(),"public","omololu-hospital-logo.png"));
  if(bytes.byteLength>0&&bytes.byteLength<=5*1024*1024)return bytes;
 }catch{}
 return null;
}
function drawHospitalMark(doc:PDFKit.PDFDocument,x:number,y:number){doc.save().lineWidth(2.1).strokeColor("#253C4C");doc.path("M "+(x+19)+" "+(y+31)+" C "+(x+10)+" "+(y+24)+", "+(x+1)+" "+(y+18)+", "+(x+4)+" "+(y+10)+" C "+(x+7)+" "+(y+2)+", "+(x+17)+" "+(y+3)+", "+(x+20)+" "+(y+11)+" C "+(x+25)+" "+(y+1)+", "+(x+37)+" "+(y+3)+", "+(x+38)+" "+(y+13)+" C "+(x+39)+" "+(y+20)+", "+(x+29)+" "+(y+27)+", "+(x+19)+" "+(y+31)).stroke();doc.moveTo(x+5,y+17).lineTo(x+12,y+17).lineTo(x+16,y+11).lineTo(x+21,y+23).lineTo(x+26,y+15).lineTo(x+33,y+15).stroke();doc.restore();}
function drawPrescriptionRichText(doc:PDFKit.PDFDocument,html:string,x:number,y:number,width:number){doc.x=x;doc.y=y;const tokens=html.match(/<[^>]+>|[^<]+/g)||[];let bold=false,underline=false,italic=false;for(const token of tokens){const tag=token.toLowerCase();if(tag.startsWith("<strong")||tag.startsWith("<b")){bold=true;continue;}if(tag.startsWith("</strong")||tag.startsWith("</b")){bold=false;continue;}if(tag.startsWith("<u")){underline=true;continue;}if(tag.startsWith("</u")){underline=false;continue;}if(tag.startsWith("<em")||tag.startsWith("<i")){italic=true;continue;}if(tag.startsWith("</em")||tag.startsWith("</i")){italic=false;continue;}if(tag.startsWith("<br")||tag.startsWith("</p")||tag.startsWith("</div")||tag.startsWith("</li")){doc.text("",{continued:false});continue;}if(token.startsWith("<"))continue;const text=token.replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'");if(text)doc.font(bold?(italic?"Helvetica-BoldOblique":"Helvetica-Bold"):(italic?"Helvetica-Oblique":"Helvetica")).fontSize(8.6).fillColor("#20252B").text(text,{width,continued:true,underline,lineGap:3});}doc.text("",{continued:false});}
export async function createPrescriptionPdf(supabase:SupabaseClient,id:string):Promise<{bytes:Buffer;prescription:PrescriptionRow;patient:PatientRow}>{
 const {data:pd,error}=await supabase.from("prescriptions").select("*").eq("id",id).maybeSingle();if(error||!pd)throw new Error("Prescription not found or access denied.");const prescription=pd as unknown as PrescriptionRow;
 const {data:pt,error:pe}=await supabase.from("patients").select("id,full_name,card_number,date_of_birth,gender,phone").eq("id",prescription.patient_id).maybeSingle();if(pe||!pt)throw new Error("Patient record not found.");const patient=pt as unknown as PatientRow;
 const {data:doctor}=await supabase.from("staff_profiles").select("full_name,is_primary_doctor").eq("id",prescription.prescribed_by).maybeSingle();const doctorName=doctor?.is_primary_doctor?"Dr. Omololu-Aso":doctor?.full_name||"Authorized clinician";
 const doc=new PDFDocument({size:[396,612],margin:0,info:{Title:"Omololu Hospital Prescription",Author:"Omololu Hospital"}});const chunks:Buffer[]=[];const complete=new Promise<Buffer>((resolve,reject)=>{doc.on("data",(c:Buffer)=>chunks.push(Buffer.from(c)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
 const left=24,right=372,width=348;
 const hospitalLogo=await loadHospitalLogo();let logoDisplayed=false;
 if(hospitalLogo){try{doc.image(hospitalLogo,89,8,{fit:[218,54],align:"center",valign:"center"});logoDisplayed=true;}catch{/* Fall back to the built-in hospital mark if the uploaded image cannot be rendered. */}}
 if(!logoDisplayed){drawHospitalMark(doc,31,25);doc.fillColor("#20252B").font("Helvetica-Bold").fontSize(21).text("OMOLOLU HOSPITAL",75,24,{width:285,align:"center",characterSpacing:0.2});}
 doc.fillColor("#27313A").font("Helvetica").fontSize(6.1).text(process.env.HOSPITAL_ADDRESS?.trim()||"The Beacon Plaza, Opposite Grandmart Store, Akobo Ojuirin, Ibadan, Oyo State, Nigeria",76,66,{width:286,align:"center"});
 doc.font("Helvetica-Bold").fontSize(8.2).text("Tel: +234 806 748 9645, +234 803 377 0933",68,78,{width:294,align:"center"});doc.font("Helvetica").fontSize(7.2).text("Email: info@omololuhospital.com",68,90,{width:294,align:"center"});
 doc.fillColor("#20252B").font("Helvetica-Bold").fontSize(10).text("Prescription form",left,109,{width:180});doc.font("Helvetica-Bold").fontSize(9).text("Date:",260,109,{width:35});doc.font("Helvetica").fontSize(8.5).text(new Date(prescription.created_at).toLocaleDateString("en-NG"),294,109,{width:78});
 doc.lineWidth(1).strokeColor("#333333").rect(left,131,width,445).stroke();doc.moveTo(left,160).lineTo(right,160).stroke();doc.moveTo(left,187).lineTo(right,187).stroke();
 doc.font("Helvetica-Bold").fontSize(8.4).fillColor("#222222").text("Clinic:",left+7,141).text("Age:",left+170,141).text("Patient's No:",left+230,141);doc.font("Helvetica").fontSize(8.2).text("________________",left+39,141).text(ageFromDob(patient.date_of_birth),left+195,141).text(patient.card_number||"—",left+292,141,{width:74});
 const parts=patient.full_name.trim().split(/\s+/);const surname=parts.shift()||"";const other=parts.join(" ");doc.font("Helvetica-Bold").fontSize(8.4).text("Surname:",left+7,168).text("Other name(s):",left+153,168);doc.font("Helvetica").fontSize(8.2).text(surname,left+55,168,{width:92}).text(other,left+224,168,{width:116});
 doc.save().fillColor("#D8DDE1").opacity(0.38).font("Times-Roman").fontSize(25).rotate(-43,{origin:[198,370]}).text("OMOLOLU HOSPITAL",52,360,{width:300,align:"center"}).restore();
 const hasStructuredDetails=[prescription.dosage,prescription.route,prescription.frequency,prescription.duration,prescription.quantity].some(value=>value!==null&&value!=="");
 if(!hasStructuredDetails&&prescription.instructions?.trim()){
  drawPrescriptionRichText(doc,prescription.instructions.trim(),left+12,204,width-24);
 }else{
  doc.fillColor("#20252B").font("Helvetica-Bold").fontSize(9.4).text(prescription.medication_name,left+12,204,{width:width-24});let y=221;
  const detail=(label:string,value:string|number|null)=>{if(value===null||value==="")return;doc.font("Helvetica-Bold").fontSize(8.2).fillColor("#303840").text(label+": ",left+12,y,{continued:true});doc.font("Helvetica").fontSize(8.2).fillColor("#20252B").text(String(value),{width:width-42,lineGap:2});y=doc.y+7;};
  detail("Dosage",prescription.dosage);detail("Route",prescription.route);detail("Frequency",prescription.frequency);detail("Duration",prescription.duration);detail("Quantity",prescription.quantity);detail("Refills",prescription.refills);if(prescription.instructions){doc.moveDown(.3).font("Helvetica-Bold").fontSize(8.2).text("Instructions:");doc.moveDown(.15);drawPrescriptionRichText(doc,prescription.instructions,left+12,doc.y,width-24);y=doc.y+7;}
  doc.font("Helvetica").fontSize(7.4).fillColor("#333333").text("Take medication only as directed by the prescribing clinician.",left+12,Math.min(Math.max(y+12,430),515),{width:width-24});
 }
 const fy=548;doc.strokeColor("#333333").lineWidth(0.7).moveTo(32,fy).lineTo(145,fy).stroke().moveTo(161,fy).lineTo(265,fy).stroke().moveTo(279,fy).lineTo(364,fy).stroke();doc.fillColor("#222222").font("Helvetica").fontSize(6.2).text("Full name of Physician",32,fy+5,{width:113,align:"center"}).text("Dr's Signature/GNO",161,fy+5,{width:104,align:"center"}).text("Pharmacist's Signature",279,fy+5,{width:85,align:"center"});
 doc.end();return {bytes:await complete,prescription,patient};
}