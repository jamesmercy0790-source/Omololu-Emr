import "server-only";
import PDFDocument from "pdfkit";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/server/r2";
import { isPatientFileStorageKey } from "@/lib/server/patient-file-scope";
import type { SupabaseClient } from "@supabase/supabase-js";

type DbRow = Record<string, unknown>;
type PatientPdfPatient = DbRow & {
  id: string;
  full_name: string;
  card_number: string;
  email: string | null;
};

const value = (record: DbRow, key: string, fallback = "—"): string => {
  const item = record[key];
  return item === null || item === undefined || item === "" ? fallback : String(item);
};
const dateValue = (record: DbRow, key: string): string => {
  const item = record[key];
  if (typeof item !== "string" && typeof item !== "number") return "Not recorded";
  const date = new Date(item);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString();
};

export async function createPatientPdf(
  supabase: SupabaseClient,
  patientId: string,
): Promise<{ bytes: Buffer; patient: PatientPdfPatient }> {
  const { data: patientData, error: patientError } = await supabase
    .from("patients").select("*").eq("id", patientId).maybeSingle();
  if (patientError || !patientData) throw new Error("Patient record not found or access denied.");
  const patient = patientData as unknown as PatientPdfPatient;

  const queries = await Promise.all([
    supabase.from("encounters").select("*").eq("patient_id", patientId).order("encounter_date", { ascending: false }).limit(100),
    supabase.from("patient_vitals").select("*").eq("patient_id", patientId).order("measured_at", { ascending: false }).limit(100),
    supabase.from("patient_allergies").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("patient_conditions").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("prescriptions").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("laboratory_results").select("patient_id,storage_key,test_name,category,laboratory_name,result_date,status,original_file_name,notes").eq("patient_id", patientId).eq("review_status","approved").order("result_date", { ascending: false }),
    supabase.from("patient_documents").select("patient_id,storage_key,document_type,description,original_file_name,created_at").eq("patient_id", patientId).eq("review_status","approved").order("created_at", { ascending: false }),
    supabase.from("family_history").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
  ]);
  if (queries.some(query => query.error)) {
    throw new Error("Unable to assemble the complete medical record for export.");
  }

  const [encounters, vitals, allergies, conditions, prescriptions, labs, documents, familyHistory] =
    queries.map(query => (query.data ?? []) as unknown as DbRow[]);

  for (const report of (queries[5].data ?? []) as unknown as DbRow[]) {
    if (report.patient_id !== patientId || !isPatientFileStorageKey(report.storage_key, patientId, "laboratory")) {
      throw new Error("A laboratory file is linked to a different patient record. Medical record export was stopped.");
    }
  }
  for (const file of (queries[6].data ?? []) as unknown as DbRow[]) {
    if (file.patient_id !== patientId || !isPatientFileStorageKey(file.storage_key, patientId, "documents")) {
      throw new Error("A document is linked to a different patient record. Medical record export was stopped.");
    }
  }

  const doc = new PDFDocument({
    size: "A4",
    margin: 48,
    bufferPages: true,
    info: { Title: "Confidential Patient Medical Record", Author: "Omololu Hospital" },
  });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const blue = "#174E7A";
  const muted = "#5B6B78";
  const section = (heading: string) => {
    doc.moveDown(0.7).fillColor(blue).font("Helvetica-Bold").fontSize(12).text(heading.toUpperCase());
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor("#D9E5EF").stroke();
    doc.moveDown(0.55).fillColor("#243746").font("Helvetica").fontSize(9);
  };
  const row = (label: string, item: unknown) => {
    const text = item === null || item === undefined || item === "" ? "Not recorded" : String(item);
    doc.font("Helvetica-Bold").fillColor(muted).text(label + ": ", { continued: true });
    doc.font("Helvetica").fillColor("#243746").text(text, { lineGap: 2 });
  };
  const block = (heading: string, lines: string[]) => {
    doc.moveDown(0.3).font("Helvetica-Bold").fillColor("#2C4B64").fontSize(9).text(heading);
    doc.font("Helvetica").fillColor("#354B5C").fontSize(9);
    lines.forEach(line => doc.text(line, { indent: 8, lineGap: 2 }));
  };

  doc.save();doc.rect(0,0,595.28,17).fill("#12377F");doc.rect(0,825,595.28,17).fill("#12377F");
  doc.fillColor("#C92E36").font("Helvetica-Bold").fontSize(23).text("♥",34,34,{width:65,align:"center"});
  doc.fillColor(blue).font("Times-Bold").fontSize(12).text("Omololu Hospital",25,62,{width:85,align:"center"}).fontSize(8).text("Quality healthcare for you",20,78,{width:95,align:"center"});
  doc.fillColor(blue).font("Times-Bold").fontSize(14).text("OMOLOLU HOSPITAL",135,31,{width:330,align:"center"}).fontSize(13).text("AND DIAGNOSTIC SERVICES",135,47,{width:330,align:"center"});
  doc.fillColor("#C92E36").font("Times-Bold").fontSize(10).text("Office of the Chief Medical Director",135,64,{width:330,align:"center"});
  doc.fillColor(blue).font("Times-Bold").fontSize(10).text("Prof. & Dr. (Mrs.) Omololu-Aso",135,78,{width:330,align:"center"}).fontSize(9).text("B.Sc; M.Sc; MBChB; MPH; Ph.D (Ife)",135,91,{width:330,align:"center"});
  doc.font("Helvetica-Bold").fontSize(9).text("RC: 3377575",475,80,{width:80,align:"center"});doc.moveTo(44,126).lineTo(551,126).lineWidth(.5).strokeColor("#B8C7D8").stroke();
  doc.font("Times-Bold").fontSize(9).fillColor("#222222").text("Our Ref…………………………………… Your Ref……………………………………",40,134,{width:510});
  doc.font("Times-Roman").fontSize(9).text(new Date().toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}),390,149,{width:160,align:"right"});doc.restore();doc.y=178;
  doc.moveDown(0.8).fillColor("#182F42").font("Helvetica-Bold").fontSize(15).text(patient.full_name);
  doc.fillColor(muted).font("Helvetica").fontSize(9)
    .text("Patient card: " + patient.card_number + "     Generated: " + new Date().toLocaleString());

  section("Patient demographics");
  row("Date of birth", patient.date_of_birth);
  row("Gender", patient.gender);
  row("Phone", patient.phone);
  row("Email", patient.email);
  row("Address", patient.address);
  row("Occupation", patient.occupation);
  row("Marital status", patient.marital_status);
  row("Blood group / Genotype", [patient.blood_group, patient.genotype].filter(Boolean).join(" / "));
  row("Insurance", [patient.insurance_provider, patient.insurance_number].filter(Boolean).join(" · "));
  row("Emergency contact", [patient.emergency_contact_name, patient.emergency_contact_relationship, patient.emergency_contact_phone].filter(Boolean).join(" · "));

  section("Allergies and clinical conditions");
  if (!allergies.length && !conditions.length) doc.text("No allergies or conditions recorded.");
  allergies.forEach(item => block("Allergy: " + value(item, "allergen"), [
    "Severity: " + value(item, "severity", "Unknown"),
    "Reaction: " + value(item, "reaction", "Not recorded"),
    "Notes: " + value(item, "notes"),
  ]));
  conditions.forEach(item => block(value(item, "condition_name"), [
    "Status: " + value(item, "status"),
    "Onset: " + value(item, "onset_date", "Not recorded"),
    "Notes: " + value(item, "notes"),
  ]));

  section("Vital signs and measurements");
  if (!vitals.length) doc.text("No measurements recorded.");
  vitals.forEach(item => block(dateValue(item, "measured_at"), [
    "Blood pressure: " + value(item, "systolic_bp") + "/" + value(item, "diastolic_bp") + " mmHg",
    "Pulse: " + value(item, "pulse_bpm") + " bpm · Temperature: " + value(item, "temperature_c") + " °C",
    "Height: " + value(item, "height_cm") + " cm · Weight: " + value(item, "weight_kg") + " kg · BMI: " + value(item, "bmi"),
    "Oxygen saturation: " + value(item, "oxygen_saturation") + "% · Respiratory rate: " + value(item, "respiratory_rate"),
    "Notes: " + value(item, "notes"),
  ]));

  section("Consultation history");
  if (!encounters.length) doc.text("No consultations recorded.");
  encounters.forEach(item => block(dateValue(item, "encounter_date") + " · " + value(item, "status"), [
    "Presenting complaint: " + value(item, "chief_complaint"),
    "History: " + value(item, "history_of_present_illness"),
    "Review of systems: " + (typeof item.review_of_systems === "object" ? JSON.stringify(item.review_of_systems) : "—"),
    "Examination: " + value(item, "examination_notes"),
    "Assessment / diagnosis: " + value(item, "assessment", value(item, "diagnosis")),
    "Treatment plan: " + value(item, "treatment_plan"),
    "Follow-up: " + value(item, "follow_up_date"),
    "Signed: " + (item.signed_at ? dateValue(item, "signed_at") : "Not signed"),
  ]));

  section("Prescriptions");
  if (!prescriptions.length) doc.text("No prescriptions recorded.");
  prescriptions.forEach(item => block(value(item, "medication_name"), [
    [item.dosage, item.route, item.frequency, item.duration].filter(Boolean).map(String).join(" · "),
    "Quantity: " + value(item, "quantity") + " · Refills: " + value(item, "refills") + " · Status: " + value(item, "status"),
    "Instructions: " + value(item, "instructions"),
  ]));

  section("Laboratory results");
  if (!labs.length) doc.text("No laboratory results recorded.");
  labs.forEach(item => block(value(item, "test_name"), [
    "Date: " + value(item, "result_date") + " · Category: " + value(item, "category") + " · Laboratory: " + value(item, "laboratory_name"),
    "File: " + value(item, "original_file_name") + " · Status: " + value(item, "status"),
    "Notes: " + value(item, "notes"),
  ]));

  section("Patient documents");
  if (!documents.length) doc.text("No documents attached.");
  documents.forEach(item => doc.text(
    value(item, "document_type") + " — " + value(item, "original_file_name") + " · " +
    dateValue(item, "created_at") + " · " + value(item, "description", ""),
  ));

  section("Family medical history");
  if (!familyHistory.length) doc.text("No family history recorded.");
  familyHistory.forEach(item => block(value(item, "condition_name"), [
    "Relationship: " + value(item, "relationship") + " · Family member: " + value(item, "family_member_name", "Not recorded"),
    "Age at diagnosis: " + value(item, "age_at_diagnosis", "Not recorded"),
    "Notes: " + value(item, "notes"),
  ]));

  doc.moveDown(1).fillColor(muted).font("Helvetica").fontSize(8)
    .text("This document contains confidential health information. It is intended only for authorized care and administration. Store and share it securely.", { align: "center" });
  doc.end();
  return { bytes: await completed, patient };
}
