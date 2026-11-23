import { NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { createZip } from "@/lib/server/zip";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPatientPdf } from "@/lib/server/patient-pdf";
import { createPrescriptionPdf } from "@/lib/server/prescription-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const staff = await getStaffContext();
  if (!staff) return jsonError("Authentication required.", 401);
  if (!["doctor", "associate_doctor", "records_staff", "nurse"].includes(staff.staff.role)) return jsonError("You do not have permission to email medical documents.", 403);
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
    const attachments:Array<{filename:string;content:Buffer;contentType:string}>=[{filename:attachmentName,content:bytes,contentType:"application/pdf"}];
    let laboratoryCount=0;
    if(documentType==="medical_record"){
      const {data:labRows,error:labError}=await staff.supabase.from("laboratory_results").select("storage_key,original_file_name,content_type").eq("patient_id",patient.id).eq("review_status","approved").order("result_date",{ascending:false}).limit(100);
      if(labError)return jsonError("Unable to collect the approved laboratory reports for email.",500);
      if((labRows??[]).length){
        const entries:Array<{name:string;data:Buffer}>=[];
        let totalBytes=0;
        for(const [index,row] of (labRows??[]).entries()){
          const object=await getR2Client().send(new GetObjectCommand({Bucket:getR2BucketName(),Key:row.storage_key}));
          if(!object.Body)throw new Error("An approved laboratory report could not be read from secure storage.");
          const data=Buffer.from(await object.Body.transformToByteArray());
          totalBytes+=data.byteLength;
          if(totalBytes>50*1024*1024)throw new Error("The approved laboratory reports exceed the 50 MB email attachment limit.");
          const original=String(row.original_file_name||("laboratory-result-"+(index+1)+".pdf")).replace(/[\\/\\:*?"<>|]/g,"_");
          entries.push({name:String(index+1).padStart(2,"0")+"_"+original,data});
        }
        const archive=createZip(entries);
        attachments.push({filename:(patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")||"patient")+"_laboratory_results.zip",content:archive,contentType:"application/zip"});
        laboratoryCount=entries.length;
      }
    }
    const port = Number(SMTP_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return jsonError("The configured SMTP port is invalid.", 503);
    const transporter = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
    const emailText=(message || "Please find the requested confidential medical document attached.")+(laboratoryCount?"\n\nApproved laboratory reports are included in the attached ZIP archive ("+laboratoryCount+" files).":"");
    await transporter.sendMail({ from: EMAIL_FROM_ADDRESS, to: recipient, subject, text: emailText, attachments });
    await writeAudit({ actorStaffId: staff.staff.id, action: auditAction, entityType, entityId, patientId: patient.id, metadata: { recipient, subject, documentType, laboratory_zip_count: laboratoryCount } });
    return Response.json({ ok: true, message: "The email was accepted by the configured mail server." }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "The medical document email could not be sent.", 502);
  }
}
