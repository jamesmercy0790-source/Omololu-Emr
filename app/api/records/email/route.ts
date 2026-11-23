import { NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPatientPdf } from "@/lib/server/patient-pdf";
import { createPrescriptionPdf } from "@/lib/server/prescription-pdf";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function crc32(bytes:Buffer){
 let crc=0xffffffff;
 for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
function zipFiles(files:Array<{name:string;bytes:Buffer}>){
 const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
 const stamp=new Date(),dosTime=(stamp.getHours()<<11)|(stamp.getMinutes()<<5)|(Math.floor(stamp.getSeconds()/2)),dosDate=((Math.max(1980,stamp.getFullYear())-1980)<<9)|((stamp.getMonth()+1)<<5)|stamp.getDate();
 for(const file of files){
  const name=Buffer.from(file.name.replace(/[^a-z0-9._/-]/gi,"_").slice(0,180),"utf8"),data=file.bytes,crc=crc32(data);
  const lh=Buffer.alloc(30);lh.writeUInt32LE(0x04034b50,0);lh.writeUInt16LE(20,4);lh.writeUInt16LE(0x0800,6);lh.writeUInt16LE(0,8);lh.writeUInt16LE(dosTime,10);lh.writeUInt16LE(dosDate,12);lh.writeUInt32LE(crc,14);lh.writeUInt32LE(data.length,18);lh.writeUInt32LE(data.length,22);lh.writeUInt16LE(name.length,26);lh.writeUInt16LE(0,28);
  local.push(lh,name,data);
  const ch=Buffer.alloc(46);ch.writeUInt32LE(0x02014b50,0);ch.writeUInt16LE(20,4);ch.writeUInt16LE(20,6);ch.writeUInt16LE(0x0800,8);ch.writeUInt16LE(0,10);ch.writeUInt16LE(dosTime,12);ch.writeUInt16LE(dosDate,14);ch.writeUInt32LE(crc,16);ch.writeUInt32LE(data.length,20);ch.writeUInt32LE(data.length,24);ch.writeUInt16LE(name.length,28);ch.writeUInt16LE(0,30);ch.writeUInt16LE(0,32);ch.writeUInt16LE(0,34);ch.writeUInt16LE(0,36);ch.writeUInt32LE(0,38);ch.writeUInt32LE(offset,42);
  central.push(ch,name);offset+=lh.length+name.length+data.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);end.writeUInt16LE(0,20);
 return Buffer.concat([...local,directory,end]);
}

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor", "records_staff", "nurse"].includes(staff.staff.role)) return jsonError("You do not have permission to email medical documents.", 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.patient_id !== "string" || (body.recipient_email !== undefined && typeof body.recipient_email !== "string")) return jsonError("A patient is required.");
  const requestedRecipient = typeof body.recipient_email === "string" ? body.recipient_email.trim().toLowerCase() : "";
  const documentType = body.document_type === "prescription" ? "prescription" : "medical_record";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!subject || subject.length > 180) return jsonError("Enter an email subject (maximum 180 characters).");
  if (message.length > 5000) return jsonError("The email message is too long.");
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM_ADDRESS } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM_ADDRESS) return jsonError("Email delivery is not configured. Check the hospital SMTP settings.", 503);
  try {
    const { data: patient, error: patientError } = await staff.supabase.from("patients").select("id,full_name,email").eq("id", body.patient_id).maybeSingle();
    if (patientError || !patient) return jsonError("Patient record not found or access denied.", 404);
    const recipient = requestedRecipient || patient.email?.trim().toLowerCase() || "";
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return jsonError("This patient has no valid email address. Add an email to the patient profile before sending.");
    if (!patient.email || patient.email.trim().toLowerCase() !== recipient) return jsonError("For privacy, the recipient must match the email address saved in this patient profile.", 403);
    let bytes: Buffer;
    let attachmentName: string;
    let auditAction: string;
    let entityType: string;
    let entityId: string;
    const attachments:Array<{filename:string;content:Buffer;contentType:string}>=[];
    let laboratoryZipCount=0;
    if (documentType === "prescription") {
      if (typeof body.prescription_id !== "string") return jsonError("Select a prescription to email.");
      const generated = await createPrescriptionPdf(staff.supabase, body.prescription_id);
      if (generated.patient.id !== patient.id) return jsonError("That prescription does not belong to the selected patient.", 403);
      bytes = generated.bytes;
      attachmentName = (patient.full_name.replace(/[^a-z0-9-_]+/gi, "_") || "patient") + "_prescription.pdf";
      attachments.push({filename:attachmentName,content:bytes,contentType:"application/pdf"});
      auditAction = "prescription.emailed";
      entityType = "prescription";
      entityId = body.prescription_id;
    } else {
      const generated = await createPatientPdf(staff.supabase, patient.id);
      bytes = generated.bytes;
      attachmentName = (patient.full_name.replace(/[^a-z0-9-_]+/gi, "_") || "patient") + "_medical_record.pdf";
      attachments.push({filename:attachmentName,content:bytes,contentType:"application/pdf"});
      const {data:labResults,error:labError}=await staff.supabase.from("laboratory_results").select("id,original_file_name,content_type,storage_key,result_date").eq("patient_id",patient.id).eq("review_status","approved").eq("content_type","application/pdf").order("result_date",{ascending:false}).limit(100);
      if(labError)throw new Error("Approved laboratory reports could not be loaded for the email.");
      if(labResults?.length){
        const files:Array<{name:string;bytes:Buffer}>=[];let total=0;
        for(const lab of labResults){
          if(!lab.storage_key)continue;
          const object=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:lab.storage_key}));
          if(!object.Body)throw new Error("A laboratory report could not be retrieved from private storage.");
          const report=Buffer.from(await object.Body.transformToByteArray());total+=report.byteLength;
          if(total>18*1024*1024)throw new Error("The approved laboratory reports exceed the safe email attachment limit. Send the reports separately.");
          const safeName=(lab.original_file_name||("laboratory-report-"+lab.id+".pdf")).replace(/[^a-z0-9._-]/gi,"_");
          files.push({name:lab.result_date+"_"+safeName,bytes:report});
        }
        if(files.length){attachments.push({filename:(patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")||"patient")+"_laboratory_results.zip",content:zipFiles(files),contentType:"application/zip"});laboratoryZipCount=files.length;}
      }
      auditAction = "medical_record.emailed";
      entityType = "patient";
      entityId = patient.id;
    }
    const port = Number(SMTP_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return jsonError("The configured SMTP port is invalid.", 503);
    const transporter = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
    await transporter.sendMail({ from: EMAIL_FROM_ADDRESS, to: recipient, subject, text: message || "Please find the requested confidential medical document attached.", attachments });
    await writeAudit({ actorStaffId: staff.staff.id, action: auditAction, entityType, entityId, patientId: patient.id, metadata: { recipient, subject, documentType, laboratory_zip_count: laboratoryZipCount } });
    return Response.json({ ok: true, message: laboratoryZipCount ? "The medical record and "+laboratoryZipCount+" approved laboratory report(s) were emailed." : "The email was accepted by the configured mail server." }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "The medical document email could not be sent.", 502);
  }
}
