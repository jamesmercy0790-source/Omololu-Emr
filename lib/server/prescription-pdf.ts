import "server-only";
import PDFDocument from "pdfkit";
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

  const letterheadTop = doc.y;
  doc.fillColor("#174E7A").font("Helvetica-Bold").fontSize(22).text("OMOLOLU HOSPITAL", 52, letterheadTop, { width: 491, align: "center" });
  doc.fillColor("#5B6B78").font("Helvetica").fontSize(9).text("HEALTH DESK · MEDICAL PRESCRIPTION", 52, doc.y + 3, { width: 491, align: "center" });
  doc.fillColor("#174E7A").font("Helvetica").fontSize(8).text("Contact: info@omololuhospital.com", 52, doc.y + 3, { width: 491, align: "center", link: "mailto:info@omololuhospital.com" });
  doc.moveDown(1.2);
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
