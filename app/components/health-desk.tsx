"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, CalendarDays, Check, FileCheck,
  ChevronRight, ClipboardList, Clock3, FileText, FlaskConical, FolderHeart,
  HeartPulse, LayoutDashboard, LogOut, Mail, Menu, Plus, Printer, Search, Settings2, Pencil, Bell,
  ShieldCheck, Upload, UserCog, UserPlus, Users, X
} from "lucide-react";

type Staff = { id:string; full_name:string; email:string; role:string; is_active:boolean; is_primary_doctor?:boolean; invitation_accepted_at?:string|null };
type Patient = {
  id:string; card_number:string; category:"individual"|"family"; family_group_id:string|null;
  family_suffix:string|null; family_relationship:string|null; full_name:string; date_of_birth:string|null;
  gender:string|null; phone:string|null; email:string|null; address:string|null; occupation:string|null; marital_status:string|null; blood_group:string|null;
  genotype:string|null; insurance_provider:string|null; insurance_number:string|null;
  emergency_contact_name:string|null; emergency_contact_relationship:string|null; emergency_contact_phone:string|null;
  status:string; created_at:string; updated_at:string;
};
type Appointment = { id:string; patient_id:string; scheduled_at:string; duration_minutes:number; reason:string|null; status:string; notes:string|null; patients?:{id:string;card_number:string;full_name:string;phone:string|null} };
type Encounter = { id:string; patient_id:string; encounter_date:string; chief_complaint:string|null; history_of_present_illness:string|null; review_of_systems:Record<string,unknown>; examination_notes:string|null; assessment:string|null; diagnosis:string|null; treatment_plan:string|null; follow_up_date:string|null; status:string; signed_at:string|null; encounter_diagnoses?:Array<{id:string;diagnosis_name:string;code:string|null;is_primary:boolean}> };
type Vital = { id:string; patient_id:string; measured_at:string; height_cm:number|null; weight_kg:number|null; bmi:number|null; temperature_c:number|null; systolic_bp:number|null; diastolic_bp:number|null; pulse_bpm:number|null; respiratory_rate:number|null; oxygen_saturation:number|null; blood_glucose:number|null; notes:string|null };
// API records are intentionally dynamic because each clinical endpoint returns a different row shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RecordItem = Record<string, any>;
type ModalKind = "patient"|"edit-patient"|"appointment"|"edit-appointment"|"encounter"|"vitals"|"prescription"|"allergy"|"condition"|"family-history"|"diagnosis"|"staff"|"questionnaire"|"template"|"laboratory"|"document"|"email"|"questionnaire-response"|"medication"|"referral-letter"|"approval-referral"|null;
type TabName = "Summary"|"Consultations"|"Diagnoses"|"Medication"|"Laboratory"|"Documents"|"Family"|"Questionnaires";

const roleSections:Record<string,string[]> = {
  doctor:["Overview","Patients","Appointments","Laboratory","Medical Records","Prescriptions","Staff & Access","Approval & Review","Audit History","Settings"],
  nurse:["Patients","Medical Records","Settings"],
  records_staff:["Patients","Medical Records","Settings"],
  laboratory_staff:["Patients","Laboratory","Settings"],
  receptionist:["Patients","Appointments","Settings"],
  pharmacy_staff:["Prescriptions","Settings"],
};
const patientTabsByRole:Record<string,TabName[]> = {
  doctor:["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family","Questionnaires"],
  nurse:["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family","Questionnaires"],
  records_staff:["Summary","Medication","Laboratory","Documents"],
  laboratory_staff:["Laboratory","Documents"],
  receptionist:["Summary"],
  pharmacy_staff:["Summary","Medication"],
};

const nav = [
  { key:"Overview", label:"Overview", icon:LayoutDashboard, group:"WORKSPACE" },
  { key:"Patients", label:"Patients", icon:Users, group:"WORKSPACE" },
  { key:"Appointments", label:"Appointments", icon:CalendarDays, group:"WORKSPACE" },
  { key:"Laboratory", label:"Laboratory", icon:FlaskConical, group:"CLINICAL" },
  { key:"Medical Records", label:"Medical Records", icon:FolderHeart, group:"CLINICAL" },
  { key:"Prescriptions", label:"Prescriptions", icon:ClipboardList, group:"CLINICAL" },
  { key:"Staff & Access", label:"Staff & Access", icon:UserCog, group:"MANAGEMENT" },
  { key:"Approval & Review", label:"Approval & Review", icon:FileCheck, group:"MANAGEMENT" },
  { key:"Audit History", label:"Audit History", icon:ShieldCheck, group:"MANAGEMENT" },
  { key:"Settings", label:"Settings", icon:Settings2, group:"MANAGEMENT" },
];

async function api(path:string, method="GET", body?:unknown) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type":"application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache:"no-store",
  });
  const result = await response.json().catch(()=>({}));
  if (!response.ok || !result.ok) throw new Error(result.error || "The request could not be completed.");
  return result;
}

