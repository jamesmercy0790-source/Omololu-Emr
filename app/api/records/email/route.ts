import { NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPatientPdf } from "@/lib/server/patient-pdf";
import { isPatientFileStorageKey } from "@/lib/server/patient-file-scope";
import { createPrescriptionPdf } from "@/lib/server/prescription-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";


function crc32(bytes:Buffer){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function makeZip(files:Array<{name:string;data:Buffer}>){
 const local:Buffer[]=[];const central:Buffer[]=[];let offset=0;
 for(const file of files){const name=Buffer.from(file.name.replace(/[^a-z0-9._/-]/gi,"_"));const crc=crc32(file.data);
  const head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0,6);head.writeUInt16LE(0,8);head.writeUInt32LE(crc,14);head.writeUInt32LE(file.data.length,18);head.writeUInt32LE(file.data.length,22);head.writeUInt16LE(name.length,26);head.writeUInt16LE(0,28);local.push(head,name,file.data);
  const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0,8);dir.writeUInt16LE(0,10);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(file.data.length,20);dir.writeUInt32LE(file.data.length,24);dir.writeUInt16LE(name.length,28);dir.writeUInt32LE(offset,42);central.push(dir,name);offset+=head.length+name.length+file.data.length;
 }
 const directory=Buffer.concat(central);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,directory,end]);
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
    if (documentType === "prescription") {
      if (typeof body.prescription_id !== "string") return jsonError("Select a prescription to email.");
      const generated = await createPrescriptionPdf(staff.supabase, body.prescription_id);
      if (generated.patient.id !== patient.id) return jsonError("That prescription does not belong to the selected patient.", 403);
      bytes = generated.bytes;
      attachmentName = (patient.full_name.replace(/[^a-z0-9-_]+/gi, "_") || "patient") + "_prescription.pdf";
      auditAction = "prescription.emailed";
      entityType = "prescription";
      entityId = body.prescription_id;
    } else {
      const generated = await createPatientPdf(staff.supabase, patient.id);
      bytes = generated.bytes;
      attachmentName = (patient.full_name.replace(/[^a-z0-9-_]+/gi, "_") || "patient") + "_medical_record.pdf";
      auditAction = "medical_record.emailed";
      entityType = "patient";
      entityId = patient.id;
    }
    const port = Number(SMTP_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return jsonError("The configured SMTP port is invalid.", 503);
    const transporter = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
    await transporter.sendMail({ from: EMAIL_FROM_ADDRESS, to: recipient, subject, text: message || "Please find the requested confidential medical document attached.", attachments: [{ filename: attachmentName, content: bytes, contentType: "application/pdf" }, ...(documentType==="medical_record"&&body.include_laboratory_zip===true?await (async()=>{const {data:reports,error}=await staff.supabase.from("laboratory_results").select("id,patient_id,storage_key,original_file_name,content_type,review_status").eq("patient_id",patient.id).eq("review_status","approved").order("result_date",{ascending:false}).limit(100);if(error)throw new Error("Approved laboratory results could not be loaded.");const files:Array<{name:string;data:Buffer}>=[];let totalBytes=0;for(const report of reports??[]){if(report.patient_id!==patient.id||!isPatientFileStorageKey(report.storage_key,patient.id,"laboratory"))throw new Error("A laboratory file is linked to a different patient record. Email delivery was stopped.");if(report.content_type!=="application/pdf")continue;const obj=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:report.storage_key}));if(!obj.Body)continue;const data=Buffer.from(await obj.Body.transformToByteArray());totalBytes+=data.length;if(totalBytes>12*1024*1024)throw new Error("The approved laboratory ZIP exceeds the 12 MB email attachment limit. Send fewer or smaller laboratory reports.");files.push({name:report.original_file_name||("laboratory-"+report.id+".pdf"),data});}if(!files.length)return [];return [{filename:(patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")||"patient")+"_laboratory_results.zip",content:makeZip(files),contentType:"application/zip"}];})():[])] });
    await writeAudit({ actorStaffId: staff.staff.id, action: auditAction, entityType, entityId, patientId: patient.id, metadata: { recipient, subject, documentType } });
    return Response.json({ ok: true, message: "The email was accepted by the configured mail server." }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "The medical document email could not be sent.", 502);
  }
}
