import "server-only";
import PDFDocument from "pdfkit";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import type { SupabaseClient } from "@supabase/supabase-js";

type PrescriptionRow = {
  id: string;
  patient_id: string;
  prescribed_by: string;
  created_at: string;
  medication_name: string;
  dosage: string | null;
  route: string | null;
  frequency: string | null;
  duration: string | null;
  quantity: number | null;
  refills: number;
  instructions: string | null;
};
type PatientRow = {
  id: string;
  full_name: string;
  card_number: string;
  date_of_birth: string | null;
  gender: string | null;
  phone: string | null;
};

export async function createPrescriptionPdf(
  supabase: SupabaseClient,
  id: string,
): Promise<{ bytes: Buffer; prescription: PrescriptionRow; patient: PatientRow }> {
  const { data: prescriptionData, error } = await supabase
    .from("prescriptions").select("*").eq("id", id).maybeSingle();
  if (error || !prescriptionData) throw new Error("Prescription not found or access denied.");
  const prescription = prescriptionData as unknown as PrescriptionRow;

  const { data: patientData, error: patientError } = await supabase
    .from("patients").select("id,full_name,card_number,date_of_birth,gender,phone")
    .eq("id", prescription.patient_id).maybeSingle();
  if (patientError || !patientData) throw new Error("Patient record not found.");
  const patient = patientData as unknown as PatientRow;

  const { data: doctorData } = await supabase
    .from("staff_profiles").select("full_name,email").eq("id", prescription.prescribed_by).maybeSingle();
  const doctorName = doctorData && typeof doctorData.full_name === "string"
    ? doctorData.full_name
    : "Authorized clinician";

  const doc = new PDFDocument({
    size: "A4",
    margin: 52,
    info: { Title: "Omololu Hospital Prescription", Author: "Omololu Hospital" },
  });
  const chunks: Buffer[] = [];
  const complete = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  let favicon: Buffer | null = null;
  try {
    const { data: branding } = await supabase.from("hospital_branding").select("logo_storage_key").eq("id", 1).maybeSingle();
    if (branding?.logo_storage_key) {
      const object = await getR2Client().send(new GetObjectCommand({ Bucket: getR2BucketName(), Key: branding.logo_storage_key }));
      if (object.Body && ["image/png","image/jpeg"].includes(object.ContentType || "")) favicon = Buffer.from(await object.Body.transformToByteArray());
    }
  } catch { /* The letterhead has a built-in fallback mark. */ }
  const letterheadTop = doc.y;
  if (favicon) { try { doc.image(favicon, 58, letterheadTop + 2, { fit: [38, 38] }); } catch { favicon = null; } }
  if (!favicon) { doc.roundedRect(60, letterheadTop + 3, 34, 34, 8).fill("#174E7A"); doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(11).text("OH", 60, letterheadTop + 14, { width: 34, align: "center" }); }
  doc.fillColor("#174E7A").font("Times-Bold").fontSize(26).text("OMOLOLU HOSPITAL", 100, letterheadTop + 1, { width: 443, align: "center" });
  doc.fillColor("#5B6B78").font("Helvetica-Bold").fontSize(9).text("HEALTH DESK  |  MEDICAL PRESCRIPTION", 100, letterheadTop + 30, { width: 443, align: "center" });
  const hospitalAddress = process.env.HOSPITAL_ADDRESS?.trim();
  const hospitalPhone = process.env.HOSPITAL_PHONE?.trim();
  const contactLine = ["info@omololuhospital.com", hospitalPhone].filter(Boolean).join("  |  ");
  if (hospitalAddress) doc.fillColor("#5B6B78").font("Helvetica").fontSize(8).text(hospitalAddress, 52, letterheadTop + 44, { width: 491, align: "center" });
  doc.fillColor("#174E7A").font("Helvetica").fontSize(9).text("Contact: " + contactLine, 52, letterheadTop + (hospitalAddress ? 56 : 47), { width: 491, align: "center", link: "mailto:info@omololuhospital.com" });
  doc.moveTo(52, letterheadTop + 72).lineTo(543, letterheadTop + 72).lineWidth(1.5).strokeColor("#174E7A").stroke();
  doc.y = letterheadTop + 81;
  doc.moveDown(1).fillColor("#243746").font("Helvetica-Bold").fontSize(15).text(patient.full_name);
  doc.font("Helvetica").fontSize(9).fillColor("#5B6B78")
    .text("Patient card: " + patient.card_number + "    Date: " + new Date(prescription.created_at).toLocaleDateString());
  doc.moveDown(1).fillColor("#174E7A").font("Helvetica-Bold").fontSize(11).text("PRESCRIBED MEDICATION");
  doc.moveDown(0.5).fillColor("#243746").font("Helvetica-Bold").fontSize(16).text(prescription.medication_name);

  const row = (label: string, item: string | number | null) => {
    doc.moveDown(0.5).font("Helvetica-Bold").fontSize(9).fillColor("#5B6B78").text(label + ": ", { continued: true });
    doc.font("Helvetica").fillColor("#243746").text(item === null || item === "" ? "—" : String(item));
  };
  row("Dosage", prescription.dosage);
  row("Route", prescription.route);
  row("Frequency", prescription.frequency);
  row("Duration", prescription.duration);
  row("Quantity", prescription.quantity);
  row("Refills", prescription.refills);
  row("Instructions", prescription.instructions);

  doc.moveDown(2).fillColor("#243746").font("Helvetica-Bold").fontSize(10).text("Prescribed by");
  doc.font("Helvetica").fontSize(10).text(doctorName);
  doc.moveDown(3).moveTo(52, doc.y).lineTo(240, doc.y).strokeColor("#9AAAB8").stroke();
  doc.moveDown(0.4).fillColor("#5B6B78").fontSize(8).text("Clinician signature");
  doc.moveDown(2).fontSize(8).text("This prescription contains confidential medical information. Use only for the care of the named patient.");
  doc.end();
  return { bytes: await complete, prescription, patient };
}
