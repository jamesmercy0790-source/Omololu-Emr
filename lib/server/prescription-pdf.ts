import "server-only";
import PDFDocument from "pdfkit";

export async function createPrescriptionPdf(supabase:any,id:string):Promise<{bytes:Buffer;prescription:any;patient:any}>{
 const {data:prescription,error}=await supabase.from("prescriptions").select("*").eq("id",id).maybeSingle();
 if(error||!prescription)throw new Error("Prescription not found or access denied.");
 const {data:patient, error:patientError}=await supabase.from("patients").select("id,full_name,card_number,date_of_birth,gender,phone").eq("id",prescription.patient_id).maybeSingle();
 if(patientError||!patient)throw new Error("Patient record not found.");
 const {data:doctor}=await supabase.from("staff_profiles").select("full_name,email").eq("id",prescription.prescribed_by).maybeSingle();
 const doc=new PDFDocument({size:"A4",margin:52,info:{Title:"Omololu Hospital Prescription",Author:"Omololu Hospital"}});
 const chunks:Buffer[]=[];
 const complete=new Promise<Buffer>((resolve,reject)=>{doc.on("data",(c:Buffer)=>chunks.push(Buffer.from(c)));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);});
 doc.fillColor("#174E7A").font("Helvetica-Bold").fontSize(22).text("OMOLOLU HOSPITAL");
 doc.fillColor("#5B6B78").font("Helvetica").fontSize(9).text("MEDICAL PRESCRIPTION");
 doc.moveDown(1).fillColor("#243746").font("Helvetica-Bold").fontSize(15).text(patient.full_name);
 doc.font("Helvetica").fontSize(9).fillColor("#5B6B78").text("Patient card: "+patient.card_number+"    Date: "+new Date(prescription.created_at).toLocaleDateString());
 doc.moveDown(1).fillColor("#174E7A").font("Helvetica-Bold").fontSize(11).text("PRESCRIBED MEDICATION");
 doc.moveDown(.5).fillColor("#243746").font("Helvetica-Bold").fontSize(16).text(prescription.medication_name);
 const row=(label:string,value:any)=>{doc.moveDown(.5).font("Helvetica-Bold").fontSize(9).fillColor("#5B6B78").text(label+": ",{continued:true});doc.font("Helvetica").fillColor("#243746").text(value==null||value===""?"—":String(value));};
 row("Dosage",prescription.dosage);row("Route",prescription.route);row("Frequency",prescription.frequency);row("Duration",prescription.duration);row("Quantity",prescription.quantity);row("Refills",prescription.refills);row("Instructions",prescription.instructions);
 doc.moveDown(2).fillColor("#243746").font("Helvetica-Bold").fontSize(10).text("Prescribed by");
 doc.font("Helvetica").fontSize(10).text(doctor?.full_name||"Authorized clinician");
 doc.moveDown(3).moveTo(52,doc.y).lineTo(240,doc.y).strokeColor("#9AAAB8").stroke();
 doc.moveDown(.4).fillColor("#5B6B78").fontSize(8).text("Clinician signature");
 doc.moveDown(2).fontSize(8).text("This prescription contains confidential medical information. Use only for the care of the named patient.");
 doc.end();
 return {bytes:await complete,prescription,patient};
}
