import "server-only";
import PDFDocument from "pdfkit";

export async function createPatientPdf(supabase: any, patientId: string): Promise<{ bytes: Buffer; patient: any }> {
  const { data: patient, error: patientError } = await supabase.from("patients").select("*").eq("id", patientId).maybeSingle();
  if (patientError || !patient) throw new Error("Patient record not found or access denied.");

  const queries = await Promise.all([
    supabase.from("encounters").select("*").eq("patient_id", patientId).order("encounter_date", { ascending: false }).limit(100),
    supabase.from("patient_vitals").select("*").eq("patient_id", patientId).order("measured_at", { ascending: false }).limit(100),
    supabase.from("patient_allergies").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("patient_conditions").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("prescriptions").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("laboratory_results").select("test_name,category,laboratory_name,result_date,status,original_file_name,notes").eq("patient_id", patientId).order("result_date", { ascending: false }),
    supabase.from("patient_documents").select("document_type,description,original_file_name,created_at").eq("patient_id", patientId).order("created_at", { ascending: false }),
    supabase.from("family_history").select("*").eq("patient_id", patientId).order("created_at", { ascending: false }),
  ]);
  const errors = queries.filter(q => q.error);
  if (errors.length) throw new Error("Unable to assemble the complete medical record for export.");

  const [encounters,vitals,allergies,conditions,prescriptions,labs,documents,familyHistory] = queries.map(q=>q.data ?? []);
  const doc = new PDFDocument({ size:"A4", margin:48, bufferPages:true, info:{Title:"Confidential Patient Medical Record",Author:"Omololu Hospital"} });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve,reject)=>{
    doc.on("data",(chunk:Buffer)=>chunks.push(Buffer.from(chunk)));
    doc.on("end",()=>resolve(Buffer.concat(chunks)));
    doc.on("error",reject);
  });

  const blue="#174E7A";
  const muted="#5B6B78";
  const section=(title:string)=>{
    doc.moveDown(0.7).fillColor(blue).font("Helvetica-Bold").fontSize(12).text(title.toUpperCase());
    doc.moveTo(48,doc.y+4).lineTo(547,doc.y+4).strokeColor("#D9E5EF").stroke();
    doc.moveDown(0.55).fillColor("#243746").font("Helvetica").fontSize(9);
  };
  const row=(label:string,value:unknown)=>{
    const text=value===null||value===undefined||value===""?"Not recorded":String(value);
    doc.font("Helvetica-Bold").fillColor(muted).text(label+": ",{continued:true});
    doc.font("Helvetica").fillColor("#243746").text(text,{lineGap:2});
  };
  const block=(heading:string,lines:string[])=>{
    doc.moveDown(0.3).font("Helvetica-Bold").fillColor("#2C4B64").fontSize(9).text(heading);
    doc.font("Helvetica").fillColor("#354B5C").fontSize(9);
    lines.forEach(line=>doc.text(line,{indent:8,lineGap:2}));
  };

  doc.fillColor(blue).font("Helvetica-Bold").fontSize(20).text("OMOLOLU HOSPITAL");
  doc.fillColor(muted).font("Helvetica").fontSize(9).text("CONFIDENTIAL ELECTRONIC MEDICAL RECORD");
  doc.moveDown(0.8).fillColor("#182F42").font("Helvetica-Bold").fontSize(15).text(patient.full_name);
  doc.fillColor(muted).font("Helvetica").fontSize(9).text("Patient card: "+patient.card_number+"     Generated: "+new Date().toLocaleString());
  section("Patient demographics");
  row("Date of birth",patient.date_of_birth);
  row("Gender",patient.gender);
  row("Phone",patient.phone);
  row("Email",patient.email);
  row("Address",patient.address);
  row("Occupation",patient.occupation);
  row("Marital status",patient.marital_status);
  row("Blood group / Genotype",[patient.blood_group,patient.genotype].filter(Boolean).join(" / "));
  row("Insurance",[patient.insurance_provider,patient.insurance_number].filter(Boolean).join(" · "));
  row("Emergency contact",[patient.emergency_contact_name,patient.emergency_contact_relationship,patient.emergency_contact_phone].filter(Boolean).join(" · "));

  section("Allergies and clinical conditions");
  if(!allergies.length&&!conditions.length)doc.text("No allergies or conditions recorded.");
  allergies.forEach((a:any)=>block("Allergy: "+a.allergen,["Severity: "+(a.severity||"Unknown"),"Reaction: "+(a.reaction||"Not recorded"),"Notes: "+(a.notes||"—")]));
  conditions.forEach((c:any)=>block(c.condition_name,["Status: "+c.status,"Onset: "+(c.onset_date||"Not recorded"),"Notes: "+(c.notes||"—")]));

  section("Vital signs and measurements");
  if(!vitals.length)doc.text("No measurements recorded.");
  vitals.forEach((v:any)=>block(new Date(v.measured_at).toLocaleString(),[
    "Blood pressure: "+(v.systolic_bp??"—")+"/"+(v.diastolic_bp??"—")+" mmHg",
    "Pulse: "+(v.pulse_bpm??"—")+" bpm · Temperature: "+(v.temperature_c??"—")+" °C",
    "Height: "+(v.height_cm??"—")+" cm · Weight: "+(v.weight_kg??"—")+" kg · BMI: "+(v.bmi??"—"),
    "Oxygen saturation: "+(v.oxygen_saturation??"—")+"% · Respiratory rate: "+(v.respiratory_rate??"—"),
    "Notes: "+(v.notes||"—")
  ]));

  section("Consultation history");
  if(!encounters.length)doc.text("No consultations recorded.");
  encounters.forEach((e:any)=>block(new Date(e.encounter_date).toLocaleString()+" · "+e.status,[
    "Presenting complaint: "+(e.chief_complaint||"—"),
    "History: "+(e.history_of_present_illness||"—"),
    "Review of systems: "+(typeof e.review_of_systems==="object"?JSON.stringify(e.review_of_systems):"—"),
    "Examination: "+(e.examination_notes||"—"),
    "Assessment / diagnosis: "+(e.assessment||e.diagnosis||"—"),
    "Treatment plan: "+(e.treatment_plan||"—"),
    "Follow-up: "+(e.follow_up_date||"—"),
    "Signed: "+(e.signed_at?new Date(e.signed_at).toLocaleString():"Not signed")
  ]));

  section("Prescriptions");
  if(!prescriptions.length)doc.text("No prescriptions recorded.");
  prescriptions.forEach((p:any)=>block(p.medication_name,[
    [p.dosage,p.route,p.frequency,p.duration].filter(Boolean).join(" · "),
    "Quantity: "+(p.quantity||"—")+" · Refills: "+p.refills+" · Status: "+p.status,
    "Instructions: "+(p.instructions||"—")
  ]));

  section("Laboratory results");
  if(!labs.length)doc.text("No laboratory results recorded.");
  labs.forEach((l:any)=>block(l.test_name,[
    "Date: "+l.result_date+" · Category: "+(l.category||"—")+" · Laboratory: "+(l.laboratory_name||"—"),
    "File: "+l.original_file_name+" · Status: "+l.status,
    "Notes: "+(l.notes||"—")
  ]));

  section("Patient documents");
  if(!documents.length)doc.text("No documents attached.");
  documents.forEach((d:any)=>doc.text(d.document_type+" — "+d.original_file_name+" · "+new Date(d.created_at).toLocaleDateString()+" · "+(d.description||"")));

  section("Family medical history");
  if(!familyHistory.length)doc.text("No family history recorded.");
  familyHistory.forEach((h:any)=>block(h.condition_name,[
    "Relationship: "+h.relationship+" · Family member: "+(h.family_member_name||"Not recorded"),
    "Age at diagnosis: "+(h.age_at_diagnosis??"Not recorded"),
    "Notes: "+(h.notes||"—")
  ]));

  doc.moveDown(1).fillColor(muted).font("Helvetica").fontSize(8)
    .text("This document contains confidential health information. It is intended only for authorized care and administration. Store and share it securely.",{align:"center"});
  doc.end();
  return { bytes: await completed, patient };
}