function hospitalDateParts(value=new Date()) {
  const parts=new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(value);
  return Object.fromEntries(parts.map(part=>[part.type,part.value])) as Record<string,string>;
}
function localDateString(value=new Date()) { const p=hospitalDateParts(value); return p.year+"-"+p.month+"-"+p.day; }
function localDateTime(value?:Date) {
  const date=value??new Date(Date.now()+60*60*1000);const p=hospitalDateParts(date);
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
function initials(name:string) { return name.split(" ").filter(Boolean).slice(0,2).map(x=>x[0]).join("").toUpperCase() || "PT"; }
function ageOf(dob:string|null) { if(!dob)return "—"; const d=new Date(dob+"T00:00:00Z"); if(Number.isNaN(d.getTime()))return "—"; const today=hospitalDateParts(); let age=Number(today.year)-d.getUTCFullYear(); const month=Number(today.month)-d.getUTCMonth()-1; if(month<0||(month===0&&Number(today.day)<d.getUTCDate()))age--; return String(age); }
function dateLabel(value?:string|null) { return value ? new Date(value).toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Lagos"}) : "—"; }
function dateTimeLabel(value?:string|null) { return value ? new Date(value).toLocaleString("en-NG",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"}) : "—"; }
function Status({value}:{value:string}) {
  const label=value.replaceAll("_"," ");
  const tone=["active","confirmed","checked_in","completed","reviewed","signed"].includes(value)?"pill-green":["pending","scheduled","draft","uploaded"].includes(value)?"pill-amber":"pill-blue";
  return <span className={"pill "+tone}>{label}</span>;
}
function Field({label,value,onChange,type="text",placeholder="",required=false,options}:{label:string;value:string;onChange:(v:string)=>void;type?:string;placeholder?:string;required?:boolean;options?:string[]}) {
  return <label className="form-field"><span>{label}{required?" *":""}</span>{options?<select className="form-control" value={value} required={required} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o} value={o}>{o}</option>)}</select>:<input className="form-control" type={type} value={value} required={required} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function Area({label,value,onChange,placeholder=""}:{label:string;value:string;onChange:(v:string)=>void;placeholder?:string}) {
  return <label className="form-field full"><span>{label}</span><textarea className="form-control record-textarea" value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/></label>;
}

function MeasurementTrend({records,title,valueKey,unit}:{records:Vital[];title:string;valueKey:"height_cm"|"bmi";unit:string}) {
  const points=records.filter(record=>record[valueKey]!==null).slice(0,12).reverse();
  if(points.length<2)return null;
  const values=points.map(record=>Number(record[valueKey]));
  const min=Math.min(...values),max=Math.max(...values);
  const coordinates=values.map((value,index)=>({x:12+index*(276/(points.length-1)),y:88-(max===min?0.5:(value-min)/(max-min))*68}));
  return <div className="growth-chart">
    <div className="growth-chart-head"><strong>{title}</strong><span>{min.toFixed(1)}-{max.toFixed(1)} {unit}</span></div>
    <svg viewBox="0 0 300 100" role="img" aria-label={title}>
      <line x1="10" y1="88" x2="290" y2="88" stroke="#dbe6f0" strokeWidth="1"/>
      <line x1="10" y1="18" x2="10" y2="88" stroke="#dbe6f0" strokeWidth="1"/>
      <polyline points={coordinates.map(point=>point.x+","+point.y).join(" ")} fill="none" stroke="#2d78bd" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      {coordinates.map((point,index)=><circle key={points[index].id} cx={point.x} cy={point.y} r="3.5" fill="#2d78bd"/>)}
    </svg>
    <div className="growth-chart-dates"><span>{dateLabel(points[0].measured_at)}</span><span>{dateLabel(points[points.length-1].measured_at)}</span></div>
  </div>;
}
function RichTextArea({label,value,onChange}:{label:string;value:string;onChange:(value:string)=>void}) {
  const textarea=useRef<HTMLTextAreaElement>(null);
  function wrapSelection(prefix:string,suffix:string){
    const element=textarea.current;if(!element)return;
    const start=element.selectionStart,end=element.selectionEnd;
    const selected=value.slice(start,end)||"text";
    const next=value.slice(0,start)+prefix+selected+suffix+value.slice(end);
    onChange(next);
    window.requestAnimationFrame(()=>{element.focus();element.setSelectionRange(start+prefix.length,start+prefix.length+selected.length);});
  }
  function prefixLines(prefix:string){
    const element=textarea.current;if(!element)return;
    const start=element.selectionStart,end=element.selectionEnd;
    const selected=value.slice(start,end)||"Write a note";
    const formatted=selected.split("\n").map(line=>prefix+line).join("\n");
    onChange(value.slice(0,start)+formatted+value.slice(end));
    window.requestAnimationFrame(()=>{element.focus();element.setSelectionRange(start,start+formatted.length);});
  }
  return <label className="form-field full rich-text-field">
    <span>{label}</span>
    <div className="rich-text-toolbar" aria-label="Note formatting">
      <button type="button" onClick={()=>wrapSelection("**","**")} aria-label="Bold selected text"><strong>B</strong></button>
      <button type="button" onClick={()=>wrapSelection("*","*")} aria-label="Italic selected text"><em>I</em></button>
      <button type="button" onClick={()=>prefixLines("- ")} aria-label="Create bullet list">• List</button>
      <button type="button" onClick={()=>prefixLines("## ")} aria-label="Add section heading">Heading</button>
    </div>
    <textarea ref={textarea} className="form-control record-textarea rich-text-input" value={value} onChange={event=>onChange(event.target.value)} placeholder="Write the clinical note. Use the toolbar to format selected text."/>
    <small className="rich-text-hint">Formatting is saved with the consultation and displayed in the patient record.</small>
  </label>;
}
function InlineNote({text}:{text:string}) {
  const parts=text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return <>{parts.map((part,index)=>{
    if(part.startsWith("**")&&part.endsWith("**"))return <strong key={index}>{part.slice(2,-2)}</strong>;
    if(part.startsWith("*")&&part.endsWith("*"))return <em key={index}>{part.slice(1,-1)}</em>;
    return <span key={index}>{part}</span>;
  })}</>;
}
function RichNote({value}:{value:string|null}) {
  if(!value)return <span>—</span>;
  return <div className="rich-note">{value.split(/\r?\n/).map((line,index)=>{
    if(!line.trim())return <div key={index} className="rich-note-spacer"/>;
    if(line.startsWith("## "))return <h4 key={index}><InlineNote text={line.slice(3)}/></h4>;
    if(/^[-*]\s+/.test(line))return <div key={index} className="rich-note-bullet"><span>•</span><InlineNote text={line.replace(/^[-*]\s+/,"")}/></div>;
    return <p key={index}><InlineNote text={line}/></p>;
  })}</div>;
}
export default function HealthDesk() {
  const router=useRouter();
  const [active,setActive]=useState("Overview");
  const [workspaceReady,setWorkspaceReady]=useState(false);
  const [staff,setStaff]=useState<Staff|null>(null);
  const [profilePhotoUrl,setProfilePhotoUrl]=useState<string|null>(null);
  const [profilePhotoBusy,setProfilePhotoBusy]=useState(false);
  const [hospitalLogoUrl,setHospitalLogoUrl]=useState<string|null>(null);
  const [hospitalLogoBusy,setHospitalLogoBusy]=useState(false);
  const patientTabsReady=useRef(false);
  const loadPatientRecordsRef=useRef<(patient:Patient)=>Promise<void>>(async()=>{});
  const [patients,setPatients]=useState<Patient[]>([]);
  const [appointments,setAppointments]=useState<Appointment[]>([]);
  const [prescriptions,setPrescriptions]=useState<RecordItem[]>([]);
  const [medicationCatalog,setMedicationCatalog]=useState<RecordItem[]>([]);
  const [patientPrescriptions,setPatientPrescriptions]=useState<RecordItem[]>([]);
  const [staffList,setStaffList]=useState<Staff[]>([]);
  const [reviewQueue,setReviewQueue]=useState<{laboratory:RecordItem[];documents:RecordItem[];encounters:RecordItem[]}>({laboratory:[],documents:[],encounters:[]});
  const [cardRequests,setCardRequests]=useState<RecordItem[]>([]);
  const [approvalRequests,setApprovalRequests]=useState<RecordItem[]>([]);
  const [questionnaireUploadBusy,setQuestionnaireUploadBusy]=useState(false);
  const [remindersEnabled,setRemindersEnabled]=useState(false);
  const [clockNow,setClockNow]=useState(0);
  const [counts,setCounts]=useState({patients:0,upcoming_appointments:0,laboratory_results:0,consultations:0});
  const [query,setQuery]=useState("");
  const [prescriptionPatientQuery,setPrescriptionPatientQuery]=useState("");
  const [selectedPrescriptionPatient,setSelectedPrescriptionPatient]=useState<Patient|null>(null);
  const [selectedPatient,setSelectedPatient]=useState<Patient|null>(null);
  const [openPatients,setOpenPatients]=useState<Patient[]>([]);
  const [tab,setTab]=useState<TabName>("Summary");
  const [encounters,setEncounters]=useState<Encounter[]>([]);
  const [vitals,setVitals]=useState<Vital[]>([]);
  const [allergies,setAllergies]=useState<RecordItem[]>([]);
  const [conditions,setConditions]=useState<RecordItem[]>([]);
  const [labs,setLabs]=useState<RecordItem[]>([]);
  const [documents,setDocuments]=useState<RecordItem[]>([]);
  const [familyHistory,setFamilyHistory]=useState<RecordItem[]>([]);
  const [questionnaires,setQuestionnaires]=useState<RecordItem[]>([]);
  const [diagnosisSuggestions,setDiagnosisSuggestions]=useState<RecordItem[]>([]);
  const [noteTemplates,setNoteTemplates]=useState<RecordItem[]>([]);
  const [questionnaireResponses,setQuestionnaireResponses]=useState<RecordItem[]>([]);
  const [audit,setAudit]=useState<RecordItem[]>([]);
  const [modal,setModal]=useState<ModalKind>(null);
  const [form,setForm]=useState<Record<string,string>>({});
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [toast,setToast]=useState("");
  const [mobileOpen,setMobileOpen]=useState(false);
  const [appointmentDate,setAppointmentDate]=useState(localDateString());
  const [calendarMode,setCalendarMode]=useState<"day"|"week">("day");

  const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(""),3500);};
  const setValue=(key:string,value:string)=>{setForm(current=>({...current,[key]:value}));if(key==="diagnosis_name"){if(value.trim().length>1)api("/api/diagnoses?q="+encodeURIComponent(value)).then(r=>setDiagnosisSuggestions(r.diagnoses??[])).catch(()=>setDiagnosisSuggestions([]));else setDiagnosisSuggestions([]);}};
  const refreshPatients=useCallback(async()=>{const r=await api("/api/patients?limit=200");setPatients(r.patients??[]);},[]);
  async function refreshAppointments(date=appointmentDate,mode=calendarMode){const start=new Date(date+"T00:00:00");const end=new Date(start);end.setDate(end.getDate()+(mode==="week"?7:1));const r=await api("/api/appointments?from="+encodeURIComponent(start.toISOString())+"&to="+encodeURIComponent(end.toISOString()));setAppointments(r.appointments??[]);}
  function changeAppointmentDate(date:string){setAppointmentDate(date);refreshAppointments(date,calendarMode).catch(()=>notify("Unable to load appointments for this date."));}
  function changeCalendarMode(mode:"day"|"week"){setCalendarMode(mode);refreshAppointments(appointmentDate,mode).catch(()=>notify("Unable to load the selected calendar view."));}
  const refreshOverview=useCallback(async()=>{const r=await api("/api/overview");setCounts(r.counts);},[]);
  const refreshPrescriptions=useCallback(async()=>{const r=await api("/api/prescriptions");setPrescriptions(r.prescriptions??[]);},[]);
  const refreshMedicationCatalog=useCallback(async()=>{const r=await api("/api/medications");setMedicationCatalog(r.medications??[]);},[]);
  const refreshStaff=useCallback(async()=>{if(staff?.role!=="doctor"||!staff?.is_primary_doctor)return;const r=await api("/api/staff");setStaffList(r.staff??[]);},[staff?.role,staff?.is_primary_doctor]);
  const refreshReviews=useCallback(async()=>{if(staff?.role!=="doctor"||!staff?.is_primary_doctor)return;const r=await api("/api/reviews");setReviewQueue({laboratory:r.laboratory??[],documents:r.documents??[],encounters:r.encounters??[]});},[staff?.role,staff?.is_primary_doctor]);

  const refreshDoctorApprovals=useCallback(async()=>{if(!staff?.is_primary_doctor)return;const r=await api("/api/doctor-approvals");setApprovalRequests(r.requests??[]);},[staff?.is_primary_doctor]);

  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      try {
        const me=await api("/api/me");
        const role=String(me.staff?.role||"");
        const allowed=role==="doctor"&&!me.staff?.is_primary_doctor?(roleSections.doctor??[]).filter((item:string)=>!["Staff & Access","Approval & Review","Audit History"].includes(item)):(roleSections[role]??[]);
        const [p,summary,a,rx,meds]=await Promise.all([
          role==="pharmacy_staff"?Promise.resolve({patients:[]}):api("/api/patients?limit=200"),
          role==="doctor"?api("/api/overview"):Promise.resolve({counts:{patients:0,upcoming_appointments:0,laboratory_results:0,consultations:0}}),
          ["doctor","receptionist"].includes(role)?api("/api/appointments"):Promise.resolve({appointments:[]}),
          ["doctor","pharmacy_staff"].includes(role)?api("/api/prescriptions"):Promise.resolve({prescriptions:[]}),
          ["doctor","pharmacy_staff"].includes(role)?api("/api/medications"):Promise.resolve({medications:[]})
        ]);
        if(cancelled)return;
        setStaff(me.staff);setPatients(p.patients??[]);setCounts(summary.counts);setAppointments(a.appointments??[]);setPrescriptions(rx.prescriptions??[]);setMedicationCatalog(meds.medications??[]);
        try {
          const saved=JSON.parse(localStorage.getItem("omololu-open-patient-tabs")||"{}") as {ids?:string[];selectedId?:string};
          const savedSection=localStorage.getItem("omololu-active-section");
          const restored=(saved.ids||[]).map(id=>(p.patients??[]).find((patient:Patient)=>patient.id===id)).filter(Boolean).slice(-5) as Patient[];
          setOpenPatients(restored);
          if(savedSection==="Patients"&&saved.selectedId&&role!=="receptionist"){
            const chosen=restored.find(patient=>patient.id===saved.selectedId)||null;
            if(chosen){setSelectedPatient(chosen);setActive("Patients");void loadPatientRecordsRef.current(chosen);}
            else setActive(allowed[0]||"Patients");
          } else if(savedSection&&allowed.includes(savedSection)){setSelectedPatient(null);setActive(savedSection);}
          else setActive(allowed[0]||"Patients");
        } catch {setActive(allowed[0]||"Patients");}
        patientTabsReady.current=true;
        setWorkspaceReady(true);
      } catch(error) {
        if(!cancelled){notify(error instanceof Error?error.message:"Unable to load your workspace.");setWorkspaceReady(true);if(error instanceof Error&&error.message.toLowerCase().includes("authentication"))router.replace("/login");}
      }
    })();
    return()=>{cancelled=true;};
  },[router]);

  useEffect(()=>{if(patientTabsReady.current){localStorage.setItem("omololu-open-patient-tabs",JSON.stringify({ids:openPatients.map(p=>p.id),selectedId:selectedPatient?.id??null}));}},[openPatients,selectedPatient]);
  useEffect(()=>{if(patientTabsReady.current){localStorage.setItem("omololu-active-section",active);}},[active]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{if(active==="Audit History"&&staff?.is_primary_doctor)api("/api/audit").then(r=>setAudit(r.events??[])).catch(e=>notify(e.message));if(active==="Staff & Access"&&staff?.is_primary_doctor)api("/api/staff").then(r=>setStaffList(r.staff??[])).catch(e=>notify(e.message));if(active==="Approval & Review"&&staff?.is_primary_doctor){api("/api/reviews").then(r=>setReviewQueue({laboratory:r.laboratory??[],documents:r.documents??[],encounters:r.encounters??[]})).catch(e=>notify(e.message));api("/api/patient-card-requests").then(r=>setCardRequests(r.requests??[])).catch(e=>notify(e.message));refreshDoctorApprovals().catch(e=>notify(e.message));}},[active,staff?.is_primary_doctor,staff?.role,refreshDoctorApprovals]);
  useEffect(()=>{if(staff?.id){api("/api/profile/photo").then(r=>setProfilePhotoUrl(r.url??null)).catch(()=>setProfilePhotoUrl(null));}if(staff?.is_primary_doctor){api("/api/hospital/logo").then(r=>setHospitalLogoUrl(r.url??null)).catch(()=>setHospitalLogoUrl(null));}},[staff?.id,staff?.role,staff?.is_primary_doctor]);
  async function uploadHospitalLogo(selected:File|null){
    if(!selected)return;const payload=new FormData();payload.set("logo",selected);setHospitalLogoBusy(true);
    try{const response=await fetch("/api/hospital/logo",{method:"POST",body:payload,cache:"no-store"});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||"Hospital logo upload failed.");setHospitalLogoUrl(result.url??null);notify("Hospital logo saved. The website favicon will update shortly.");}
    catch(error){notify(error instanceof Error?error.message:"Hospital logo upload failed.");}finally{setHospitalLogoBusy(false);}
  }

  async function uploadQuestionnaireFile(selected:File|null){
    if(!selected)return;
    const isJson=selected.name.toLowerCase().endsWith(".json");
    if(selected.size>15*1024*1024||(!isJson&&!/\.(pdf|docx)$/i.test(selected.name))){notify("Choose a JSON, PDF or DOCX questionnaire file up to 15 MB.");return;}
    setQuestionnaireUploadBusy(true);
    try{
      let result:RecordItem;
      if(isJson){
        if(selected.size>1024*1024)throw new Error("Questionnaire JSON files must be no larger than 1 MB.");
        const parsed=JSON.parse(await selected.text()) as Record<string,unknown>;
        const raw=Array.isArray(parsed.schema)?parsed.schema:Array.isArray(parsed.questions)?parsed.questions:null;
        if(!raw||!raw.length||raw.length>100)throw new Error("The JSON must contain between 1 and 100 questions in a schema or questions array.");
        const schema=raw.map((item,index)=>{
          if(typeof item==="string")return {id:"q"+(index+1),label:item.trim(),type:"text",required:false};
          if(!item||typeof item!=="object"||typeof (item as Record<string,unknown>).label!=="string")throw new Error("Every question needs a label.");
          const question=item as Record<string,unknown>;
          return {id:typeof question.id==="string"?question.id:"q"+(index+1),label:String(question.label).trim(),type:typeof question.type==="string"?question.type:"text",required:Boolean(question.required),options:Array.isArray(question.options)?question.options:undefined};
        });
        if(schema.some(question=>!question.label))throw new Error("Question labels cannot be empty.");
        const title=typeof parsed.title==="string"?parsed.title.trim():selected.name.replace(/\.json$/i,"");
        result=await api("/api/questionnaires","POST",{title,description:typeof parsed.description==="string"?parsed.description:"",schema});
      }else{
        const payload=new FormData();payload.set("file",selected);payload.set("title",selected.name.replace(/\.(pdf|docx)$/i,""));
        const response=await fetch("/api/questionnaires/upload",{method:"POST",body:payload,cache:"no-store"});
        const body=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(body.error||"Questionnaire file upload failed.");
        result=body;
      }
      const forms=await api("/api/questionnaires");setQuestionnaires(forms.questionnaires??[]);
      notify(result.submitted_for_approval?"Questionnaire submitted to the primary doctor for approval.":"Questionnaire uploaded successfully.");
    }catch(error){notify(error instanceof Error?error.message:"Unable to upload questionnaire.");}
    finally{setQuestionnaireUploadBusy(false);}
  }

  async function openQuestionnaireFile(id:string){
    try{const result=await api("/api/questionnaires/"+id+"/file");window.open(result.url,"_blank","noopener,noreferrer");}
    catch(error){notify(error instanceof Error?error.message:"Unable to open questionnaire file.");}
  }

  async function uploadDoctorPhoto(selected:File|null){
    if(!selected)return;
    const payload=new FormData();payload.set("photo",selected);setProfilePhotoBusy(true);
    try{const response=await fetch("/api/profile/photo",{method:"POST",body:payload,cache:"no-store"});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||"Profile photo upload failed.");setProfilePhotoUrl(result.url??null);notify("Profile photo updated.");}
    catch(error){notify(error instanceof Error?error.message:"Profile photo upload failed.");}
    finally{setProfilePhotoBusy(false);}
  }

  const loadPatientRecords=useCallback(async(patient:Patient)=>{
    const id=encodeURIComponent(patient.id);
    const paths=["/api/encounters?patient_id="+id,"/api/vitals?patient_id="+id,"/api/allergies?patient_id="+id,"/api/conditions?patient_id="+id,"/api/prescriptions?patient_id="+id,"/api/laboratory?patient_id="+id,"/api/documents?patient_id="+id,"/api/family-history?patient_id="+id,"/api/questionnaire-responses?patient_id="+id];
    const results=await Promise.allSettled(paths.map(p=>api(p)));
    const value=(i:number,key:string)=>results[i].status==="fulfilled"?(results[i] as PromiseFulfilledResult<RecordItem> ).value[key]??[]:[];
    setEncounters(value(0,"encounters"));setVitals(value(1,"vitals"));setAllergies(value(2,"allergies"));setConditions(value(3,"conditions"));
    setPatientPrescriptions(value(4,"prescriptions"));setLabs(value(5,"results"));setDocuments(value(6,"documents"));setFamilyHistory(value(7,"history"));setQuestionnaireResponses(value(8,"responses"));
  },[]);
  useEffect(()=>{loadPatientRecordsRef.current=loadPatientRecords;},[loadPatientRecords]);

  function selectTab(next:TabName){
    setTab(next);
    if(next==="Consultations"&&staff&&["doctor","nurse"].includes(staff.role)){
      api("/api/note-templates").then(r=>setNoteTemplates(r.templates??[])).catch(()=>notify("Unable to load consultation templates."));
    }
    if(next==="Questionnaires"&&staff&&["doctor","nurse"].includes(staff.role)){
      api("/api/questionnaires").then(r=>setQuestionnaires(r.questionnaires??[])).catch(()=>notify("Unable to load questionnaires."));
    }
  }

  useEffect(()=>{const initial=window.setTimeout(()=>{setClockNow(Date.now());try{setRemindersEnabled(localStorage.getItem("omololu-appointment-reminders")==="enabled");}catch{}},0);const timer=window.setInterval(()=>setClockNow(Date.now()),1000);return()=>{window.clearTimeout(initial);window.clearInterval(timer);};},[]);
  const nextAppointment=useMemo(()=>appointments.filter(item=>new Date(item.scheduled_at).getTime()>clockNow&&!["cancelled","completed","no_show"].includes(item.status)).sort((a,b)=>new Date(a.scheduled_at).getTime()-new Date(b.scheduled_at).getTime())[0]??null,[appointments,clockNow]);
  const countdownLabel=(value:string)=>{const ms=Math.max(0,new Date(value).getTime()-clockNow);const days=Math.floor(ms/86400000),hours=Math.floor((ms%86400000)/3600000),minutes=Math.floor((ms%3600000)/60000),seconds=Math.floor((ms%60000)/1000);return days?days+"d "+hours+"h "+minutes+"m":hours?hours+"h "+minutes+"m "+seconds+"s":minutes?minutes+"m "+seconds+"s":seconds+"s";};
  useEffect(()=>{if(!remindersEnabled||typeof window==="undefined"||!("Notification" in window)||Notification.permission!=="granted")return;for(const appointment of appointments){if(["cancelled","completed","no_show"].includes(appointment.status))continue;const remaining=new Date(appointment.scheduled_at).getTime()-clockNow;for(const [label,threshold] of [["24-hour",24*60*60*1000],["1-hour",60*60*1000],["15-minute",15*60*1000]] as const){const key="omololu-reminder-"+appointment.id+"-"+label;if(remaining<=threshold&&remaining>threshold-60000&&!localStorage.getItem(key)){const patient=appointment.patients?.full_name||"your patient";new Notification("Upcoming Omololu Hospital appointment",{body:patient+" · "+label+" reminder · "+dateTimeLabel(appointment.scheduled_at)});localStorage.setItem(key,"sent");}}}},[appointments,clockNow,remindersEnabled]);
  async function enableAppointmentReminders(){if(remindersEnabled){setRemindersEnabled(false);localStorage.removeItem("omololu-appointment-reminders");notify("Appointment notifications disabled.");return;}if(!("Notification" in window)){notify("This browser does not support desktop notifications.");return;}const permission=await Notification.requestPermission();if(permission==="granted"){setRemindersEnabled(true);localStorage.setItem("omololu-appointment-reminders","enabled");notify("Appointment reminders enabled while Health Desk is open.");}else notify("Notification permission was not granted.");}
  const filteredPatients=useMemo(()=>patients.filter(p=>[p.full_name,p.card_number,p.phone??""].some(v=>v.toLowerCase().includes(query.toLowerCase()))),[patients,query]);
  const growthRecords=useMemo(()=>vitals.filter(v=>v.weight_kg!==null).slice(0,12).reverse(),[vitals]);
  const growthMin=growthRecords.length?Math.min(...growthRecords.map(v=>Number(v.weight_kg))):0;
  const growthMax=growthRecords.length?Math.max(...growthRecords.map(v=>Number(v.weight_kg))):0;
  const growthPoints=growthRecords.map((v,i)=>{const x=growthRecords.length===1?150:12+i*(276/(growthRecords.length-1));const y=88-(growthMax===growthMin?0.5:(Number(v.weight_kg)-growthMin)/(growthMax-growthMin))*68;return x+","+y;}).join(" ");
  const daySlots=Array.from({length:13},(_,i)=>8+i);
  const timeline=useMemo(()=>[
    ...encounters.map(x=>({id:x.id,date:x.encounter_date,type:"Consultation",label:x.chief_complaint||x.diagnosis||"Clinical consultation"})),
    ...vitals.map(x=>({id:x.id,date:x.measured_at,type:"Vitals",label:"Patient measurements recorded"})),
    ...labs.map(x=>({id:x.id,date:x.created_at,type:"Laboratory",label:x.test_name})),
    ...documents.map(x=>({id:x.id,date:x.created_at,type:"Document",label:x.original_file_name})),
    ...patientPrescriptions.map(x=>({id:x.id,date:x.created_at,type:"Prescription",label:x.medication_name})),
  ].sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime()).slice(0,12),[encounters,vitals,labs,documents,patientPrescriptions]);
  const selectedFamilyMembers=useMemo(()=>{
    if(!selectedPatient||selectedPatient.category!=="family")return [];
    const prefix=selectedPatient.card_number.replace(/[a-z]$/i,"");
    return patients.filter(p=>p.category==="family"&&p.card_number.replace(/[a-z]$/i,"")===prefix);
  },[patients,selectedPatient]);

  function canUseModal(kind:ModalKind):boolean {
    const role=staff?.role;
    if(role==="doctor") return true;
    const permissions:Record<string,ModalKind[]> = {
      nurse:["encounter","vitals","allergy","condition","family-history","diagnosis","questionnaire-response","document"],
      records_staff:["patient","edit-patient","appointment","document","email"],
      laboratory_staff:["laboratory","document"],
      receptionist:["patient","edit-patient","appointment"],
    };
    return Boolean(role && permissions[role]?.includes(kind));
  }
  function openModal(kind:ModalKind){
    if(!canUseModal(kind)){notify("You do not have permission to perform this action.");return;}
    setDiagnosisSuggestions([]);
    if(kind==="prescription"){setSelectedPrescriptionPatient(selectedPatient);setPrescriptionPatientQuery("");refreshMedicationCatalog().catch(()=>{});api("/api/note-templates").then(r=>setNoteTemplates(r.templates??[])).catch(()=>{});}
    if(kind==="referral-letter")api("/api/note-templates").then(r=>setNoteTemplates(r.templates??[])).catch(()=>{});
    const base:Record<string,string>={patient_id:selectedPatient?.id??"",recipient_email:selectedPatient?.email??"",questionnaire_id:questionnaires[0]?.id??"",category:"individual",gender:"Female",date_of_birth:"",family_suffix:"a",family_relationship:"father",scheduled_at:localDateTime(),duration_minutes:"30",severity:"unknown",status:"active",refills:"0",role:"records_staff",result_date:localDateString(),document_type:"General",relationship:"Father",urgency:"routine"};
    if(kind==="medication")Object.assign(base,{name:"",generic_name:"",brand_name:"",strength:"",dosage_form:"",route:"",notes:""});
    if(kind==="email")Object.assign(base,{document_type:"medical_record",email_subject:selectedPatient?"Confidential medical record — "+selectedPatient.full_name:"Confidential medical record",email_message:"Please find the requested confidential medical document attached. If you are not the intended recipient, please notify the hospital and delete this email."});
    if(kind==="edit-patient"&&selectedPatient){Object.assign(base,{full_name:selectedPatient.full_name,date_of_birth:selectedPatient.date_of_birth||"",gender:selectedPatient.gender||"",phone:selectedPatient.phone||"",email:selectedPatient.email||"",address:selectedPatient.address||"",occupation:selectedPatient.occupation||"",marital_status:selectedPatient.marital_status||"",blood_group:selectedPatient.blood_group||"",genotype:selectedPatient.genotype||"",insurance_provider:selectedPatient.insurance_provider||"",insurance_number:selectedPatient.insurance_number||"",emergency_contact_name:selectedPatient.emergency_contact_name||"",emergency_contact_relationship:selectedPatient.emergency_contact_relationship||"",emergency_contact_phone:selectedPatient.emergency_contact_phone||"",status:selectedPatient.status});}
    setForm(base);setFile(null);setModal(kind);
  }
  function openPrescriptionEmail(prescription:RecordItem){
    const patient=selectedPatient?.id===prescription.patient_id?selectedPatient:patients.find(item=>item.id===prescription.patient_id);
    if(!patient){notify("The patient linked to this prescription could not be found.");return;}
    setDiagnosisSuggestions([]);
    setForm({patient_id:patient.id,recipient_email:patient.email||"",document_type:"prescription",prescription_id:String(prescription.id),email_subject:"Confidential prescription — "+patient.full_name,email_message:"Please find the requested confidential prescription attached. If you are not the intended recipient, please notify the hospital and delete this email."});
    setModal("email");
  }
  function openAppointmentEdit(a:Appointment){setForm({id:a.id,patient_id:a.patient_id,scheduled_at:localDateTime(new Date(a.scheduled_at)),duration_minutes:String(a.duration_minutes),reason:a.reason||"",notes:a.notes||""});setModal("edit-appointment");}
  function openPatient(patient:Patient){
    if(staff?.role==="receptionist"){notify("Receptionists can manage patient details and appointments, but cannot open clinical records.");return;}
    setOpenPatients(current=>{
      const existing=current.some(item=>item.id===patient.id);
      return existing?current.map(item=>item.id===patient.id?patient:item):[...current,patient].slice(-5);
    });
    setSelectedPatient(patient);setTab(staff?.role==="laboratory_staff"?"Laboratory":"Summary");setActive("Patients");setMobileOpen(false);
    loadPatientRecords(patient).catch(e=>notify(e instanceof Error?e.message:"Unable to load patient records."));
  }
  function selectOpenPatient(patient:Patient){
    if(staff?.role==="receptionist")return;
    setSelectedPatient(patient);setTab(staff?.role==="laboratory_staff"?"Laboratory":"Summary");setActive("Patients");setMobileOpen(false);
    loadPatientRecords(patient).catch(e=>notify(e instanceof Error?e.message:"Unable to load patient records."));
  }
  function closeOpenPatient(patientId:string){
    const remaining=openPatients.filter(item=>item.id!==patientId);
    setOpenPatients(remaining);
    if(selectedPatient?.id===patientId){
      const replacement=remaining[remaining.length-1]??null;
      setSelectedPatient(replacement);setTab(staff?.role==="laboratory_staff"?"Laboratory":"Summary");
      if(replacement)loadPatientRecords(replacement).catch(e=>notify(e instanceof Error?e.message:"Unable to load patient records."));
      else {setEncounters([]);setVitals([]);setAllergies([]);setConditions([]);setPatientPrescriptions([]);setLabs([]);setDocuments([]);setFamilyHistory([]);setQuestionnaireResponses([]);}
    }
  }
  async function refreshPatient(){if(selectedPatient){void refreshPatients().catch(()=>{});const r=await api("/api/patients/"+selectedPatient.id);setSelectedPatient(r.patient);await loadPatientRecords(r.patient);}}

  async function uploadPatientFile(kind:"laboratory"|"document"){
    if(!selectedPatient||!file)throw new Error("Choose a file first.");
    const meta={kind,patient_id:selectedPatient.id,file_name:file.name,content_type:file.type,file_size_bytes:file.size,
      test_name:form.test_name||"Laboratory report",category:form.category||"",laboratory_name:form.laboratory_name||"",result_date:form.result_date||localDateString(),
      document_type:form.document_type||"General",description:form.description||""};
    const upload=await api("/api/uploads","POST",meta);
    let sent:Response;
    try{sent=await fetch(upload.upload_url,{method:"PUT",headers:upload.required_headers,body:file});}
    catch{throw new Error("The private storage upload could not connect. the R2 bucket CORS policy may be missing. Apply the CORS policy in Cloudflare R2 bucket Settings, then retry.");}
    if(!sent.ok)throw new Error("The file transfer to private storage failed. Please retry.");
    const saved=await api("/api/uploads","PUT",{...meta,storage_key:upload.storage_key});
    if(kind==="laboratory")setLabs(v=>[saved.result,...v]);else setDocuments(v=>[saved.document,...v]);
    setFile(null);
  }

  async function submitModal(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);
    try{
      if(modal==="patient"){
        const payload={...form,category:form.category,card_number:form.category==="family"?(form.family_base_card_number||"")+form.family_suffix:form.card_number};
        const result=await api("/api/patients","POST",payload);if(!result.submitted_for_approval){void refreshPatients().catch(()=>{});void refreshOverview().catch(()=>{});}setModal(null);notify(result.submitted_for_approval?"Patient registration submitted for primary doctor approval.":"Patient registered successfully.");
      }else if(modal==="edit-patient"){
        if(!selectedPatient)throw new Error("Select a patient first.");const updates={...form};const nextCard=String(updates.card_number||selectedPatient.card_number).trim();delete updates.card_number;if(staff?.role==="records_staff"&&nextCard!==selectedPatient.card_number){await api("/api/patient-card-requests","POST",{patient_id:selectedPatient.id,card_number:nextCard});}else if(nextCard!==selectedPatient.card_number&&staff?.role==="doctor"){updates.card_number=nextCard;}const result=await api("/api/patients/"+selectedPatient.id,"PATCH",updates);if(!result.submitted_for_approval)void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify(result.submitted_for_approval?"Patient profile changes submitted for primary doctor approval.":"Patient profile updated.");
      }else if(modal==="appointment"){
        if(!form.patient_id)throw new Error("Choose a patient from the suggestions before booking.");const result=await api("/api/appointments","POST",{...form,scheduled_at:new Date(form.scheduled_at).toISOString(),duration_minutes:Number(form.duration_minutes)});if(!result.submitted_for_approval){void refreshAppointments().catch(()=>notify("Saved, but the appointment view could not refresh."));void refreshOverview().catch(()=>{});}setModal(null);notify(result.submitted_for_approval?"Appointment submitted for primary doctor approval.":"Appointment scheduled.");
      }else if(modal==="edit-appointment"){
        const result=await api("/api/appointments/"+form.id,"PATCH",{scheduled_at:new Date(form.scheduled_at).toISOString(),duration_minutes:Number(form.duration_minutes),reason:form.reason,notes:form.notes});if(!result.submitted_for_approval)void refreshAppointments().catch(()=>notify("Saved, but the appointment view could not refresh."));setModal(null);notify(result.submitted_for_approval?"Appointment change submitted for primary doctor approval.":"Appointment rescheduled.");
      }else if(modal==="encounter"){
        await api("/api/encounters","POST",{...form,review_of_systems:{notes:form.review_of_systems||""},patient_id:selectedPatient?.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Consultation draft saved.");
      }else if(modal==="vitals"){
        await api("/api/vitals","POST",{...form,patient_id:selectedPatient?.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Patient measurements saved.");
      }else if(modal==="prescription"){
        if(!selectedPrescriptionPatient)throw new Error("Choose the patient for this prescription.");await api("/api/prescriptions","POST",{...form,patient_id:selectedPrescriptionPatient.id,refills:Number(form.refills||0)});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));await refreshPrescriptions();setModal(null);notify("Prescription recorded.");
      }else if(modal==="medication"){
        const result=await api("/api/medications","POST",form);if(!result.submitted_for_approval)await refreshMedicationCatalog();setModal(null);notify(result.submitted_for_approval?"Medication addition submitted for primary approval.":"Medication added to catalogue.");
      }else if(modal==="allergy"){
        await api("/api/allergies","POST",{...form,patient_id:selectedPatient?.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Allergy recorded.");
      }else if(modal==="condition"){
        await api("/api/conditions","POST",{...form,patient_id:selectedPatient?.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Condition recorded.");
      }else if(modal==="family-history"){
        await api("/api/family-history","POST",{...form,patient_id:selectedPatient?.id,age_at_diagnosis:form.age_at_diagnosis?Number(form.age_at_diagnosis):null});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Family history saved.");
      }else if(modal==="diagnosis"){
        let encounter=encounters[0];
        if(!encounter){const created=await api("/api/encounters","POST",{patient_id:selectedPatient?.id,diagnosis:form.diagnosis_name});encounter=created.encounter;setEncounters(v=>[encounter!,...v]);}
        await api("/api/diagnoses","POST",{...form,is_primary:form.is_primary==="true",patient_id:selectedPatient?.id,encounter_id:encounter.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Diagnosis added.");
      }else if(modal==="referral-letter"){
        if(!selectedPatient)throw new Error("Select a patient first.");
        const printWindow=window.open("about:blank","_blank");
        const referral=await api("/api/referrals","POST",{...form,patient_id:selectedPatient.id});
        if(referral.download_url&&printWindow){printWindow.location.assign(referral.download_url);}else if(printWindow){printWindow.close();}
        await refreshPatient();setModal(null);notify(referral.submitted_for_approval?"Referral letter submitted for primary doctor approval.":"Referral letter generated, saved, and downloaded as a PDF.");
      }else if(modal==="approval-referral"){
        const printWindow=window.open("about:blank","_blank");
        const result=await api("/api/doctor-approvals","PATCH",{request_id:form.approval_request_id,decision:"approved",payload:{patient_id:form.patient_id,facility:form.facility,recipient:form.recipient,urgency:form.urgency,diagnosis:form.diagnosis,reason:form.reason,summary:form.summary}});
        if(result.download_url&&printWindow){printWindow.location.assign(result.download_url);}else if(printWindow){printWindow.close();}
        await refreshDoctorApprovals();if(selectedPatient)void refreshPatient().catch(()=>{});setModal(null);notify("Referral approved, saved and prepared for printing.");
      }else if(modal==="email"){
        await api("/api/records/email","POST",{patient_id:form.patient_id||selectedPatient?.id,recipient_email:form.recipient_email,document_type:form.document_type||"medical_record",prescription_id:form.prescription_id||null,subject:form.email_subject,message:form.email_message});
        setModal(null);notify(form.document_type==="prescription"?"Prescription emailed successfully.":"Medical record emailed successfully.");
      }else if(modal==="staff"){
        await api("/api/staff","POST",form);await refreshStaff();setModal(null);notify("Staff invitation sent.");
      }else if(modal==="questionnaire"){
        const questions=(form.questions||"").split("\n").map(x=>x.trim()).filter(Boolean).map((label,i)=>({id:"q"+(i+1),label,type:"text",required:true}));
        if(!questions.length)throw new Error("Enter at least one question.");
        const result=await api("/api/questionnaires","POST",{title:form.title,description:form.description,schema:questions});if(!result.submitted_for_approval){const r=await api("/api/questionnaires");setQuestionnaires(r.questionnaires??[]);}setModal(null);notify(result.submitted_for_approval?"Questionnaire submitted for primary approval.":"Questionnaire created.");
      }else if(modal==="template"){
        await api("/api/note-templates","POST",{name:form.name,category:form.category||"consultation",content:{chief_complaint:form.chief_complaint||"",history:form.history||"",examination:form.examination||"",assessment:form.assessment||"",plan:form.plan||"",medication_name:form.medication_name||"",dosage:form.dosage||"",route:form.route||"",frequency:form.frequency||"",duration:form.duration||"",quantity:form.quantity||"",refills:form.refills||"0",instructions:form.instructions||"",facility:form.facility||"",recipient:form.recipient||"",reason:form.reason||"",summary:form.summary||"",diagnosis:form.diagnosis||""}});setModal(null);notify("Clinical note template saved.");
      }else if(modal==="laboratory"||modal==="document"){
        await uploadPatientFile(modal==="laboratory"?"laboratory":"document");void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("File uploaded and saved securely.");
      }
    }catch(error){notify(error instanceof Error?error.message:"The action failed.");}
    finally{setBusy(false);}
  }



  async function downloadPrescription(id:string,name:string){
    try{const response=await fetch("/api/prescriptions/"+id,{cache:"no-store"});if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Prescription export failed.");}const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name.replace(/[^a-z0-9-_]+/gi,"_")+"_prescription.pdf";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);notify("Prescription PDF generated.");}
    catch(e){notify(e instanceof Error?e.message:"Unable to export prescription.");}
  }

  async function downloadPatientPdf(){
    if(!selectedPatient)return;
    try{
      const response=await fetch("/api/records/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patient_id:selectedPatient.id}),cache:"no-store"});
      if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"PDF export failed.");}
      const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement("a");
      link.href=url;link.download=selectedPatient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_medical_record.pdf";document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);notify("Medical record PDF generated.");
    }catch(error){notify(error instanceof Error?error.message:"Unable to export the medical record.");}
  }

  async function printPatientRecord(){
    if(!selectedPatient)return;
    const printWindow=window.open("about:blank","_blank");
    if(!printWindow){notify("Allow pop-ups to open the print-ready patient record.");return;}
    printWindow.document.title=selectedPatient.full_name+" - Medical Record";
    printWindow.document.body.innerHTML="<p style='font:14px Arial,sans-serif;padding:24px;color:#38536b'>Preparing the print-ready medical record…</p>";
    try{
      const response=await fetch("/api/records/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patient_id:selectedPatient.id}),cache:"no-store"});
      if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Print preparation failed.");}
      const blob=await response.blob();
      const url=URL.createObjectURL(blob);
      printWindow.location.replace(url);
      notify("Print-ready medical record opened.");
    }catch(error){
      printWindow.close();
      notify(error instanceof Error?error.message:"Unable to prepare the patient record for printing.");
    }
  }

  async function signEncounter(encounter:Encounter){
    if(!window.confirm("Sign this consultation? A signed note will be locked against editing."))return;
    try{await api("/api/encounters/"+encounter.id,"PATCH",{action:"sign"});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));notify("Consultation signed.");}
    catch(e){notify(e instanceof Error?e.message:"Unable to sign consultation.");}
  }
  async function updateAppointmentStatus(a:Appointment,status:string){
    try{
      const result=await api("/api/appointments/"+a.id,"PATCH",{status});
      if(result.submitted_for_approval){notify("Appointment status change submitted for primary doctor approval.");return;}
      setAppointments(current=>current.map(item=>item.id===a.id?{...item,...result.appointment,patients:item.patients}:item));
      notify("Appointment status updated.");
    }catch(e){notify(e instanceof Error?e.message:"Unable to update appointment.");}
  }
  async function cancelAppointment(a:Appointment){
    if(!window.confirm("Cancel this appointment for "+(a.patients?.full_name||"this patient")+"?"))return;
    await updateAppointmentStatus(a,"cancelled");
  }
  async function reviewSubmission(kind:"laboratory"|"document",id:string,decision:"approved"|"rejected"){
    const note=decision==="rejected"?window.prompt("Reason for returning this submission to staff:")||"":"";
    if(decision==="rejected"&&note.trim().length<3){notify("A short reason is required before returning a submission.");return;}
    try{await api("/api/reviews","POST",{kind,id,decision,note});await refreshReviews();notify(decision==="approved"?"Submission approved.":"Submission returned to staff.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to update the review.");}
  }
  async function reviewDoctorRequest(requestId:string,decision:"approved"|"rejected"){
    const note=decision==="rejected"?window.prompt("Reason for rejecting this request:")||"": "";
    if(decision==="rejected"&&note.trim().length<3){notify("A short rejection reason is required.");return;}
    try{await api("/api/doctor-approvals","PATCH",{request_id:requestId,decision,review_note:note});await refreshDoctorApprovals();if(decision==="approved"){void refreshPatients().catch(()=>{});void refreshAppointments().catch(()=>{});void refreshPrescriptions().catch(()=>{});void refreshMedicationCatalog().catch(()=>{});void refreshOverview().catch(()=>{});}notify(decision==="approved"?"Request approved and action completed.":"Request rejected.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to review this request.");}
  }
  function openReferralApproval(request:RecordItem){
    const payload=request.payload||{};
    setForm({...payload,patient_id:String(payload.patient_id||""),urgency:String(payload.urgency||"routine"),facility:String(payload.facility||""),recipient:String(payload.recipient||""),reason:String(payload.reason||""),summary:String(payload.summary||""),diagnosis:String(payload.diagnosis||""),approval_request_id:request.id});
    setModal("approval-referral");
  }
  async function reviewCardNumber(requestId:string,decision:"approved"|"rejected"){
    try{await api("/api/patient-card-requests","PATCH",{request_id:requestId,decision});const result=await api("/api/patient-card-requests");setCardRequests(result.requests??[]);void refreshPatients().catch(()=>{});notify(decision==="approved"?"Patient card number updated.":"Card number change rejected.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to review card number change.");}
  }
  async function openPrivateFile(id:string,kind:"laboratory"|"document",download=false){
    const popup=window.open("about:blank","_blank");
    try{const r=await api("/api/files/"+id+"?kind="+kind+(download?"&download=1":""));if(popup)popup.location.assign(r.url);else window.open(r.url,"_self");}
    catch(e){if(popup)popup.close();notify(e instanceof Error?e.message:"Unable to open file.");}
  }
  async function signOut(){
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if(url&&key){const client=createBrowserClient(url,key);await client.auth.signOut();}
    try { localStorage.removeItem("omololu-active-section"); localStorage.removeItem("omololu-open-patient-tabs"); } catch {}
    router.replace("/login");router.refresh();
  }

  const isDoctor=staff?.role==="doctor";
  const isPrimaryDoctor=Boolean(staff?.is_primary_doctor&&isDoctor);
  const allowedSections=isDoctor&&!isPrimaryDoctor?(roleSections.doctor??[]).filter(item=>!["Staff & Access","Approval & Review","Audit History"].includes(item)):(roleSections[staff?.role||""]??[]);
  const visiblePatientTabs=patientTabsByRole[staff?.role||""]??[];
  const pageDescription:Record<string,string>={Overview:"Hospital activity and upcoming care.",Patients:"Register, search and manage patient profiles.",Appointments:"Daily and weekly patient scheduling.",Laboratory:"Patient laboratory uploads and results.", "Medical Records":"Clinical history, documents and patient summaries.",Prescriptions:"Medication records and prescription history.","Staff & Access":"Invite staff and manage role-based access.","Approval & Review":"Review documents and laboratory submissions from staff.",Settings:"Your staff profile and account information.","Audit History":"Doctor-only record of sensitive system activity."};

  if(!workspaceReady)return <main className="login-shell"><section className="login-card"><div className="login-brand"><div className="brand-mark"><img src="/favicon" alt="Omololu Hospital favicon" /></div><div><strong>Omololu Health Desk</strong><span>Restoring your workspace…</span></div></div><div className="login-copy">Loading your secure clinical workspace.</div></section></main>;

  return <div className="app-shell">
    <aside className={"sidebar "+(mobileOpen?"open":"")}>
      <div className="brand"><div className="brand-mark"><img src="/favicon" alt="Omololu Hospital favicon" /></div><div><div className="brand-name">Omololu Health Desk</div><div className="brand-sub">Clinical workspace</div></div></div>
      {["WORKSPACE","CLINICAL","MANAGEMENT"].map(group=><div key={group}><div className="nav-label">{group}</div><div className="nav-list">{nav.filter(n=>n.group===group&&allowedSections.includes(n.key)).map(item=>{const Icon=item.icon;return <button key={item.key} className={"nav-item "+(active===item.key?"active":"")} onClick={()=>{setActive(item.key);if(item.key==="Staff & Access")refreshStaff().catch(()=>notify("Unable to load staff accounts."));if(item.key==="Prescriptions"){refreshMedicationCatalog().catch(()=>notify("Unable to load medication catalogue."));refreshPrescriptions().catch(()=>notify("Unable to load prescriptions."));}setMobileOpen(false);setSelectedPatient(null);}}><Icon size={16}/><span>{item.label}</span></button>;})}</div></div>)}
      <div className="sidebar-bottom"><div className="security-note"><strong><ShieldCheck size={14}/> Private workspace</strong><p>Clinical records are available only to active, authorized hospital staff.</p></div><div className="profile-mini"><button type="button" className="avatar profile-avatar-button" aria-label="Open my profile" onClick={()=>setActive("Settings")}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Doctor profile" style={{width:"100%",height:"100%",objectFit:"cover",borderRadius:"50%"}}/>:initials(staff?.full_name||"Doctor")}</button><button type="button" className="profile-mini-copy" onClick={()=>setActive("Settings")}><div className="profile-name">{staff?.full_name||"Loading staff…"}</div><div className="profile-role">{staff?.role?.replaceAll("_"," ")||"Staff"}</div></button></div></div>
    </aside>

    <main className="main">
      <header className="topbar"><div style={{display:"flex",alignItems:"center",gap:12}}><button className="icon-btn mobile-menu" aria-label="Open menu" onClick={()=>setMobileOpen(!mobileOpen)}><Menu size={17}/></button><div className="crumb">Omololu Hospital <span style={{margin:"0 8px",color:"#c2cbd0"}}>/</span><strong>{active}</strong></div></div><div className="top-actions">{staff?.role!=="pharmacy_staff"&&<div className="search-box"><Search size={15}/><input value={query} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();setActive("Patients");setSelectedPatient(null);}}} onChange={e=>{setQuery(e.target.value);if(e.target.value)setActive("Patients");}} placeholder="Search patients or card number…"/><button type="button" className="search-go" onClick={()=>{setActive("Patients");setSelectedPatient(null);}} disabled={!query.trim()}>Go</button></div>}{nextAppointment&&<div className="appointment-countdown" title={"Next appointment: "+dateTimeLabel(nextAppointment.scheduled_at)}><Bell size={14}/> Next appointment in {countdownLabel(nextAppointment.scheduled_at)}</div>}<button className="icon-btn" aria-label="Refresh dashboard" onClick={()=>{if(staff?.role!=="pharmacy_staff")refreshPatients();if(staff?.role==="doctor")refreshOverview();if(["doctor","receptionist"].includes(staff?.role||""))refreshAppointments();if(["doctor","pharmacy_staff"].includes(staff?.role||""))refreshPrescriptions();}}><Activity size={16}/></button><button type="button" className="avatar" style={{width:34,height:34,overflow:"hidden",padding:0,border:0,cursor:"pointer"}} aria-label="Open my profile" onClick={()=>setActive("Settings")}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Staff profile" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:initials(staff?.full_name||"Staff")}</button></div></header>

      <div className="main-content">
        <div className="page-heading"><div><div className="eyebrow">OMOLOLU HOSPITAL · HEALTH DESK</div><h1 className="page-title">{active==="Overview"?"Hospital overview":active}</h1><p className="page-subtitle">{pageDescription[active]}</p></div><div className="toolbar">
          {active==="Patients"&&!selectedPatient&&["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("patient")}><Plus size={15}/> Register patient</button>}
          {active==="Appointments"&&["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("appointment")}><Plus size={15}/> New appointment</button>}
          {active==="Staff & Access"&&isPrimaryDoctor&&<button className="btn btn-primary" onClick={()=>openModal("staff")}><UserPlus size={15}/> Invite staff</button>}
          {active==="Overview"&&["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("patient")}><Plus size={15}/> New patient</button>}
        </div></div>
        {openPatients.length>0&&<div className="patient-open-tabs" role="tablist" aria-label="Open patient profiles">
          {openPatients.map(patient=><div className={"patient-open-tab "+(active==="Patients"&&selectedPatient?.id===patient.id?"active":"")} key={patient.id}>
            <button type="button" role="tab" aria-selected={active==="Patients"&&selectedPatient?.id===patient.id} onClick={()=>selectOpenPatient(patient)}>
              <strong>{patient.full_name}</strong><small>{patient.card_number}</small>
            </button>
            <button type="button" className="patient-open-tab-close" aria-label={"Close "+patient.full_name} onClick={()=>closeOpenPatient(patient.id)}><X size={13}/></button>
          </div>)}
          <span className="patient-open-count">{openPatients.length}/5 open</span>
        </div>}

        {active==="Overview"&&<>
          <div className="stats-grid">
            <div className="stat-card"><div className="stat-top">Registered patients <span className="stat-icon"><Users size={16}/></span></div><div className="stat-value">{counts.patients}</div><div className="stat-foot">Patient profiles in the database</div></div>
            <div className="stat-card"><div className="stat-top">Upcoming appointments <span className="stat-icon"><CalendarDays size={16}/></span></div><div className="stat-value">{counts.upcoming_appointments}</div><div className="stat-foot">Scheduled and active bookings</div></div>
            <div className="stat-card"><div className="stat-top">Laboratory results <span className="stat-icon"><FlaskConical size={16}/></span></div><div className="stat-value">{counts.laboratory_results}</div><div className="stat-foot">Stored patient reports</div></div>
            <div className="stat-card"><div className="stat-top">Consultations <span className="stat-icon"><FileText size={16}/></span></div><div className="stat-value">{counts.consultations}</div><div className="stat-foot">Clinical encounters</div></div>
          </div>
          <div className="content-grid"><section className="panel"><div className="panel-head"><div><div className="panel-title">Recently registered patients</div><div className="panel-sub">Latest patient profiles</div></div><button className="text-link" onClick={()=>setActive("Patients")}>View all <ArrowRight size={12}/></button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Age / Gender</th><th>Status</th></tr></thead><tbody>{patients.slice(0,6).map(p=><tr key={p.id} onClick={()=>openPatient(p)} style={{cursor:"pointer"}}><td><div className="patient-cell"><div className="tiny-avatar">{initials(p.full_name)}</div><div><strong>{p.full_name}</strong><small>{p.phone||"No phone recorded"}</small></div></div></td><td>{p.card_number}</td><td>{ageOf(p.date_of_birth)} · {p.gender||"—"}</td><td><Status value={p.status}/></td></tr>)}{!patients.length&&<tr><td colSpan={4}><div className="empty-state">No patients registered yet.</div></td></tr>}</tbody></table></div></section><div style={{display:"grid",gap:16,alignContent:"start"}}><section className="panel"><div className="panel-head"><div><div className="panel-title">Quick actions</div><div className="panel-sub">Common hospital tasks</div></div></div><div className="quick-grid"><button className="quick-action" onClick={()=>openModal("patient")}><UserPlus size={17}/><strong>Register patient</strong><span>Create a new patient profile</span></button><button className="quick-action" onClick={()=>openModal("appointment")}><CalendarDays size={17}/><strong>Schedule appointment</strong><span>Add to the daily calendar</span></button><button className="quick-action" onClick={()=>setActive("Laboratory")}><FlaskConical size={17}/><strong>Laboratory</strong><span>Review patient reports</span></button><button className="quick-action" onClick={()=>setActive("Medical Records")}><FileText size={17}/><strong>Medical records</strong><span>Open patient history</span></button></div></section><section className="panel"><div className="panel-head"><div><div className="panel-title">Next appointments</div><div className="panel-sub">Upcoming schedule</div></div><button className="text-link" onClick={()=>setActive("Appointments")}>Calendar</button></div><div className="activity-list">{appointments.slice(0,5).map(a=><div className="activity-item" key={a.id}><div className="activity-icon"><Clock3 size={14}/></div><div className="activity-copy"><strong>{a.patients?.full_name||"Patient"}</strong><div>{dateTimeLabel(a.scheduled_at)} · {a.reason||"Appointment"}</div><div className="activity-time"><Status value={a.status}/></div></div></div>)}{!appointments.length&&<div className="record-empty-state">No upcoming appointments.</div>}</div></section></div></div>
        </>}

        {active==="Patients"&&<>
          
          {selectedPatient?<section className="panel patient-record">
            <div className="patient-record-toolbar"><button className="text-link" onClick={()=>setSelectedPatient(null)}>← Patient directory</button><div className="toolbar">{["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("edit-patient")}><Settings2 size={14}/> Edit details</button>}<button className="btn btn-secondary" onClick={printPatientRecord}><Printer size={14}/> Print record</button><button className="btn btn-secondary" onClick={downloadPatientPdf}><ArrowDownToLine size={14}/> Download PDF</button>{["doctor","records_staff"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("email")}><Mail size={14}/> Email record</button>}{isDoctor&&<button className="btn btn-secondary" onClick={()=>openModal("referral-letter")}><FileText size={14}/> Referral letter</button>}{["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("appointment")}><CalendarDays size={14}/> Appointment</button>}</div></div>
            <div className="patient-identity"><div className="avatar patient-avatar-large">{initials(selectedPatient.full_name)}</div><div className="patient-identity-copy"><div className="eyebrow">PATIENT RECORD · {selectedPatient.card_number}</div><h2>{selectedPatient.full_name}</h2><div className="patient-meta">{ageOf(selectedPatient.date_of_birth)} years <span>·</span>{selectedPatient.gender||"Gender not recorded"}<span>·</span>{selectedPatient.category} patient<span>·</span>{selectedPatient.phone||"No phone"}</div></div><div className="patient-identity-status"><Status value={selectedPatient.status}/></div></div>
            <div className="record-tabs" role="tablist" aria-label="Patient record sections">{visiblePatientTabs.map(t=><button key={t} role="tab" aria-selected={tab===t} className={"record-tab "+(tab===t?"active":"")} onClick={()=>selectTab(t)}>{t}</button>)}</div>
            {tab==="Summary"&&<div className="record-content">
              <div className="record-section-heading"><div><h3>Patient overview</h3><p>Demographics, clinical alerts and recent measurements</p></div><div className="toolbar">{["doctor","nurse"].includes(staff?.role||"")&&<><button className="btn btn-secondary" onClick={()=>openModal("allergy")}><Plus size={13}/> Add allergy</button><button className="btn btn-secondary" onClick={()=>openModal("condition")}><Plus size={13}/> Add condition</button><button className="btn btn-primary" onClick={()=>openModal("vitals")}><Plus size={14}/> Record vitals</button></>}</div></div>
              <div className="record-summary-grid">
                <div className="record-info-card"><div className="record-card-title">Personal information</div><dl><div><dt>Full name</dt><dd>{selectedPatient.full_name}</dd></div><div><dt>Card number</dt><dd>{selectedPatient.card_number}</dd></div><div><dt>Date of birth / Age</dt><dd>{dateLabel(selectedPatient.date_of_birth)} · {ageOf(selectedPatient.date_of_birth)} yrs</dd></div><div><dt>Gender</dt><dd>{selectedPatient.gender||"—"}</dd></div><div><dt>Phone</dt><dd>{selectedPatient.phone||"—"}</dd></div><div><dt>Email</dt><dd>{selectedPatient.email||"—"}</dd></div><div><dt>Address</dt><dd>{selectedPatient.address||"—"}</dd></div><div><dt>Occupation</dt><dd>{selectedPatient.occupation||"—"}</dd></div><div><dt>Marital status</dt><dd>{selectedPatient.marital_status||"—"}</dd></div></dl></div>
                <div className="record-info-card"><div className="record-card-title">Clinical alerts & allergies</div>{allergies.map(a=><div className="record-empty-line" key={a.id}><AlertCircle size={15}/><span>{a.allergen} · {a.severity} {a.reaction?"· "+a.reaction:""}</span></div>)}{!allergies.length&&<div className="record-empty-line"><ShieldCheck size={15}/><span>No allergies recorded</span></div>}<div className="record-card-title" style={{marginTop:16}}>Active conditions</div>{conditions.filter(c=>c.status==="active").map(c=><div className="record-empty-line" key={c.id}><HeartPulse size={15}/><span>{c.condition_name}</span></div>)}{!conditions.length&&<div className="record-empty-line"><HeartPulse size={15}/><span>No active conditions recorded</span></div>}</div>
                <div className="record-info-card"><div className="record-card-title">Latest measurements</div>{vitals[0]?<dl><div><dt>Blood pressure</dt><dd>{vitals[0].systolic_bp??"—"}/{vitals[0].diastolic_bp??"—"} mmHg</dd></div><div><dt>Pulse</dt><dd>{vitals[0].pulse_bpm??"—"} bpm</dd></div><div><dt>Temperature</dt><dd>{vitals[0].temperature_c??"—"} °C</dd></div><div><dt>Weight / Height</dt><dd>{vitals[0].weight_kg??"—"} kg / {vitals[0].height_cm??"—"} cm</dd></div><div><dt>BMI</dt><dd>{vitals[0].bmi??"—"}</dd></div><div><dt>Measured</dt><dd>{dateTimeLabel(vitals[0].measured_at)}</dd></div></dl>:<div className="record-empty-state">No measurements recorded yet.</div>}</div>
                <div className="record-info-card"><div className="record-card-title">Insurance & emergency contact</div><dl><div><dt>Insurance</dt><dd>{selectedPatient.insurance_provider||"—"}</dd></div><div><dt>Policy / ID</dt><dd>{selectedPatient.insurance_number||"—"}</dd></div><div><dt>Emergency contact</dt><dd>{selectedPatient.emergency_contact_name||"—"}</dd></div><div><dt>Relationship</dt><dd>{selectedPatient.emergency_contact_relationship||"—"}</dd></div><div><dt>Phone</dt><dd>{selectedPatient.emergency_contact_phone||"—"}</dd></div></dl></div>
              </div>
              <div className="record-info-card section-gap"><div className="record-card-title">Growth and measurement history</div>{growthRecords.length>1&&<div className="growth-chart"><div className="growth-chart-head"><strong>Weight trend</strong><span>{growthMin.toFixed(1)}–{growthMax.toFixed(1)} kg</span></div><svg viewBox="0 0 300 100" role="img" aria-label="Patient weight trend chart"><line x1="10" y1="88" x2="290" y2="88" stroke="#dbe6f0" strokeWidth="1"/><line x1="10" y1="18" x2="10" y2="88" stroke="#dbe6f0" strokeWidth="1"/><polyline points={growthPoints} fill="none" stroke="#2d78bd" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>{growthRecords.map((v,i)=>{const x=growthRecords.length===1?150:12+i*(276/(growthRecords.length-1));const y=88-(growthMax===growthMin?0.5:(Number(v.weight_kg)-growthMin)/(growthMax-growthMin))*68;return <circle key={v.id} cx={x} cy={y} r="3.5" fill="#2d78bd"/>;})}</svg><div className="growth-chart-dates"><span>{dateLabel(growthRecords[0]?.measured_at)}</span><span>{dateLabel(growthRecords[growthRecords.length-1]?.measured_at)}</span></div></div>}<MeasurementTrend records={vitals} title="Height trend" valueKey="height_cm" unit="cm"/><MeasurementTrend records={vitals} title="BMI trend" valueKey="bmi" unit="kg per square metre"/>{vitals.length>1?<div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Height (cm)</th><th>Weight (kg)</th><th>BMI</th><th>BP</th></tr></thead><tbody>{vitals.map(v=><tr key={v.id}><td>{dateLabel(v.measured_at)}</td><td>{v.height_cm??"—"}</td><td>{v.weight_kg??"—"}</td><td>{v.bmi??"—"}</td><td>{v.systolic_bp??"—"}/{v.diastolic_bp??"—"}</td></tr>)}</tbody></table></div>:<div className="record-empty-state">Add measurements over time to build the patient&apos;s growth and vital-sign history.</div>}</div><div className="record-info-card section-gap"><div className="record-card-title">Clinical timeline</div>{timeline.map(item=><div className="timeline-row" key={item.type+item.id}><span className="timeline-dot"/><div><strong>{item.label}</strong><small>{item.type} · {dateTimeLabel(item.date)}</small></div></div>)}{!timeline.length&&<div className="record-empty-state">No clinical activity has been recorded yet.</div>}</div>
            </div>}
            {tab==="Consultations"&&<div className="record-content"><div className="record-section-heading"><div><h3>Consultation history</h3><p>Clinical notes, review of systems, examination and treatment plans</p></div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("encounter")}><Plus size={14}/> New consultation</button>}</div>{encounters.map(e=><div className="record-info-card record-timeline" key={e.id}><div className="row" style={{display:"flex",justifyContent:"space-between",gap:12}}><strong>{dateTimeLabel(e.encounter_date)}</strong><Status value={e.status}/></div><p><strong>Presenting complaint:</strong> <RichNote value={e.chief_complaint}/></p><p><strong>History:</strong> <RichNote value={e.history_of_present_illness}/></p><p><strong>Examination:</strong> <RichNote value={e.examination_notes}/></p><p><strong>Assessment:</strong> <RichNote value={e.assessment||e.diagnosis}/></p><p><strong>Treatment plan:</strong> <RichNote value={e.treatment_plan}/></p>{e.follow_up_date&&<p><strong>Follow-up:</strong> {dateLabel(e.follow_up_date)}</p>}{e.status==="draft"&&isDoctor&&<button className="btn btn-secondary" onClick={()=>signEncounter(e)}><Check size={13}/> Review & sign</button>}</div>)}{!encounters.length&&<div className="record-empty-state">No consultations have been recorded.</div>}</div>}
            {tab==="Diagnoses"&&<div className="record-content"><div className="record-section-heading"><div><h3>Diagnoses and problem list</h3><p>Primary and secondary diagnoses linked to consultations</p></div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("diagnosis")}><Plus size={14}/> Add diagnosis</button>}</div>{encounters.flatMap(e=>(e.encounter_diagnoses??[]).map(d=>({...d,encounterDate:e.encounter_date}))).map(d=><div className="record-list-row" key={d.id}><HeartPulse size={16}/><span>{d.diagnosis_name}<small>{d.code||"No code"} · {dateLabel(d.encounterDate)}</small></span>{d.is_primary&&<Status value="primary"/>}</div>)}{encounters.filter(e=>e.diagnosis).map(e=><div className="record-list-row" key={e.id}><HeartPulse size={16}/><span>{e.diagnosis}<small>Consultation · {dateLabel(e.encounter_date)}</small></span></div>)}{!encounters.some(e=>e.diagnosis||(e.encounter_diagnoses??[]).length)&&<div className="record-empty-state">No diagnoses recorded yet.</div>}</div>}
            {tab==="Medication"&&<div className="record-content"><div className="record-section-heading"><div><h3>Medication and prescriptions</h3><p>Prescription details and medication history</p></div>{isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("prescription")}><Plus size={14}/> New prescription</button>}</div>{patientPrescriptions.map(p=><div className="record-list-row" key={p.id}><ClipboardList size={16}/><span>{p.medication_name}<small>{[p.dosage,p.route,p.frequency,p.duration].filter(Boolean).join(" · ")} · {dateLabel(p.created_at)}</small>{p.instructions&&<small>{p.instructions}</small>}</span><Status value={p.status}/><button className="text-link" onClick={()=>downloadPrescription(p.id,selectedPatient.full_name)}>PDF</button>{staff?.role==="pharmacy_staff"?<button className="text-link" onClick={()=>downloadPrescription(p.id,p.patients?.full_name||"patient")}>Print / Download PDF</button>:<button className="text-link" onClick={()=>openPrescriptionEmail(p)}>Email PDF</button>}</div>)}{!patientPrescriptions.length&&<div className="record-empty-state">No prescriptions have been issued for this patient.</div>}</div>}
            {tab==="Laboratory"&&<div className="record-content"><div className="record-section-heading"><div><h3>Laboratory results</h3><p>Private patient-specific reports stored in Cloudflare R2</p></div>{["doctor","laboratory_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("laboratory" as ModalKind)}><Upload size={14}/> Upload result</button>}</div>{labs.map(l=><div className="record-list-row" key={l.id}><FlaskConical size={16}/><span>{l.test_name}<small>{l.original_file_name} · {dateLabel(l.result_date)} · {(l.file_size_bytes/1024/1024).toFixed(2)} MB</small></span><Status value={l.review_status==="rejected"?"Returned":l.review_status==="pending"?"Awaiting review":l.status}/>{l.review_status==="rejected"&&l.review_note&&<small className="review-return-note">Returned: {l.review_note}</small>}<button className="text-link" onClick={()=>openPrivateFile(l.id,"laboratory")}>Open</button>{isDoctor&&l.status!=="reviewed"&&<button className="text-link" onClick={async()=>{try{await api("/api/laboratory/"+l.id,"PATCH",{status:"reviewed"});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));notify("Laboratory result marked as reviewed.");}catch(e){notify(e instanceof Error?e.message:"Unable to review result.");}}}>Mark reviewed</button>}</div>)}{!labs.length&&<div className="record-empty-state">No laboratory results uploaded for this patient.</div>}</div>}
            {tab==="Documents"&&<div className="record-content"><div className="record-section-heading"><div><h3>Patient documents</h3><p>Clinical documents and patient-specific files</p></div>{["doctor","nurse","records_staff","laboratory_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("document" as ModalKind)}><Upload size={14}/> Add document</button>}</div>{documents.map(d=><div className="record-list-row" key={d.id}><FileText size={16}/><span>{d.original_file_name}<small>{d.document_type} · {dateLabel(d.created_at)}{d.review_status==="rejected"?" · Returned":d.review_status==="pending"?" · Awaiting review":""}{d.review_status==="rejected"&&d.review_note?" · Reason: "+d.review_note:""}</small></span><div className="document-actions" style={{display:"flex",gap:12}}><button className="text-link" onClick={()=>openPrivateFile(d.id,"document")}>Open</button><button className="text-link" onClick={()=>openPrivateFile(d.id,"document",true)}>Download</button></div></div>)}{!documents.length&&<div className="record-empty-state">No documents attached to this patient.</div>}</div>}
            {tab==="Family"&&<div className="record-content"><div className="record-section-heading"><div><h3>Family information</h3><p>Related patient cards and family medical history</p></div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("family-history")}><Plus size={14}/> Add family history</button>}</div>{selectedPatient.category==="family"?selectedFamilyMembers.map(p=><div className="record-list-row" key={p.id}><div className="tiny-avatar">{initials(p.full_name)}</div><span>{p.full_name}<small>{p.card_number} · {p.family_relationship||"Family member"}</small></span><button className="text-link" onClick={()=>openPatient(p)}>Open profile</button></div>):<div className="record-empty-state">This patient is registered as an individual, not under a family card.</div>}<div className="record-card-title section-gap">Family history</div>{familyHistory.map(h=><div className="record-list-row" key={h.id}><HeartPulse size={15}/><span>{h.condition_name}<small>{h.relationship} · {h.family_member_name||"Family member"} · {h.age_at_diagnosis??"Age unknown"}</small></span></div>)}{!familyHistory.length&&<div className="record-empty-state">No family history recorded.</div>}</div>}
            {tab==="Questionnaires"&&<div className="record-content"><div className="record-section-heading"><div><h3>Questionnaire assessments</h3><p>Symptom assessment and clinical screening responses</p></div><button className="btn btn-secondary" onClick={async()=>{try{const r=await api("/api/questionnaires");setQuestionnaires(r.questionnaires??[]);}catch(e){notify(e instanceof Error?e.message:"Unable to load questionnaires.");}}}>Refresh forms</button></div>{questionnaires.some(q=>Array.isArray(q.schema)&&q.schema.length>0)&&<button className="btn btn-primary" onClick={()=>openModal("questionnaire-response")}><Plus size={14}/> Start assessment</button>}{questionnaires.filter(q=>q.storage_key).map(q=><div className="record-list-row" key={q.id}><ClipboardList size={16}/><span>{q.title}<small>{q.original_file_name}</small></span><button className="text-link" onClick={()=>openQuestionnaireFile(q.id)}>Open file</button></div>)}{questionnaireResponses.map(r=><div className="record-list-row" key={r.id}><ClipboardList size={16}/><span>{r.questionnaires?.title||"Assessment"}<small>{dateTimeLabel(r.completed_at)} · {r.severity||"No severity recorded"}</small></span></div>)}{!questionnaireResponses.length&&<div className="record-empty-state">No questionnaire responses recorded.</div>}{isDoctor&&<button className="btn btn-secondary" onClick={()=>openModal("questionnaire")}>Create questionnaire</button>}</div>}
          </section>:<section className="panel"><div className="panel-head"><div><div className="panel-title">Patient directory</div><div className="panel-sub">{filteredPatients.length} matching patient records</div></div>{["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("patient")}><Plus size={14}/> Register patient</button>}</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Age / Gender</th><th>Category</th><th>Phone</th><th>Status</th><th></th></tr></thead><tbody>{filteredPatients.map(p=><tr key={p.id}><td><div className="patient-cell"><div className="tiny-avatar">{initials(p.full_name)}</div><div><strong>{p.full_name}</strong><small>{p.email||"No email"}</small></div></div></td><td>{p.card_number}</td><td>{ageOf(p.date_of_birth)} · {p.gender||"—"}</td><td>{p.category}</td><td>{p.phone||"—"}</td><td><Status value={p.status}/></td><td><button className="icon-btn" aria-label={"Open "+p.full_name} onClick={()=>openPatient(p)}><ChevronRight size={15}/></button></td></tr>)}{!filteredPatients.length&&<tr><td colSpan={7}><div className="empty-state">No matching patient records. Register a patient to get started.</div></td></tr>}</tbody></table></div></section>}
        </>}

        {active==="Appointments"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Appointment calendar</div><div className="panel-sub">Schedule, check in, reschedule and complete visits</div></div><div className="toolbar"><input className="filter-input" type="date" value={appointmentDate} onChange={e=>changeAppointmentDate(e.target.value)}/><button className={"btn "+(calendarMode==="day"?"btn-primary":"btn-secondary")} onClick={()=>changeCalendarMode("day")}>Day</button><button className={"btn "+(calendarMode==="week"?"btn-primary":"btn-secondary")} onClick={()=>changeCalendarMode("week")}>Week</button>{["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("appointment")}><Plus size={14}/> New appointment</button>}</div></div>{calendarMode==="day"?<div className="day-calendar">{daySlots.map(hour=>{const slot=appointments.filter(a=>new Date(a.scheduled_at).getHours()===hour);return <div className="time-slot" key={hour}><div className="slot-time">{String(hour).padStart(2,"0")}:00</div><div className="slot-content">{slot.map(a=><div className="appointment-block" key={a.id}><div><strong>{new Date(a.scheduled_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})} · {a.patients?.full_name||"Patient"}</strong><small>{a.reason||"General visit"} · {a.duration_minutes} min</small></div><div className="appointment-block-actions">{isDoctor&&<><Status value={a.status}/><select className="filter-input" aria-label="Appointment status" value={a.status} onChange={e=>updateAppointmentStatus(a,e.target.value)}><option value="scheduled">Scheduled</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No show</option></select></>}<button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button>{isDoctor&&!["cancelled","completed"].includes(a.status)&&<button className="text-link" style={{color:"#b42318"}} onClick={()=>cancelAppointment(a)}>Cancel appointment</button>}</div></div>)}</div></div>;})}{appointments.filter(a=>new Date(a.scheduled_at).getHours()<8||new Date(a.scheduled_at).getHours()>20).map(a=><div className="record-list-row" key={a.id}><Clock3 size={15}/><span>{dateTimeLabel(a.scheduled_at)} · {a.patients?.full_name||"Patient"}</span><button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button></div>)}</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Date / Time</th><th>Patient</th><th>Reason</th><th>Duration</th><th>Status</th><th>Update</th></tr></thead><tbody>{appointments.map(a=><tr key={a.id}><td>{dateTimeLabel(a.scheduled_at)}</td><td><button className="text-link" onClick={()=>{const p=patients.find(x=>x.id===a.patient_id);if(p)openPatient(p);}}>{a.patients?.full_name||"Open patient"}</button></td><td>{a.reason||"General visit"}</td><td>{a.duration_minutes} min</td><td>{isDoctor?<Status value={a.status}/>:<span>Appointment scheduled</span>}</td><td><button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button>{isDoctor&&<><select className="filter-input" value={a.status} onChange={e=>updateAppointmentStatus(a,e.target.value)}><option value="scheduled">Scheduled</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No show</option></select>{!["cancelled","completed"].includes(a.status)&&<button className="text-link" style={{color:"#b42318"}} onClick={()=>cancelAppointment(a)}>Cancel</button>}</>}</td></tr>)}{!appointments.length&&<tr><td colSpan={6}><div className="empty-state">No appointments in this date range.</div></td></tr>}</tbody></table></div>}</section>}

        {active==="Audit History"&&isPrimaryDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Audit history</div><div className="panel-sub">Recent sensitive actions recorded across the hospital workspace</div></div><button className="btn btn-secondary" onClick={()=>api("/api/audit").then(r=>setAudit(r.events??[])).catch(e=>notify(e.message))}>Refresh</button></div><div className="activity-list">{audit.map(a=><div className="activity-item" key={a.id}><div className="activity-icon"><ShieldCheck size={14}/></div><div className="activity-copy"><strong>{a.action}</strong><div><strong>{a.actor?.full_name||"Former / unavailable staff member"}</strong> · {a.actor?.role?.replaceAll("_"," ")||"Unknown role"}</div><div>{a.entity_type} · {a.entity_id||"—"}</div><div className="activity-status"><span className={"audit-status audit-status-"+String(a.status||"successful").replace(/[^a-z0-9_-]/gi,"-")}>{String(a.status||"successful").replaceAll("_"," ")}</span></div><div className="activity-time">{dateTimeLabel(a.created_at)}</div></div></div>)}{!audit.length&&<div className="record-empty-state">No audit events yet.</div>}</div></section>}

        {active==="Approval & Review"&&isPrimaryDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Doctor approvals ({approvalRequests.length})</div><div className="panel-sub">Requests from associate doctors. Review, edit referral letters, then approve or reject.</div></div><button className="btn btn-secondary" onClick={()=>refreshDoctorApprovals().catch(e=>notify(e.message))}>Refresh</button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Request</th><th>Submitted by</th><th>Submitted</th><th>Details</th><th>Action</th></tr></thead><tbody>{approvalRequests.map(request=><tr key={request.id}><td>{String(request.request_type).replaceAll("."," ").replaceAll("_"," ")}</td><td>{request.requester?.full_name||"Associate doctor"}</td><td>{dateTimeLabel(request.created_at)}</td><td>{request.payload?.full_name||patients.find(p=>p.id===request.payload?.patient_id)?.full_name||request.payload?.patient_id||request.payload?.title||request.payload?.name||request.payload?.appointment_id||"—"}</td><td>{request.request_type==="referral.create"?<button className="text-link" onClick={()=>openReferralApproval(request)}><Pencil size={13}/> Edit & approve</button>:<><button className="text-link" onClick={()=>reviewDoctorRequest(request.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:10,color:"#b42318"}} onClick={()=>reviewDoctorRequest(request.id,"rejected")}>Reject</button></>}</td></tr>)}{!approvalRequests.length&&<tr><td colSpan={5}><div className="empty-state">No associate doctor requests are awaiting approval.</div></td></tr>}</tbody></table></div></section>}{active==="Approval & Review"&&isPrimaryDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Patient card number changes ({cardRequests.length})</div><div className="panel-sub">Records Staff submissions require doctor approval before the patient card is changed</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Current card</th><th>Requested card</th><th>Submitted</th><th>Decision</th></tr></thead><tbody>{cardRequests.map(request=><tr key={request.id}><td>{patients.find(p=>p.id===request.patient_id)?.full_name||request.patient_id}</td><td>{request.old_card_number}</td><td>{request.new_card_number}</td><td>{dateTimeLabel(request.created_at)}</td><td><button className="text-link" onClick={()=>reviewCardNumber(request.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewCardNumber(request.id,"rejected")}>Reject</button></td></tr>)}{!cardRequests.length&&<tr><td colSpan={5}><div className="empty-state">No patient card changes awaiting approval.</div></td></tr>}</tbody></table></div></section>}

        {active==="Approval & Review"&&isDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Staff submissions awaiting review</div><div className="panel-sub">Review clinical drafts and approve verified documents and laboratory reports</div></div><button className="btn btn-secondary" onClick={()=>refreshReviews().catch(e=>notify(e.message))}>Refresh queue</button></div><div className="record-section-heading"><div><h3>Clinical consultation drafts ({reviewQueue.encounters.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Presenting complaint</th><th>Submitted</th><th>Action</th></tr></thead><tbody>{reviewQueue.encounters.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.chief_complaint||item.diagnosis||"Clinical consultation draft"}</td><td>{dateTimeLabel(item.encounter_date)}</td><td><button className="text-link" onClick={()=>{const patient=patients.find(p=>p.id===item.patient_id);if(patient){openPatient(patient);selectTab("Consultations");}else notify("Patient record could not be found.");}}>Open for review</button></td></tr>)}{!reviewQueue.encounters.length&&<tr><td colSpan={4}><div className="empty-state">No staff consultation drafts are awaiting review.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Laboratory reports ({reviewQueue.laboratory.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Test</th><th>File</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>{reviewQueue.laboratory.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.test_name}</td><td><button className="text-link" onClick={()=>openPrivateFile(item.id,"laboratory")}>{item.original_file_name||"Open report"}</button></td><td>{dateTimeLabel(item.created_at)}</td><td><button className="text-link" onClick={()=>reviewSubmission("laboratory",item.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewSubmission("laboratory",item.id,"rejected")}>Return</button></td></tr>)}{!reviewQueue.laboratory.length&&<tr><td colSpan={5}><div className="empty-state">No laboratory reports are awaiting review.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Patient documents ({reviewQueue.documents.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Document type</th><th>File</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>{reviewQueue.documents.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.document_type}</td><td><button className="text-link" onClick={()=>openPrivateFile(item.id,"document")}>{item.original_file_name||"Open document"}</button></td><td>{dateTimeLabel(item.created_at)}</td><td><button className="text-link" onClick={()=>reviewSubmission("document",item.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewSubmission("document",item.id,"rejected")}>Return</button></td></tr>)}{!reviewQueue.documents.length&&<tr><td colSpan={5}><div className="empty-state">No documents are awaiting review.</div></td></tr>}</tbody></table></div></section>}

        {active==="Laboratory"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Laboratory records</div><div className="panel-sub">Find a patient to view and upload their laboratory results</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Phone</th><th></th></tr></thead><tbody>{patients.map(p=><tr key={p.id}><td>{p.full_name}</td><td>{p.card_number}</td><td>{p.phone||"—"}</td><td><button className="text-link" onClick={()=>{openPatient(p);selectTab("Laboratory");}}>Open laboratory <ChevronRight size={13}/></button></td></tr>)}</tbody></table></div></section>}

        {active==="Medical Records"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Medical records index</div><div className="panel-sub">Open a patient to view consultations, diagnoses, medication and documents</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Date of birth</th><th>Record status</th><th></th></tr></thead><tbody>{patients.map(p=><tr key={p.id}><td>{p.full_name}</td><td>{p.card_number}</td><td>{dateLabel(p.date_of_birth)}</td><td><Status value={p.status}/></td><td><button className="text-link" onClick={()=>openPatient(p)}>Open record <ChevronRight size={13}/></button></td></tr>)}</tbody></table></div></section>}

        {active==="Prescriptions"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Prescription history</div><div className="panel-sub">All issued prescriptions</div></div>{isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("medication")}><Plus size={14}/> Add medication</button>}</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Medication</th><th>Patient</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Date</th><th>Status</th><th>Document</th></tr></thead><tbody>{prescriptions.map(p=><tr key={p.id}><td>{p.medication_name}</td><td>{p.patients?.full_name||patients.find(x=>x.id===p.patient_id)?.full_name||p.patient_id}</td><td>{p.dosage||"—"}</td><td>{p.frequency||"—"}</td><td>{p.duration||"—"}</td><td>{dateLabel(p.created_at)}</td><td><Status value={p.status}/></td><td><button className="text-link" onClick={()=>openPrescriptionEmail(p)}>Email PDF</button></td></tr>)}{!prescriptions.length&&<tr><td colSpan={8}><div className="empty-state">No prescriptions have been issued.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Medication catalogue</h3><p>Doctor-managed reference list for prescriptions</p></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Medication</th><th>Generic / brand</th><th>Strength</th><th>Form</th><th>Route</th><th>Access</th></tr></thead><tbody>{medicationCatalog.map(m=><tr key={m.id}><td>{m.name}</td><td>{m.generic_name||m.brand_name||"—"}</td><td>{m.strength||"—"}</td><td>{m.dosage_form||"—"}</td><td>{m.route||"—"}</td><td>{isDoctor&&<button className="text-link" onClick={async()=>{try{await api("/api/medications","PATCH",{id:m.id,is_active:false});await refreshMedicationCatalog();notify("Medication removed from active catalogue.");}catch(e){notify(e instanceof Error?e.message:"Unable to update medication.");}}}>Deactivate</button>}</td></tr>)}{!medicationCatalog.length&&<tr><td colSpan={6}><div className="empty-state">The medication catalogue is empty. The doctor can add entries.</div></td></tr>}</tbody></table></div></section>}

        {active==="Staff & Access"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Staff accounts</div><div className="panel-sub">Doctor-managed invitations and role-based access</div></div>{isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("staff")}><UserPlus size={14}/> Invite staff</button>}</div>{!isPrimaryDoctor?<div className="record-empty-state">Staff administration is restricted to the primary doctor.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Access</th></tr></thead><tbody>{staffList.map(s=><tr key={s.id}><td>{s.full_name}{s.is_primary_doctor&&" · Primary doctor"}</td><td>{s.email}</td><td>{s.role.replaceAll("_"," ")}</td><td><Status value={s.is_active?"active":s.invitation_accepted_at?"inactive":"pending"}/></td><td>{!s.is_primary_doctor&&<div>{(s.is_active||s.invitation_accepted_at)&&<button className="text-link" onClick={async()=>{try{await api("/api/staff","PATCH",{staff_id:s.id,is_active:!s.is_active});await refreshStaff();notify(s.is_active?"Staff access deactivated.":"Staff access reactivated.");}catch(e){notify(e instanceof Error?e.message:"Unable to update access.");}}}>{s.is_active?"Deactivate":"Reactivate"}</button>}<button className="text-link" style={{color:"#b42318",marginLeft:12}} onClick={async()=>{const confirmed=window.confirm(`Permanently delete ${s.full_name} and revoke their account? This cannot be undone.`);if(!confirmed)return;try{await api("/api/staff","DELETE",{staff_id:s.id});await refreshStaff();notify("Staff account permanently deleted.");}catch(e){notify(e instanceof Error?e.message:"Unable to delete staff account.");}}}>Delete</button></div>}</td></tr>)}</tbody></table></div>}</section>}

        {active==="Settings"&&<><section className="panel"><div className="panel-head"><div><div className="panel-title">My profile</div><div className="panel-sub">Your staff account and profile photo</div></div></div><div className="patient-identity"><div className="avatar patient-avatar-large" style={{overflow:"hidden"}}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Staff profile" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:initials(staff?.full_name||"Staff")}</div><div className="patient-identity-copy"><h2>{staff?.full_name||"Staff member"}</h2><div className="patient-meta">{staff?.email} · {staff?.role?.replaceAll("_"," ")}</div><label className="btn btn-secondary" style={{display:"inline-flex",marginTop:12,cursor:profilePhotoBusy?"wait":"pointer"}}><Upload size={14}/>{profilePhotoBusy?"Uploading…":profilePhotoUrl?"Change profile photo":"Upload profile photo"}<input type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" disabled={profilePhotoBusy} onChange={e=>{uploadDoctorPhoto(e.target.files?.[0]??null);e.currentTarget.value="";}} style={{display:"none"}}/></label><div className="form-note" style={{marginTop:8}}>JPEG, PNG or WebP, maximum 5 MB.</div></div></div><div className="panel-actions" style={{display:"flex",justifyContent:"flex-end",marginTop:20}}><button className="btn btn-secondary" onClick={signOut}><LogOut size={14}/> Log out</button></div></section>{isPrimaryDoctor&&<><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Hospital website branding</div><div className="panel-sub">Upload the hospital logo used as the website favicon</div></div></div><div className="patient-identity"><div className="avatar patient-avatar-large" style={{overflow:"hidden",background:"#fff"}}>{hospitalLogoUrl?<img src={hospitalLogoUrl} alt="Hospital logo" style={{width:"100%",height:"100%",objectFit:"contain"}}/>:<HeartPulse size={24}/>}</div><div className="patient-identity-copy"><strong>Hospital favicon</strong><div className="form-note" style={{margin:"6px 0 10px"}}>PNG, JPEG, or WebP; square image recommended; maximum 5 MB.</div><label className="btn btn-secondary" style={{display:"inline-flex",cursor:hospitalLogoBusy?"wait":"pointer"}}><Upload size={14}/>{hospitalLogoBusy?"Uploading…":hospitalLogoUrl?"Change hospital logo":"Upload hospital logo"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={hospitalLogoBusy} onChange={e=>{uploadHospitalLogo(e.target.files?.[0]??null);e.currentTarget.value="";}} style={{display:"none"}}/></label></div></div></section><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Clinical note templates</div><div className="panel-sub">Reusable consultation structures</div></div><button className="btn btn-secondary" onClick={()=>openModal("template")}><Plus size={14}/> New template</button></div></section></>}{isDoctor&&<section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Questionnaire library</div><div className="panel-sub">Reusable symptom and screening assessments</div></div><div className="toolbar"><label className="btn btn-secondary" style={{cursor:questionnaireUploadBusy?"wait":"pointer"}}><Upload size={14}/>{questionnaireUploadBusy?"Uploading…":"Upload file"}<input type="file" accept=".json,.pdf,.docx,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={questionnaireUploadBusy} onChange={e=>{uploadQuestionnaireFile(e.target.files?.[0]??null);e.currentTarget.value="";}} style={{display:"none"}}/></label><button className="btn btn-primary" onClick={()=>openModal("questionnaire")}><Plus size={14}/> Create</button></div></div><p className="form-note">Upload interactive questionnaires as JSON, or attach a PDF/DOCX questionnaire document.</p><div className="activity-list">{questionnaires.map(q=><div className="activity-item" key={q.id}><div className="activity-icon"><ClipboardList size={14}/></div><div className="activity-copy"><strong>{q.title}</strong><div>{q.description|| (q.storage_key?"Uploaded questionnaire document":"Interactive questionnaire")}</div><div className="activity-time">{q.storage_key?<button className="text-link" onClick={()=>openQuestionnaireFile(q.id)}>Open / Download file</button>:"Interactive form"}</div></div></div>)}{!questionnaires.length&&<div className="record-empty-state">No questionnaires have been created or uploaded yet.</div>}</div></section>}{["doctor","receptionist"].includes(staff?.role||"")&&<section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Appointment notifications</div><div className="panel-sub">Desktop reminders and live countdowns for upcoming appointments</div></div><Status value={remindersEnabled?"active":"inactive"}/></div><p className="form-note">Reminders are delivered while Health Desk is open. Enable browser notifications to receive 24-hour, 1-hour and 15-minute alerts.</p><button className="btn btn-secondary" onClick={enableAppointmentReminders}><Bell size={14}/> {remindersEnabled?"Notifications enabled":"Enable appointment notifications"}</button></section>}</>}
      </div>
    </main>

    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><form className="modal" onSubmit={submitModal}>
      <div className="modal-head"><h2>{modal==="patient"?"Register patient":modal==="edit-patient"?"Edit patient details":modal==="appointment"?"Schedule appointment":modal==="edit-appointment"?"Reschedule appointment":modal==="encounter"?"New consultation":modal==="vitals"?"Record vital signs":modal==="prescription"?"New prescription":modal==="medication"?"Add medication to catalogue":modal==="referral-letter"?"Create referral letter":modal==="allergy"?"Record allergy":modal==="condition"?"Add clinical condition":modal==="family-history"?"Add family history":modal==="diagnosis"?"Add diagnosis":modal==="staff"?"Invite staff member":modal==="questionnaire"?"Create questionnaire":modal==="template"?"Create note template":modal==="laboratory"?"Upload laboratory result":modal==="document"?"Add patient document":modal==="questionnaire-response"?"Complete questionnaire":form.document_type==="prescription"?"Email prescription PDF":"Email medical record"}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={()=>setModal(null)}><X size={16}/></button></div>
      <div className="modal-body">
        {modal==="edit-patient"&&<div className="form-grid"><Field label="Patient full name" value={form.full_name||""} onChange={v=>setValue("full_name",v)} required/>{["doctor","records_staff"].includes(staff?.role||"")&&<Field label="Patient card number" value={form.card_number||selectedPatient?.card_number||""} onChange={v=>setValue("card_number",v)} required/>}<Field label="Date of birth" value={form.date_of_birth||""} onChange={v=>setValue("date_of_birth",v)} type="date"/><Field label="Gender" value={form.gender||""} onChange={v=>setValue("gender",v)} options={["Female","Male","Other","Prefer not to say"]}/><Field label="Phone" value={form.phone||""} onChange={v=>setValue("phone",v)}/><Field label="Email" value={form.email||""} onChange={v=>setValue("email",v)} type="email"/><Field label="Address" value={form.address||""} onChange={v=>setValue("address",v)}/><Field label="Occupation" value={form.occupation||""} onChange={v=>setValue("occupation",v)}/><Field label="Marital status" value={form.marital_status||""} onChange={v=>setValue("marital_status",v)} options={["","Single","Married","Divorced","Widowed","Other"]}/><Field label="Blood group" value={form.blood_group||""} onChange={v=>setValue("blood_group",v)} options={["","A+","A-","B+","B-","AB+","AB-","O+","O-","Unknown"]}/><Field label="Genotype" value={form.genotype||""} onChange={v=>setValue("genotype",v)} options={["","AA","AS","SS","AC","SC","Unknown"]}/><Field label="Insurance provider" value={form.insurance_provider||""} onChange={v=>setValue("insurance_provider",v)}/><Field label="Insurance number" value={form.insurance_number||""} onChange={v=>setValue("insurance_number",v)}/><Field label="Emergency contact name" value={form.emergency_contact_name||""} onChange={v=>setValue("emergency_contact_name",v)}/><Field label="Emergency contact relationship" value={form.emergency_contact_relationship||""} onChange={v=>setValue("emergency_contact_relationship",v)}/><Field label="Emergency contact phone" value={form.emergency_contact_phone||""} onChange={v=>setValue("emergency_contact_phone",v)}/><Field label="Record status" value={form.status||"active"} onChange={v=>setValue("status",v)} options={["active","archived"]}/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="patient"&&<div className="form-grid">
          <Field label="Registration type" value={form.category||"individual"} onChange={v=>setValue("category",v)} options={["individual","family"]}/>
          <Field label="Patient full name" value={form.full_name||""} onChange={v=>setValue("full_name",v)} required/>
          {form.category==="family"?<><Field label="Family base card number" value={form.family_base_card_number||""} onChange={v=>setValue("family_base_card_number",v)} required/><Field label="Member suffix" value={form.family_suffix||"a"} onChange={v=>setValue("family_suffix",v)} options={["a","b","c","d","e","f","g","h","i","j"]}/><Field label="Family relationship" value={form.family_relationship||"father"} onChange={v=>setValue("family_relationship",v)} options={["father","mother","son","daughter","child","guardian","other"]}/></>:<Field label="Physical patient card number" value={form.card_number||""} onChange={v=>setValue("card_number",v)} required/>}
          <Field label="Date of birth" value={form.date_of_birth||""} onChange={v=>setValue("date_of_birth",v)} type="date"/>
          <Field label="Gender" value={form.gender||"Female"} onChange={v=>setValue("gender",v)} options={["Female","Male","Other","Prefer not to say"]}/>
          <Field label="Phone number" value={form.phone||""} onChange={v=>setValue("phone",v)}/>
          <Field label="Email" value={form.email||""} onChange={v=>setValue("email",v)} type="email"/>
          <Field label="Blood group" value={form.blood_group||""} onChange={v=>setValue("blood_group",v)} options={["","A+","A-","B+","B-","AB+","AB-","O+","O-","Unknown"]}/>
          <Field label="Genotype" value={form.genotype||""} onChange={v=>setValue("genotype",v)} options={["","AA","AS","SS","AC","SC","Unknown"]}/>
          <Field label="Address" value={form.address||""} onChange={v=>setValue("address",v)}/>
          <Field label="Insurance provider" value={form.insurance_provider||""} onChange={v=>setValue("insurance_provider",v)}/>
          <Field label="Insurance number" value={form.insurance_number||""} onChange={v=>setValue("insurance_number",v)}/>
          <Field label="Emergency contact name" value={form.emergency_contact_name||""} onChange={v=>setValue("emergency_contact_name",v)}/>
          <Field label="Emergency contact relationship" value={form.emergency_contact_relationship||""} onChange={v=>setValue("emergency_contact_relationship",v)}/>
          <Field label="Emergency contact phone" value={form.emergency_contact_phone||""} onChange={v=>setValue("emergency_contact_phone",v)}/>
          <Area label="Registration notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/>
        </div>}
        {modal==="edit-appointment"&&<div className="form-grid"><div className="form-note full">Patient: {patients.find(p=>p.id===form.patient_id)?.full_name||"Selected patient"}</div><Field label="Appointment date and time" value={form.scheduled_at||""} onChange={v=>setValue("scheduled_at",v)} type="datetime-local" required/><Field label="Duration (minutes)" value={form.duration_minutes||"30"} onChange={v=>setValue("duration_minutes",v)} type="number"/><Field label="Reason for visit" value={form.reason||""} onChange={v=>setValue("reason",v)}/><Area label="Appointment notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="appointment"&&<div className="form-grid"><label className="form-field full"><span>Patient name *</span><input className="form-control" list="appointment-patient-options" required value={form.patient_name_query??patients.find(p=>p.id===(form.patient_id||selectedPatient?.id))?.full_name??""} onChange={e=>{const name=e.target.value;const match=patients.find(p=>p.full_name.toLowerCase()===name.trim().toLowerCase()||p.card_number.toLowerCase()===name.trim().toLowerCase());setForm(v=>({...v,patient_name_query:name,patient_id:match?.id||""}));}} placeholder="Type a patient name or card number to see suggestions"/><datalist id="appointment-patient-options">{patients.map(p=><option key={p.id} value={p.full_name}>{p.card_number}</option>)}</datalist><small className="rich-text-hint">Start typing a name or card number and choose a matching patient.</small></label><Field label="Appointment date and time" value={form.scheduled_at||localDateTime()} onChange={v=>setValue("scheduled_at",v)} type="datetime-local" required/><div className="form-note full"><strong>Appointment timetable for this date</strong><div className="appointment-form-timetable">{appointments.filter(a=>new Date(a.scheduled_at).toLocaleDateString("en-CA",{timeZone:"Africa/Lagos"})===(form.scheduled_at||localDateTime()).slice(0,10)).sort((a,b)=>a.scheduled_at.localeCompare(b.scheduled_at)).map(a=><div key={a.id}>{new Date(a.scheduled_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})} · {a.patients?.full_name||"Booked appointment"} · {a.duration_minutes} min</div>)}{!appointments.some(a=>new Date(a.scheduled_at).toLocaleDateString("en-CA",{timeZone:"Africa/Lagos"})===(form.scheduled_at||localDateTime()).slice(0,10))&&<span>No appointments booked for this date yet.</span>}</div></div><Field label="Duration (minutes)" value={form.duration_minutes||"30"} onChange={v=>setValue("duration_minutes",v)} type="number"/><Field label="Reason for visit" value={form.reason||""} onChange={v=>setValue("reason",v)}/><Area label="Appointment notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="encounter"&&<div className="form-grid">{noteTemplates.length>0&&<label className="form-field full"><span>Apply a clinical note template</span><select className="form-control" defaultValue="" onChange={e=>{const t=noteTemplates.find(x=>x.id===e.target.value);if(t){const d=t.content||{};setForm(v=>({...v,chief_complaint:d.chief_complaint||v.chief_complaint||"",history_of_present_illness:d.history||v.history_of_present_illness||"",examination_notes:d.examination||v.examination_notes||"",assessment:d.assessment||v.assessment||"",treatment_plan:d.plan||v.treatment_plan||""}));}}}><option value="">Choose a template</option>{noteTemplates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}<RichTextArea label="Presenting complaint" value={form.chief_complaint||""} onChange={v=>setValue("chief_complaint",v)}/><RichTextArea label="History of present illness" value={form.history_of_present_illness||""} onChange={v=>setValue("history_of_present_illness",v)}/><RichTextArea label="Review of systems" value={form.review_of_systems||""} onChange={v=>setValue("review_of_systems",v)}/><RichTextArea label="Physical examination" value={form.examination_notes||""} onChange={v=>setValue("examination_notes",v)}/><RichTextArea label="Assessment" value={form.assessment||""} onChange={v=>setValue("assessment",v)}/><Area label="Diagnosis" value={form.diagnosis||""} onChange={v=>setValue("diagnosis",v)}/><RichTextArea label="Treatment plan" value={form.treatment_plan||""} onChange={v=>setValue("treatment_plan",v)}/><Field label="Follow-up date" value={form.follow_up_date||""} onChange={v=>setValue("follow_up_date",v)} type="date"/></div>}
        {modal==="vitals"&&<div className="form-grid"><Field label="Height (cm)" value={form.height_cm||""} onChange={v=>setValue("height_cm",v)} type="number"/><Field label="Weight (kg)" value={form.weight_kg||""} onChange={v=>setValue("weight_kg",v)} type="number"/><Field label="Temperature (°C)" value={form.temperature_c||""} onChange={v=>setValue("temperature_c",v)} type="number"/><Field label="Systolic BP" value={form.systolic_bp||""} onChange={v=>setValue("systolic_bp",v)} type="number"/><Field label="Diastolic BP" value={form.diastolic_bp||""} onChange={v=>setValue("diastolic_bp",v)} type="number"/><Field label="Pulse (bpm)" value={form.pulse_bpm||""} onChange={v=>setValue("pulse_bpm",v)} type="number"/><Field label="Respiratory rate" value={form.respiratory_rate||""} onChange={v=>setValue("respiratory_rate",v)} type="number"/><Field label="Oxygen saturation (%)" value={form.oxygen_saturation||""} onChange={v=>setValue("oxygen_saturation",v)} type="number"/><Field label="Blood glucose" value={form.blood_glucose||""} onChange={v=>setValue("blood_glucose",v)} type="number"/><Area label="Measurement notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="prescription"&&<div className="form-grid"><label className="form-field full"><span>Patient *</span><select className="form-control" value={selectedPrescriptionPatient?.id||""} onChange={e=>setSelectedPrescriptionPatient(patients.find(p=>p.id===e.target.value)||null)} required><option value="">Choose the patient to prescribe to</option>{patients.filter(p=>!prescriptionPatientQuery.trim()||(p.full_name+" "+p.card_number).toLowerCase().includes(prescriptionPatientQuery.toLowerCase())).map(p=><option key={p.id} value={p.id}>{p.full_name} · {p.card_number}</option>)}</select><input className="form-control" value={prescriptionPatientQuery} onChange={e=>{setPrescriptionPatientQuery(e.target.value);setSelectedPrescriptionPatient(null);}} placeholder="Filter patients by name or card number"/><small className="rich-text-hint">Select a patient from the box above before entering the prescription.</small></label>{noteTemplates.some(t=>t.category==="prescription")&&<label className="form-field full"><span>Use a saved prescription template</span><select className="form-control" defaultValue="" onChange={event=>{const item=noteTemplates.find(t=>t.id===event.target.value);if(item){setForm(current=>({...current,...(item.content||{})}));}}}><option value="">Choose a saved prescription</option>{noteTemplates.filter(t=>t.category==="prescription").map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}{allergies.length>0&&<div className="notice full">Allergy records exist for this patient: {allergies.map(a=>a.allergen).join(", ")}. Check for contraindications before prescribing.</div>}<label className="form-field full"><span>Medication name *</span><input className="form-control" list="omololu-medication-suggestions" required value={form.medication_name||""} onChange={event=>{setValue("medication_name",event.target.value);const match=medicationCatalog.find(m=>(m.name+" "+(m.strength||"")).trim().toLowerCase()===event.target.value.trim().toLowerCase());setForm(current=>({...current,medication_catalog_id:match?.id||""}));}} placeholder="Start typing a drug or medicine name"/><datalist id="omololu-medication-suggestions">{Array.from(new Set([...medicationCatalog.map(item=>[item.name,item.strength].filter(Boolean).join(" ")),...prescriptions.map(item=>item.medication_name).filter(Boolean)])).map(name=><option key={name} value={name}/>)}</datalist><small className="rich-text-hint">Suggestions appear as you type. You can keep typing any medication name without selecting a dropdown item.</small></label><Field label="Dosage" value={form.dosage||""} onChange={v=>setValue("dosage",v)}/><Field label="Route" value={form.route||""} onChange={v=>setValue("route",v)} options={["","Oral","Topical","Intravenous","Intramuscular","Subcutaneous","Inhalation","Other"]}/><Field label="Frequency" value={form.frequency||""} onChange={v=>setValue("frequency",v)}/><Field label="Duration" value={form.duration||""} onChange={v=>setValue("duration",v)}/><Field label="Quantity" value={form.quantity||""} onChange={v=>setValue("quantity",v)}/><Field label="Refills" value={form.refills||"0"} onChange={v=>setValue("refills",v)} type="number"/><Area label="Instructions" value={form.instructions||""} onChange={v=>setValue("instructions",v)}/></div>}
        {modal==="medication"&&<div className="form-grid"><Field label="Medication name" value={form.name||""} onChange={v=>setValue("name",v)} required/><Field label="Generic name" value={form.generic_name||""} onChange={v=>setValue("generic_name",v)}/><Field label="Brand name" value={form.brand_name||""} onChange={v=>setValue("brand_name",v)}/><Field label="Strength" value={form.strength||""} onChange={v=>setValue("strength",v)} placeholder="e.g. 500 mg"/><Field label="Dosage form" value={form.dosage_form||""} onChange={v=>setValue("dosage_form",v)} options={["","Tablet","Capsule","Syrup","Suspension","Injection","Cream","Ointment","Drops","Inhaler","Other"]}/><Field label="Usual route" value={form.route||""} onChange={v=>setValue("route",v)} options={["","Oral","Topical","Intravenous","Intramuscular","Subcutaneous","Inhalation","Other"]}/><Area label="Catalogue notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="allergy"&&<div className="form-grid"><Field label="Allergen" value={form.allergen||""} onChange={v=>setValue("allergen",v)} required/><Field label="Reaction" value={form.reaction||""} onChange={v=>setValue("reaction",v)}/><Field label="Severity" value={form.severity||"unknown"} onChange={v=>setValue("severity",v)} options={["unknown","mild","moderate","severe"]}/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="condition"&&<div className="form-grid"><Field label="Condition" value={form.condition_name||""} onChange={v=>setValue("condition_name",v)} required/><Field label="Clinical code" value={form.code||""} onChange={v=>setValue("code",v)}/><Field label="Category" value={form.category||""} onChange={v=>setValue("category",v)}/><Field label="Onset date" value={form.onset_date||""} onChange={v=>setValue("onset_date",v)} type="date"/><Field label="Status" value={form.status||"active"} onChange={v=>setValue("status",v)} options={["active","resolved","inactive"]}/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="family-history"&&<div className="form-grid"><Field label="Relationship" value={form.relationship||"Father"} onChange={v=>setValue("relationship",v)} options={["Father","Mother","Sibling","Grandparent","Child","Aunt / Uncle","Other"]}/><Field label="Family member name" value={form.family_member_name||""} onChange={v=>setValue("family_member_name",v)}/><Field label="Condition / disease" value={form.condition_name||""} onChange={v=>setValue("condition_name",v)} required/><Field label="Age at diagnosis" value={form.age_at_diagnosis||""} onChange={v=>setValue("age_at_diagnosis",v)} type="number"/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="diagnosis"&&<div className="form-grid"><Field label="Diagnosis" value={form.diagnosis_name||""} onChange={v=>setValue("diagnosis_name",v)} required/>{diagnosisSuggestions.length>0&&<div className="diagnosis-suggestions full">{diagnosisSuggestions.map(d=><button type="button" key={d.id} onClick={()=>{setForm(v=>({...v,diagnosis_name:d.name,code:d.code||""}));setDiagnosisSuggestions([]);}}><strong>{d.name}</strong><small>{d.code} · {d.category}</small></button>)}</div>}<Field label="Diagnosis code" value={form.code||""} onChange={v=>setValue("code",v)}/><Field label="Primary diagnosis" value={form.is_primary||"false"} onChange={v=>setValue("is_primary",v)} options={["false","true"]}/><Area label="Clinical notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {(modal==="referral-letter"||modal==="approval-referral")&&<div className="form-grid">{noteTemplates.some(t=>t.category==="referral")&&<label className="form-field full"><span>Use a saved referral template</span><select className="form-control" defaultValue="" onChange={event=>{const item=noteTemplates.find(t=>t.id===event.target.value);if(item)setForm(current=>({...current,...(item.content||{})}));}}><option value="">Choose a referral template</option>{noteTemplates.filter(t=>t.category==="referral").map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}<Field label="Receiving facility" value={form.facility||""} onChange={v=>setValue("facility",v)} required/><Field label="Attention / clinician" value={form.recipient||""} onChange={v=>setValue("recipient",v)}/><Field label="Urgency" value={form.urgency||"routine"} onChange={v=>setValue("urgency",v)} options={["routine","urgent","emergency"]}/><Field label="Working diagnosis" value={form.diagnosis||""} onChange={v=>setValue("diagnosis",v)}/><Area label="Reason for referral" value={form.reason||""} onChange={v=>setValue("reason",v)} placeholder="Explain why the patient is being referred" /><Area label="Relevant clinical summary" value={form.summary||""} onChange={v=>setValue("summary",v)} placeholder="Include relevant history, findings, investigations and treatment so far" /></div>}
        {modal==="email"&&<div className="form-grid"><Field label="Recipient email address" value={form.recipient_email||""} onChange={v=>setValue("recipient_email",v)} type="email" required/><Field label="Email subject" value={form.email_subject||""} onChange={v=>setValue("email_subject",v)} required/><Area label="Message" value={form.email_message||""} onChange={v=>setValue("email_message",v)}/><div className="form-note full"><strong>Attachment:</strong> {form.document_type==="prescription"?"Selected prescription PDF":"Patient medical record PDF plus a ZIP of approved laboratory reports, when available"}<br/>The recipient is automatically filled from the patient&apos;s saved profile email. You can edit it, but for privacy it must match the email saved in the patient profile. If no email is shown, update the patient profile first. The PDF is generated and attached automatically.</div></div>}
        {modal==="staff"&&<div className="form-grid"><Field label="Full name" value={form.full_name||""} onChange={v=>setValue("full_name",v)} required/><Field label="Email address" value={form.email||""} onChange={v=>setValue("email",v)} type="email" required/><Field label="Role" value={form.role||"records_staff"} onChange={v=>setValue("role",v)} options={["records_staff","laboratory_staff","receptionist","nurse","doctor","pharmacy_staff"]}/><p className="form-note full">The staff member will receive an invitation through the configured Supabase Auth email service.</p></div>}
        {modal==="questionnaire-response"&&<div className="form-grid"><Field label="Questionnaire" value={form.questionnaire_id||""} onChange={v=>setValue("questionnaire_id",v)} options={questionnaires.map(q=>q.id)}/>{(questionnaires.find(q=>q.id===form.questionnaire_id)?.schema??[]).map((question:{id:string;label:string;required?:boolean})=><Field key={question.id} label={question.label} value={form["answer_"+question.id]||""} onChange={v=>setValue("answer_"+question.id,v)} required={Boolean(question.required)}/>)}<Field label="Overall severity" value={form.severity||"Not assessed"} onChange={v=>setValue("severity",v)} options={["Not assessed","Mild","Moderate","Severe"]}/></div>}
        {modal==="questionnaire"&&<div className="form-grid"><Field label="Questionnaire title" value={form.title||""} onChange={v=>setValue("title",v)} required/><Field label="Description" value={form.description||""} onChange={v=>setValue("description",v)}/><Area label="Questions (one per line)" value={form.questions||""} onChange={v=>setValue("questions",v)} placeholder={"Describe your symptoms\nWhen did they begin?\nHow severe are they?"}/></div>}
        {modal==="template"&&<div className="form-grid"><Field label="Template name" value={form.name||""} onChange={v=>setValue("name",v)} required/><Field label="Category" value={form.category||"consultation"} onChange={v=>setValue("category",v)} options={["consultation","follow_up","review","discharge","referral","prescription"]}/>{form.category==="prescription"?<><Field label="Medication name" value={form.medication_name||""} onChange={v=>setValue("medication_name",v)}/><Field label="Dosage" value={form.dosage||""} onChange={v=>setValue("dosage",v)}/><Field label="Route" value={form.route||""} onChange={v=>setValue("route",v)}/><Field label="Frequency" value={form.frequency||""} onChange={v=>setValue("frequency",v)}/><Field label="Duration" value={form.duration||""} onChange={v=>setValue("duration",v)}/><Field label="Quantity" value={form.quantity||""} onChange={v=>setValue("quantity",v)}/><Field label="Refills" value={form.refills||"0"} onChange={v=>setValue("refills",v)}/><Area label="Instructions" value={form.instructions||""} onChange={v=>setValue("instructions",v)}/></>:form.category==="referral"?<><Field label="Receiving facility" value={form.facility||""} onChange={v=>setValue("facility",v)}/><Field label="Attention / clinician" value={form.recipient||""} onChange={v=>setValue("recipient",v)}/><Field label="Working diagnosis" value={form.diagnosis||""} onChange={v=>setValue("diagnosis",v)}/><Area label="Reason for referral" value={form.reason||""} onChange={v=>setValue("reason",v)}/><Area label="Clinical summary" value={form.summary||""} onChange={v=>setValue("summary",v)}/></>:<><RichTextArea label="Presenting complaint prompt" value={form.chief_complaint||""} onChange={v=>setValue("chief_complaint",v)}/><RichTextArea label="History prompt" value={form.history||""} onChange={v=>setValue("history",v)}/><RichTextArea label="Examination prompt" value={form.examination||""} onChange={v=>setValue("examination",v)}/><RichTextArea label="Assessment prompt" value={form.assessment||""} onChange={v=>setValue("assessment",v)}/><RichTextArea label="Treatment plan prompt" value={form.plan||""} onChange={v=>setValue("plan",v)}/></>}</div>}
        {(modal==="laboratory"||modal==="document")&&<div className="form-grid">{modal==="laboratory"?<><Field label="Test name" value={form.test_name||""} onChange={v=>setValue("test_name",v)} required/><Field label="Category" value={form.category||""} onChange={v=>setValue("category",v)}/><Field label="Laboratory name" value={form.laboratory_name||""} onChange={v=>setValue("laboratory_name",v)}/><Field label="Result date" value={form.result_date||localDateString()} onChange={v=>setValue("result_date",v)} type="date"/></>:<><Field label="Document category" value={form.document_type||"General"} onChange={v=>setValue("document_type",v)} options={["General","Referral","Discharge summary","Imaging","Consent","Medical report","Other"]}/><Field label="Description" value={form.description||""} onChange={v=>setValue("description",v)}/></>}<label className="form-field full"><span>{modal==="laboratory"?"Select PDF laboratory report (max 15 MB)":"Select PDF, PNG or JPEG (max 15 MB)"}</span><input className="form-control" type="file" accept={modal==="laboratory"?".pdf,application/pdf":".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"} onChange={e=>setFile(e.target.files?.[0]??null)} required/></label><p className="form-note full">The file is uploaded to private storage and is accessible only after staff authorization.</p></div>}
      </div>
      <div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={()=>setModal(null)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy?"Sending…":modal==="laboratory"||modal==="document"?"Upload securely":modal==="email"?"Send email":modal==="referral-letter"?"Save & Download PDF":modal==="approval-referral"?"Approve & Download PDF":"Save"}</button></div>
    </form></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}
