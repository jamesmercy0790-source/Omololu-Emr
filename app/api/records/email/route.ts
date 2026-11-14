import { NextRequest } from "next/server";
import nodemailer from "nodemailer";
import { getStaffContext, jsonError, writeAudit } from "@/lib/server/auth";
import { createPatientPdf } from "@/lib/server/patient-pdf";

export const dynamic="force-dynamic";
export const runtime="nodejs";

export async function POST(request:NextRequest){
  const staff=await getStaffContext();
  if(!staff)return jsonError("Authentication required.",401);
  if(!["doctor","records_staff"].includes(staff.staff.role))return jsonError("You do not have permission to email medical records.",403);
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body||typeof body.patient_id!=="string"||typeof body.recipient_email!=="string")return jsonError("Patient and recipient email are required.");
  const recipient=body.recipient_email.trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return jsonError("Enter a valid recipient email address.");
  const {SMTP_HOST,SMTP_PORT,SMTP_USER,SMTP_PASSWORD,EMAIL_FROM_ADDRESS}=process.env;
  if(!SMTP_HOST||!SMTP_PORT||!SMTP_USER||!SMTP_PASSWORD||!EMAIL_FROM_ADDRESS)return jsonError("Email delivery is not configured. Add the SMTP settings in Vercel first.",503);
  try{
    const {bytes,patient}=await createPatientPdf(staff.supabase,body.patient_id);
    if(!patient.email||patient.email.trim().toLowerCase()!==recipient)return jsonError("For privacy, the recipient must match the email address saved in this patient's profile.",403);
    const port=Number(SMTP_PORT);
    if(!Number.isInteger(port)||port<1||port>65535)return jsonError("The configured SMTP port is invalid.",503);
    const transporter=nodemailer.createTransport({
      host:SMTP_HOST,
      port,
      secure:port===465,
      auth:{user:SMTP_USER,pass:SMTP_PASSWORD},
      tls:{minVersion:"TLSv1.2"},
      connectionTimeout:10000,
      greetingTimeout:10000,
      socketTimeout:20000,
    });
    await transporter.sendMail({
      from:EMAIL_FROM_ADDRESS,
      to:recipient,
      subject:"Confidential medical record — "+patient.full_name,
      text:"Please find the requested confidential medical record attached. This message and attachment contain private health information. If you are not the intended recipient, please notify the hospital and delete this email.",
      attachments:[{filename:patient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_medical_record.pdf",content:bytes,contentType:"application/pdf"}],
    });
    await writeAudit({actorStaffId:staff.staff.id,action:"medical_record.emailed",entityType:"patient",entityId:patient.id,patientId:patient.id,metadata:{recipient}});
    return Response.json({ok:true,message:"The medical record email was accepted by the configured mail server."},{headers:{"Cache-Control":"no-store, max-age=0"}});
  }catch(error){
    return jsonError(error instanceof Error?error.message:"The medical record email could not be sent.",502);
  }
}
