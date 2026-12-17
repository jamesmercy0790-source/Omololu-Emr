"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, CalendarDays, Check, FileCheck,
  ChevronRight, ClipboardList, Clock3, FileText, FlaskConical, FolderHeart,
  HeartPulse, LayoutDashboard, LogOut, Mail, Menu, Pencil, Plus, Printer, Search, Settings2,
  ShieldCheck, Upload, UserCog, UserPlus, Users, X
} from "lucide-react";

type Staff = { id:string; full_name:string; email:string; role:string; is_active:boolean; is_primary_doctor?:boolean; phone?:string|null; qualifications?:string|null; signature?:string|null; invitation_accepted_at?:string|null };
type Patient = {
  id:string; card_number:string; category:"individual"|"family"; family_group_id:string|null;
  family_suffix:string|null; family_relationship:string|null; full_name:string; date_of_birth:string|null;
  gender:string|null; phone:string|null; email:string|null; address:string|null; occupation:string|null; marital_status:string|null; blood_group:string|null;
  genotype:string|null; insurance_provider:string|null; insurance_number:string|null;
  emergency_contact_name:string|null; emergency_contact_relationship:string|null; emergency_contact_phone:string|null;
  notes:string|null; status:string; created_at:string; updated_at:string;
};
type Appointment = { id:string; patient_id:string; scheduled_at:string; duration_minutes:number; reason:string|null; status:string; notes:string|null; patients?:{id:string;card_number:string;full_name:string;phone:string|null} };
type Encounter = { id:string; patient_id:string; encounter_date:string; chief_complaint:string|null; history_of_present_illness:string|null; review_of_systems:Record<string,unknown>; examination_notes:string|null; assessment:string|null; diagnosis:string|null; treatment_plan:string|null; follow_up_date:string|null; status:string; signed_at:string|null; amendment_reason?:string|null; encounter_diagnoses?:Array<{id:string;diagnosis_name:string;code:string|null;is_primary:boolean}> };
type Vital = { id:string; patient_id:string; measured_at:string; height_cm:number|null; weight_kg:number|null; bmi:number|null; temperature_c:number|null; systolic_bp:number|null; diastolic_bp:number|null; pulse_bpm:number|null; respiratory_rate:number|null; oxygen_saturation:number|null; blood_glucose:number|null; notes:string|null };
// API records are intentionally dynamic because each clinical endpoint returns a different row shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RecordItem = Record<string, any>;
type ModalKind = "patient"|"edit-patient"|"edit-encounter"|"edit-prescription"|"appointment"|"edit-appointment"|"encounter"|"vitals"|"prescription"|"allergy"|"condition"|"family-history"|"diagnosis"|"staff"|"questionnaire"|"template"|"laboratory"|"document"|"email"|"questionnaire-response"|"medication"|"referral-letter"|null;
type TabName = "Summary"|"Consultations"|"Diagnoses"|"Medication"|"Laboratory"|"Documents"|"Family"|"Questionnaires";

const roleSections:Record<string,string[]> = {
  doctor:["Overview","Patients","Appointments","Laboratory","Medical Records","Prescriptions","Staff & Access","Approval & Review","Audit History","Settings"],
  associate_doctor:["Patients","Appointments","Laboratory","Medical Records","Prescriptions","Approval & Review","Settings"],
  pharmacy_staff:["Patients","Prescriptions","Settings"],
  nurse:["Patients","Medical Records","Settings"],
  records_staff:["Patients","Medical Records","Settings"],
  laboratory_staff:["Patients","Laboratory","Settings"],
  receptionist:["Patients","Appointments","Settings"],
};
const patientTabsByRole:Record<string,TabName[]> = {
  doctor:["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family","Questionnaires"],
  associate_doctor:["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family","Questionnaires"],
  pharmacy_staff:["Summary","Medication"],
  nurse:["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family","Questionnaires"],
  records_staff:["Summary","Medication","Laboratory","Documents"],
  laboratory_staff:["Laboratory","Documents"],
  receptionist:["Summary"],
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
  if (response.status === 401) {
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.location.replace("/login?session=expired");
    }
    throw new Error("Your session expired. Sign in again to continue.");
  }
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
function hospitalDateTimeToUtcIso(value:string) {
  const [datePart,timePart]=value.split("T");
  if(!datePart||!timePart)throw new Error("Enter a valid appointment date and time.");
  const [year,month,day]=datePart.split("-").map(Number);
  const [hour,minute]=timePart.split(":").map(Number);
  if(![year,month,day,hour,minute].every(Number.isFinite))throw new Error("Enter a valid appointment date and time.");
  const wallTimeUtc=Date.UTC(year,month-1,day,hour,minute);
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(wallTimeUtc));
  const p=Object.fromEntries(parts.map(part=>[part.type,part.value])) as Record<string,string>;
  const zonedAsUtc=Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute));
  return new Date(wallTimeUtc-(zonedAsUtc-wallTimeUtc)).toISOString();
}
function initials(name:string) { return name.split(" ").filter(Boolean).slice(0,2).map(x=>x[0]).join("").toUpperCase() || "PT"; }
function ageOf(dob:string|null) { if(!dob)return "—"; const d=new Date(dob+"T00:00:00Z"); if(Number.isNaN(d.getTime()))return "—"; const today=hospitalDateParts(); let age=Number(today.year)-d.getUTCFullYear(); const month=Number(today.month)-d.getUTCMonth()-1; if(month<0||(month===0&&Number(today.day)<d.getUTCDate()))age--; return String(age); }
function dateLabel(value?:string|null) { return value ? new Date(value).toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Lagos"}) : "—"; }
function dateTimeLabel(value?:string|null) { return value ? new Date(value).toLocaleString("en-NG",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos",timeZoneName:"short"}) : "—"; }
function relativeAppointmentTime(value:string,now:number){const minutes=Math.max(0,Math.floor((new Date(value).getTime()-now)/60000));if(minutes===0)return "Appointment time reached";const days=Math.floor(minutes/1440),hours=Math.floor((minutes%1440)/60),remaining=minutes%60;if(days)return `In ${days}d ${hours}h`;if(hours)return `In ${hours}h ${remaining}m`;return `In ${remaining}m`;}
function hospitalDateString(value:Date){const p=hospitalDateParts(value);return p.year+"-"+p.month+"-"+p.day;}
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
  if(/<\/?(?:b|strong|u|i|em|p|div|br|ul|ol|li)\b/i.test(value)){const safe=value.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi,"").replace(/<(?!\/?(?:b|strong|u|i|em|p|div|br|ul|ol|li)\b)[^>]*>/gi,"").replace(/<(b|strong|u|i|em|p|div|br|ul|ol|li)\b[^>]*>/gi,"<$1>");return <div className="rich-note" dangerouslySetInnerHTML={{__html:safe}}/>;}
  return <div className="rich-note">{value.split(/\r?\n/).map((line,index)=>{
    if(!line.trim())return <div key={index} className="rich-note-spacer"/>;
    if(line.startsWith("## "))return <h4 key={index}><InlineNote text={line.slice(3)}/></h4>;
    if(/^[-*]\s+/.test(line))return <div key={index} className="rich-note-bullet"><span>•</span><InlineNote text={line.replace(/^[-*]\s+/,"")}/></div>;
    return <p key={index}><InlineNote text={line}/></p>;
  })}</div>;
}
function LetterheadEditor({value,onChange}:{value:string;onChange:(html:string)=>void}){
 const editor=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(editor.current&&editor.current.innerHTML!==value)editor.current.innerHTML=value;},[value]);
 function command(name:string){const node=editor.current;if(!node)return;node.focus();document.execCommand(name,false);onChange(node.innerHTML);}
 function keyDown(event:React.KeyboardEvent<HTMLDivElement>){
  if(event.key==="Tab"){event.preventDefault();document.execCommand("insertText",false,"    ");onChange(event.currentTarget.innerHTML);}
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="b"){event.preventDefault();document.execCommand("bold",false);onChange(event.currentTarget.innerHTML);}
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="u"){event.preventDefault();document.execCommand("underline",false);onChange(event.currentTarget.innerHTML);}
 }
 return <div className="official-letter-editor">
  <div className="official-letter-toolbar" role="toolbar" aria-label="Letter formatting">
   <button type="button" title="Bold (Ctrl+B)" onMouseDown={e=>e.preventDefault()} onClick={()=>command("bold")}><strong>B</strong></button>
   <button type="button" title="Italic" onMouseDown={e=>e.preventDefault()} onClick={()=>command("italic")}><em>I</em></button>
   <button type="button" title="Underline (Ctrl+U)" onMouseDown={e=>e.preventDefault()} onClick={()=>command("underline")}><u>U</u></button>
   <span>Type your referral letter here. Tab indents · Ctrl+B bold · Ctrl+U underline.</span>
  </div>
  <div className="official-letter-page" dir="ltr">
   <div ref={editor} className="official-letter-writing" contentEditable suppressContentEditableWarning role="textbox" aria-label="Referral letter writing area" aria-multiline="true" spellCheck onInput={e=>onChange(e.currentTarget.innerHTML)} onKeyDown={keyDown}/>
  </div>
 </div>;
}
export default function HealthDesk() {
  const router=useRouter();
  const prescriptionEditorRef=useRef<HTMLDivElement>(null);
  const [active,setActive]=useState("Overview");
  const [workspaceReady,setWorkspaceReady]=useState(false);
  const [staff,setStaff]=useState<Staff|null>(null);
  const [profileDetails,setProfileDetails]=useState({full_name:"",phone:"",qualifications:"",signature:""});
  const [profileBusy,setProfileBusy]=useState(false);
  const [passwordDetails,setPasswordDetails]=useState({current:"",next:"",confirm:""});
  const [passwordBusy,setPasswordBusy]=useState(false);
  const [profilePhotoUrl,setProfilePhotoUrl]=useState<string|null>(null);
  const [profilePhotoBusy,setProfilePhotoBusy]=useState(false);
  const [hospitalLogoUrl,setHospitalLogoUrl]=useState<string|null>(null);
  const [hospitalLogoBusy,setHospitalLogoBusy]=useState(false);
  const patientTabsReady=useRef(false);
  const loadPatientRecordsRef=useRef<(patient:Patient)=>Promise<void>>(async()=>{});  const [patients,setPatients]=useState<Patient[]>([]);
  const [appointments,setAppointments]=useState<Appointment[]>([]);
  const [prescriptions,setPrescriptions]=useState<RecordItem[]>([]);
  const [medicationCatalog,setMedicationCatalog]=useState<RecordItem[]>([]);
  const [medicationCatalogLoading,setMedicationCatalogLoading]=useState(false);
  const [patientPrescriptions,setPatientPrescriptions]=useState<RecordItem[]>([]);
  const [staffList,setStaffList]=useState<Staff[]>([]);
  const [reviewQueue,setReviewQueue]=useState<{laboratory:RecordItem[];documents:RecordItem[];encounters:RecordItem[]}>({laboratory:[],documents:[],encounters:[]});
  const [cardRequests,setCardRequests]=useState<RecordItem[]>([]);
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
  const [appointmentSuggestionsOpen,setAppointmentSuggestionsOpen]=useState(false);
  const [clockNow,setClockNow]=useState(0);
  const notifiedAppointments=useRef<Set<string>>(new Set());
  const [approvalRequests,setApprovalRequests]=useState<RecordItem[]>([]);
  const [checkedApproval,setCheckedApproval]=useState<RecordItem|null>(null);
  const [calendarMode,setCalendarMode]=useState<"day"|"week">("day");

  useEffect(()=>{const editor=prescriptionEditorRef.current;if(modal==="prescription"&&editor&&editor.innerHTML!==form.instructions){editor.innerHTML=form.instructions||"";}},[modal,form.instructions]);
  const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(""),3500);};
  useEffect(()=>{const initial=window.setTimeout(()=>setClockNow(Date.now()),0);const timer=window.setInterval(()=>setClockNow(Date.now()),15000);return()=>{window.clearTimeout(initial);window.clearInterval(timer);};},[]);
  useEffect(()=>{
    if(clockNow===0)return;
    for(const item of appointments){
      if(!["scheduled","confirmed"].includes(item.status))continue;
      const remainingMs=new Date(item.scheduled_at).getTime()-clockNow;
      if(remainingMs<=0)continue;
      for(const minutesBefore of [5,3]){
        const reminderKey=item.id+":"+minutesBefore;
        const thresholdMs=minutesBefore*60*1000;
        if(remainingMs>thresholdMs||remainingMs<=thresholdMs-30000||notifiedAppointments.current.has(reminderKey))continue;
        notifiedAppointments.current.add(reminderKey);
        const patientName=item.patients?.full_name||"Patient";
        if("Notification" in window&&Notification.permission==="granted"){
          new Notification("Omololu Hospital · Appointment in "+minutesBefore+" minutes",{body:patientName+" · "+new Date(item.scheduled_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"}),tag:"appointment-"+item.id+"-"+minutesBefore});
        }
        const sound=new Audio("/sounds/appointment-notification.wav");sound.volume=0.8;
        void sound.play().catch(()=>notify("Appointment alert is due, but the browser blocked the sound. Enable appointment alerts and keep this tab open."));
      }
    }
  },[appointments,clockNow]);
  async function enableAppointmentNotifications(){
    if(!("Notification" in window)){notify("This browser does not support desktop notifications. Keep the EMR open to hear appointment sounds.");return;}
    try{const permission=await Notification.requestPermission();if(permission==="granted"){const sound=new Audio("/sounds/appointment-notification.wav");sound.volume=0;try{await sound.play();sound.pause();sound.currentTime=0;}catch{}notify("Appointment notifications and reminder sounds are enabled.");}else notify(permission==="denied"?"Notifications are blocked. Allow them in your browser's site settings.":"Please allow notifications to receive appointment reminders.");}
    catch{notify("Unable to request notification permission in this browser.");}
  }
  const setValue=(key:string,value:string)=>{setForm(current=>({...current,[key]:value}));if(key==="diagnosis_name"){if(value.trim().length>1)api("/api/diagnoses?q="+encodeURIComponent(value)).then(r=>setDiagnosisSuggestions(r.diagnoses??[])).catch(()=>setDiagnosisSuggestions([]));else setDiagnosisSuggestions([]);}};
  const refreshPatients=useCallback(async()=>{const r=await api("/api/patients?limit=200");setPatients(r.patients??[]);},[]);
  async function refreshAppointments(date=appointmentDate,mode=calendarMode){const [year,month,day]=date.split("-").map(Number);const endDate=new Date(Date.UTC(year,month-1,day+(mode==="week"?7:1)));const endParts=endDate.toISOString().slice(0,10);const startIso=hospitalDateTimeToUtcIso(date+"T00:00");const endIso=hospitalDateTimeToUtcIso(endParts+"T00:00");const r=await api("/api/appointments?from="+encodeURIComponent(startIso)+"&to="+encodeURIComponent(endIso));setAppointments(r.appointments??[]);}
  function changeAppointmentDate(date:string){setAppointmentDate(date);refreshAppointments(date,calendarMode).catch(()=>notify("Unable to load appointments for this date."));}
  function changeCalendarMode(mode:"day"|"week"){setCalendarMode(mode);refreshAppointments(appointmentDate,mode).catch(()=>notify("Unable to load the selected calendar view."));}
  useEffect(()=>{const poll=window.setInterval(()=>{refreshAppointments(appointmentDate,calendarMode).catch(()=>{});},30000);return()=>window.clearInterval(poll);},[appointmentDate,calendarMode]);
  const refreshOverview=useCallback(async()=>{const r=await api("/api/overview");setCounts(r.counts);},[]);
  const refreshPrescriptions=useCallback(async()=>{const r=await api("/api/prescriptions");setPrescriptions(r.prescriptions??[]);},[]);
  const refreshMedicationCatalog=useCallback(async()=>{setMedicationCatalogLoading(true);try{const r=await api("/api/medications");setMedicationCatalog(r.medications??[]);}finally{setMedicationCatalogLoading(false);}},[]);
  const refreshStaff=useCallback(async()=>{if(!staff?.is_primary_doctor)return;const r=await api("/api/staff");setStaffList(r.staff??[]);},[staff?.role,staff?.is_primary_doctor]);
  const refreshReviews=useCallback(async()=>{if(staff?.role!=="doctor")return;const r=await api("/api/reviews");setReviewQueue({laboratory:r.laboratory??[],documents:r.documents??[],encounters:r.encounters??[]});},[staff?.role]);

  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      try {
        const me=await api("/api/me");
        const role=String(me.staff?.role||"");
        const allowed=roleSections[role]??[];
        const [p,summary,a,rx]=await Promise.all([
          api("/api/patients?limit=200"),
          role==="doctor"&&me.staff?.is_primary_doctor?api("/api/overview"):Promise.resolve({counts:{patients:0,upcoming_appointments:0,laboratory_results:0,consultations:0}}),
          ["doctor","associate_doctor","receptionist"].includes(role)?api("/api/appointments"):Promise.resolve({appointments:[]}),
          ["doctor","associate_doctor","pharmacy_staff"].includes(role)?api("/api/prescriptions"):Promise.resolve({prescriptions:[]})
        ]);
        if(cancelled)return;
        setStaff(me.staff);setProfileDetails({full_name:me.staff.full_name||"",phone:me.staff.phone||"",qualifications:me.staff.qualifications||"",signature:me.staff.signature||""});setPatients(p.patients??[]);setCounts(summary.counts);setAppointments(a.appointments??[]);setPrescriptions(rx.prescriptions??[]);
        try {
          const saved=JSON.parse(localStorage.getItem("omololu-open-patient-tabs")||"{}") as {ids?:string[];selectedId?:string};
          const savedSection=new URLSearchParams(window.location.search).get("section")||localStorage.getItem("omololu-active-section");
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
  useEffect(()=>{if(patientTabsReady.current){localStorage.setItem("omololu-active-section",active);const url=new URL(window.location.href);url.searchParams.set("section",active);window.history.replaceState({}, "", url.toString());}},[active]);
  useEffect(()=>{const onPopState=()=>{const section=new URLSearchParams(window.location.search).get("section");const allowed=roleSections[staff?.role||""]??[];if(section&&allowed.includes(section)){setSelectedPatient(null);setActive(section);}};window.addEventListener("popstate",onPopState);return()=>window.removeEventListener("popstate",onPopState);},[staff?.role]);
  useEffect(()=>{if(active==="Audit History"&&staff?.role==="doctor")api("/api/audit").then(r=>setAudit(r.events??[])).catch(e=>notify(e.message));if(active==="Staff & Access"&&staff?.role==="doctor")api("/api/staff").then(r=>setStaffList(r.staff??[])).catch(e=>notify(e.message));if(active==="Approval & Review"&&(staff?.is_primary_doctor||staff?.role==="associate_doctor"))api("/api/approval-requests").then(r=>setApprovalRequests(r.requests??[])).catch(e=>notify(e.message));if(active==="Approval & Review"&&staff?.is_primary_doctor){api("/api/reviews").then(r=>setReviewQueue({laboratory:r.laboratory??[],documents:r.documents??[],encounters:r.encounters??[]})).catch(e=>notify(e.message));api("/api/patient-card-requests").then(r=>setCardRequests(r.requests??[])).catch(e=>notify(e.message));}},[active,staff]);
  useEffect(()=>{if(staff?.id){api("/api/profile/photo").then(r=>setProfilePhotoUrl(r.url??null)).catch(()=>setProfilePhotoUrl(null));}if(staff?.role==="doctor"){api("/api/hospital/logo").then(r=>setHospitalLogoUrl(r.url??null)).catch(()=>setHospitalLogoUrl(null));}},[staff?.id,staff?.role]);
  async function uploadHospitalLogo(selected:File|null){
    if(!selected)return;const payload=new FormData();payload.set("logo",selected);setHospitalLogoBusy(true);
    try{const response=await fetch("/api/hospital/logo",{method:"POST",body:payload,cache:"no-store"});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||"Hospital logo upload failed.");setHospitalLogoUrl(result.url??null);notify("Hospital logo saved. The website favicon will update shortly.");}
    catch(error){notify(error instanceof Error?error.message:"Hospital logo upload failed.");}finally{setHospitalLogoBusy(false);}
  }

  async function uploadDoctorPhoto(selected:File|null){
    if(!selected)return;
    const payload=new FormData();payload.set("photo",selected);setProfilePhotoBusy(true);
    try{const response=await fetch("/api/profile/photo",{method:"POST",body:payload,cache:"no-store"});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||"Profile photo upload failed.");setProfilePhotoUrl(result.url??null);notify("Profile photo updated.");}
    catch(error){notify(error instanceof Error?error.message:"Profile photo upload failed.");}
    finally{setProfilePhotoBusy(false);}
  }

  async function uploadQuestionnaireTemplate(selected:File|null){
    if(!selected)return;
    try{
      if(selected.size>1024*1024)throw new Error("Questionnaire file must be 1 MB or smaller.");
      const parsed=JSON.parse(await selected.text()) as Record<string,unknown>;
      if(typeof parsed.title!=="string"||!Array.isArray(parsed.schema)||parsed.schema.length<1||parsed.schema.length>100)throw new Error("Upload a JSON file containing a title and a schema array of questions.");
      await api("/api/questionnaires","POST",{title:parsed.title,description:typeof parsed.description==="string"?parsed.description:"",schema:parsed.schema});
      const refreshed=await api("/api/questionnaires");setQuestionnaires(refreshed.questionnaires??[]);notify("Questionnaire uploaded successfully.");
    }catch(error){notify(error instanceof Error?error.message:"Unable to upload questionnaire.");}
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
    const prefix=selectedPatient.card_number.replace(/[a-z]$/i,"");    return patients.filter(p=>p.category==="family"&&p.card_number.replace(/[a-z]$/i,"")===prefix);
  },[patients,selectedPatient]);

  function canUseModal(kind:ModalKind):boolean {
    const role=staff?.role;
    if(role==="doctor") return true;
    const permissions:Record<string,ModalKind[]> = {
      nurse:["encounter","edit-encounter","vitals","allergy","condition","family-history","diagnosis","questionnaire-response","document"],
      associate_doctor:["encounter","prescription","referral-letter","questionnaire"],
      pharmacy_staff:[],
      records_staff:["patient","edit-patient","appointment","document","email"],
      laboratory_staff:["laboratory","document"],
      receptionist:["patient","edit-patient","appointment"],
    };
    if(role==="doctor"&&kind==="edit-prescription")return true;
    return Boolean(role && permissions[role]?.includes(kind));
  }
  function openModal(kind:ModalKind){
    if(!canUseModal(kind)){notify("You do not have permission to perform this action.");return;}
    setDiagnosisSuggestions([]);
    if(kind==="prescription"){setSelectedPrescriptionPatient(selectedPatient);setPrescriptionPatientQuery("");refreshMedicationCatalog().catch(()=>{});api("/api/note-templates").then(r=>setNoteTemplates(r.templates??[])).catch(()=>{});}
    if(kind==="referral-letter")api("/api/note-templates").then(r=>setNoteTemplates(r.templates??[])).catch(()=>{});
    const base:Record<string,string>={patient_id:selectedPatient?.id??"",recipient_email:selectedPatient?.email??"",questionnaire_id:questionnaires[0]?.id??"",category:"individual",gender:"Female",date_of_birth:"",family_suffix:"a",family_relationship:"father",scheduled_at:localDateTime(),duration_minutes:"30",severity:"unknown",status:"active",refills:"0",role:"records_staff",result_date:localDateString(),document_type:"General",relationship:"Father",urgency:"routine",letter_html:"<p>Dear Colleague,</p><p>Thank you for seeing this patient. I would be grateful for your assessment and further management.</p><p><strong>Reason for referral</strong></p><p></p><p><strong>Relevant clinical summary</strong></p><p></p><p>Yours faithfully,</p>"};
    if(kind==="medication")Object.assign(base,{name:"",generic_name:"",brand_name:"",strength:"",dosage_form:"",route:"",notes:""});
    if(kind==="email")Object.assign(base,{document_type:"medical_record",include_laboratory_zip:"true",email_subject:selectedPatient?"Confidential medical record — "+selectedPatient.full_name:"Confidential medical record",email_message:"Please find the requested confidential medical document attached. If you are not the intended recipient, please notify the hospital and delete this email."});
    if(kind==="edit-patient"&&selectedPatient){Object.assign(base,{full_name:selectedPatient.full_name,date_of_birth:selectedPatient.date_of_birth||"",gender:selectedPatient.gender||"",phone:selectedPatient.phone||"",email:selectedPatient.email||"",address:selectedPatient.address||"",occupation:selectedPatient.occupation||"",marital_status:selectedPatient.marital_status||"",blood_group:selectedPatient.blood_group||"",genotype:selectedPatient.genotype||"",insurance_provider:selectedPatient.insurance_provider||"",insurance_number:selectedPatient.insurance_number||"",emergency_contact_name:selectedPatient.emergency_contact_name||"",emergency_contact_relationship:selectedPatient.emergency_contact_relationship||"",emergency_contact_phone:selectedPatient.emergency_contact_phone||"",notes:selectedPatient.notes||"",status:selectedPatient.status});}
    setForm(base);setFile(null);setModal(kind);
  }
  function openReferralEditor(document:RecordItem){
    if(!isDoctor||document.document_type!=="Referral Letter"){notify("Only the primary doctor can edit an existing referral letter.");return;}
    const metadata=document.metadata&&typeof document.metadata==="object"?document.metadata as Record<string,unknown>:{};
    const description=String(document.description||"");
    const facility=String(metadata.facility||description.match(/^Referral to (.*?) \(/)?.[1]||"");
    setForm({patient_id:selectedPatient?.id||String(document.patient_id||""),document_id:String(document.id),facility,recipient:String(metadata.recipient||""),urgency:String(metadata.urgency||"routine"),diagnosis:String(metadata.diagnosis||""),reason:String(metadata.reason||""),summary:String(metadata.summary||""),letter_html:String(metadata.letter_html||("<p>Dear Colleague,</p><p>"+String(metadata.reason||"")+"</p><p>"+String(metadata.summary||"")+"</p><p>Yours faithfully,</p>"))});
    setFile(null);setModal("referral-letter");
  }
  function openEncounterEdit(encounter:Encounter){
    if(!["doctor","nurse"].includes(staff?.role||""))return;
    setForm({id:encounter.id,chief_complaint:encounter.chief_complaint||"",history_of_present_illness:encounter.history_of_present_illness||"",review_of_systems:typeof encounter.review_of_systems?.notes==="string"?encounter.review_of_systems.notes:"",examination_notes:encounter.examination_notes||"",assessment:encounter.assessment||"",diagnosis:encounter.diagnosis||"",treatment_plan:encounter.treatment_plan||"",follow_up_date:encounter.follow_up_date||""});
    setModal("edit-encounter");
  }
  function openPrescriptionEdit(prescription:RecordItem){
    if(!isDoctor){notify("Only the doctor can edit prescriptions.");return;}
    const patient=patients.find(item=>item.id===prescription.patient_id);
    if(!patient){notify("The patient linked to this prescription could not be found.");return;}
    setSelectedPrescriptionPatient(patient);
    setForm({id:String(prescription.id),patient_id:patient.id,medication_name:String(prescription.medication_name||""),dosage:String(prescription.dosage||""),route:String(prescription.route||""),frequency:String(prescription.frequency||""),duration:String(prescription.duration||""),quantity:String(prescription.quantity||""),refills:String(prescription.refills??0),instructions:String(prescription.instructions||"")});
    setModal("edit-prescription");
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
  async function refreshPatient(){if(selectedPatient){await refreshPatients();const r=await api("/api/patients/"+selectedPatient.id);setSelectedPatient(r.patient);await loadPatientRecords(r.patient);}}

  async function uploadPatientFile(kind:"laboratory"|"document"){
    if(!selectedPatient||!file)throw new Error("Choose a file first.");
    if(kind==="laboratory"&&(file.type!=="application/pdf"||!file.name.toLowerCase().endsWith(".pdf")))throw new Error("Laboratory results must be uploaded as PDF files only.");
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
        await api("/api/patients","POST",payload);await Promise.all([refreshPatients(),refreshOverview()]);setModal(null);notify("Patient registered successfully.");
      }else if(modal==="edit-patient"){
        if(!selectedPatient)throw new Error("Select a patient first.");const updates={...form};const nextCard=String(updates.card_number||selectedPatient.card_number).trim();delete updates.card_number;if(staff?.role==="records_staff"&&nextCard!==selectedPatient.card_number){await api("/api/patient-card-requests","POST",{patient_id:selectedPatient.id,card_number:nextCard});}else if(nextCard!==selectedPatient.card_number&&staff?.role==="doctor"){updates.card_number=nextCard;}await api("/api/patients/"+selectedPatient.id,"PATCH",updates);await refreshPatient();await refreshOverview();setModal(null);notify("Patient profile updated.");
      }else if(modal==="appointment"){
        if(!form.patient_id)throw new Error("Choose a patient from the suggestions before booking.");await api("/api/appointments","POST",{...form,scheduled_at:hospitalDateTimeToUtcIso(form.scheduled_at),duration_minutes:Number(form.duration_minutes)});const targetDate=form.scheduled_at.slice(0,10);setAppointmentDate(targetDate);await refreshAppointments(targetDate,calendarMode);await refreshOverview();setModal(null);notify("Appointment scheduled.");
      }else if(modal==="edit-appointment"){
        await api("/api/appointments/"+form.id,"PATCH",{scheduled_at:hospitalDateTimeToUtcIso(form.scheduled_at),duration_minutes:Number(form.duration_minutes),reason:form.reason,notes:form.notes});const targetDate=form.scheduled_at.slice(0,10);setAppointmentDate(targetDate);await refreshAppointments(targetDate,calendarMode);await refreshOverview();setModal(null);notify("Appointment rescheduled.");
      }else if(modal==="edit-encounter"){
        if(!form.id)throw new Error("Select a consultation first.");
        await api("/api/encounters/"+form.id,"PATCH",{chief_complaint:form.chief_complaint,history_of_present_illness:form.history_of_present_illness,review_of_systems:{notes:form.review_of_systems||""},examination_notes:form.examination_notes,assessment:form.assessment,diagnosis:form.diagnosis,treatment_plan:form.treatment_plan,follow_up_date:form.follow_up_date||null});
        await refreshPatient();setModal(null);notify("Consultation draft updated.");
      }else if(modal==="encounter"){
        await api("/api/encounters","POST",{...form,review_of_systems:{notes:form.review_of_systems||""},patient_id:selectedPatient?.id});await refreshPatient();setModal(null);notify("Consultation draft saved.");
      }else if(modal==="vitals"){
        await api("/api/vitals","POST",{...form,patient_id:selectedPatient?.id});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Patient measurements saved.");
      }else if(modal==="prescription"){
        if(!selectedPrescriptionPatient)throw new Error("Choose the patient for this prescription.");
        const medicationName=String(form.medication_name||"").trim();
        if(medicationName.length<2)throw new Error("Enter the medication name.");
        await api("/api/prescriptions","POST",{...form,medication_name:medicationName,patient_id:selectedPrescriptionPatient.id,refills:Number(form.refills||0)});
        void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));await refreshPrescriptions();setModal(null);notify("Prescription recorded.");
      }else if(modal==="edit-prescription"){
        if(!form.id)throw new Error("Select a prescription to edit.");
        const medicationName=String(form.medication_name||"").trim();
        if(medicationName.length<2)throw new Error("Enter the medication name.");
        await api("/api/prescriptions/"+form.id,"PATCH",{medication_name:medicationName,dosage:form.dosage,route:form.route,frequency:form.frequency,duration:form.duration,quantity:form.quantity,refills:Number(form.refills||0),instructions:form.instructions});
        await refreshPrescriptions();void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("Prescription updated and recorded in the audit history.");
      }else if(modal==="medication"){
        await api("/api/medications","POST",form);await refreshMedicationCatalog();setModal(null);notify("Medication added to catalogue.");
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
        const referral=await api("/api/referrals","POST",{...form,patient_id:selectedPatient.id,document_id:form.document_id||undefined});
        if(referral.download_url){const link=document.createElement("a");link.href=referral.download_url;link.target="_blank";link.rel="noopener noreferrer";link.click();}
        await refreshPatient();setModal(null);notify(form.document_id?"Referral letter updated and downloaded as a PDF.":"Referral letter generated, saved, and downloaded as a PDF.");
      }else if(modal==="email"){
        await api("/api/records/email","POST",{patient_id:form.patient_id||selectedPatient?.id,recipient_email:form.recipient_email,document_type:form.document_type||"medical_record",prescription_id:form.prescription_id||null,include_laboratory_zip:form.include_laboratory_zip==="true",subject:form.email_subject,message:form.email_message});
        setModal(null);notify(form.document_type==="prescription"?"Prescription emailed successfully.":"Medical record emailed successfully.");
      }else if(modal==="staff"){
        await api("/api/staff","POST",form);await refreshStaff();setModal(null);notify("Staff invitation sent.");
      }else if(modal==="questionnaire"){
        const questions=(form.questions||"").split("\n").map(x=>x.trim()).filter(Boolean).map((label,i)=>({id:"q"+(i+1),label,type:"text",required:true}));
        if(!questions.length)throw new Error("Enter at least one question.");
        await api("/api/questionnaires","POST",{title:form.title,description:form.description,schema:questions});const r=await api("/api/questionnaires");setQuestionnaires(r.questionnaires??[]);setModal(null);notify("Questionnaire created.");
      }else if(modal==="template"){
        await api("/api/note-templates","POST",{name:form.name,category:form.category||"consultation",content:{chief_complaint:form.chief_complaint||"",history:form.history||"",examination:form.examination||"",assessment:form.assessment||"",plan:form.plan||"",medication_name:form.medication_name||"",dosage:form.dosage||"",route:form.route||"",frequency:form.frequency||"",duration:form.duration||"",quantity:form.quantity||"",refills:form.refills||"0",instructions:form.instructions||"",facility:form.facility||"",recipient:form.recipient||"",reason:form.reason||"",summary:form.summary||"",diagnosis:form.diagnosis||""}});setModal(null);notify("Clinical note template saved.");
      }else if(modal==="laboratory"||modal==="document"){
        await uploadPatientFile(modal==="laboratory"?"laboratory":"document");void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));setModal(null);notify("File uploaded and saved securely.");
      }
    }catch(error){notify(error instanceof Error?error.message:"The action failed.");}
    finally{setBusy(false);}
  }



  async function downloadPrescription(id:string,name:string){
    try{const response=await fetch("/api/prescriptions/"+id,{cache:"no-store"});if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Prescription export failed.");}const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name.replace(/[^a-z0-9-_]+/gi,"_")+"_prescription.pdf";document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);notify("Prescription PDF generated.");}
    catch(e){notify(e instanceof Error?e.message:"Unable to export prescription.");}
  }

  async function printPrescription(id:string){
    const popup=window.open("about:blank","_blank");
    if(!popup){notify("Allow pop-ups to print this prescription.");return;}
    try{const response=await fetch("/api/prescriptions/"+id,{cache:"no-store"});if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Prescription print failed.");}const blob=await response.blob();const url=URL.createObjectURL(blob);popup.location.assign(url);window.setTimeout(()=>URL.revokeObjectURL(url),60000);}
    catch(error){popup.close();notify(error instanceof Error?error.message:"Unable to print prescription.");}
  }

  async function downloadPatientPdf(){
    if(!selectedPatient)return;
    try{
      const response=await fetch("/api/records/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({patient_id:selectedPatient.id}),cache:"no-store"});
      if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"PDF export failed.");}
      const blob=await response.blob();const url=URL.createObjectURL(blob);const link=document.createElement("a");
      link.href=url;link.download=selectedPatient.full_name.replace(/[^a-z0-9-_]+/gi,"_")+"_medical_record.pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);notify("Medical record PDF generated.");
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
  async function amendEncounter(encounter:Encounter){
    if(!isDoctor||encounter.status!=="signed")return;
    const reason=window.prompt("Describe the correction or additional clinical information. The original signed consultation will remain unchanged.");
    if(!reason||reason.trim().length<5){if(reason!==null)notify("Enter an amendment of at least 5 characters.");return;}
    try{await api("/api/encounters/"+encounter.id,"PATCH",{action:"amend",reason:reason.trim()});await refreshPatient();notify("Consultation amendment saved and added to the audit history.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to save consultation amendment.");}
  }
  async function editDiagnosis(diagnosis:RecordItem){
    if(!isDoctor)return;
    const name=window.prompt("Update diagnosis name:",String(diagnosis.diagnosis_name||""));
    if(!name||name.trim().length<2){if(name!==null)notify("Enter a valid diagnosis name.");return;}
    const code=window.prompt("Update diagnosis code (leave blank to clear):",String(diagnosis.code||""));
    if(code===null)return;
    try{await api("/api/diagnoses/"+diagnosis.id,"PATCH",{diagnosis_name:name.trim(),code:code.trim()||null});await refreshPatient();notify("Diagnosis amended and recorded in the audit history.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to amend diagnosis.");}
  }
  async function archivePatient(){
    if(!selectedPatient||!isDoctor)return;
    const nextStatus=selectedPatient.status==="archived"?"active":"archived";
    const action=nextStatus==="archived"?"archive":"restore";
    if(!window.confirm("Are you sure you want to "+action+" "+selectedPatient.full_name+"? The patient record and clinical history will be retained."))return;
    try{await api("/api/patients/"+selectedPatient.id,"PATCH",{status:nextStatus});await refreshPatient();await refreshOverview();notify(nextStatus==="archived"?"Patient record archived.":"Patient record restored.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to update patient status.");}
  }
  async function updateAppointmentStatus(a:Appointment,status:string){    try{
      const result=await api("/api/appointments/"+a.id,"PATCH",{status});
      setAppointments(current=>current.map(item=>item.id===a.id?{...item,...result.appointment,patients:item.patients}:item));
      void refreshOverview().catch(()=>{});
      notify("Appointment status updated.");
    }catch(e){notify(e instanceof Error?e.message:"Unable to update appointment.");}
  }
  async function cancelAppointment(a:Appointment){
    if(!window.confirm("Cancel this appointment for "+(a.patients?.full_name||"this patient")+"?"))return;
    await updateAppointmentStatus(a,"cancelled");
  }
  function inspectApprovalRequest(item:RecordItem){setCheckedApproval(item);}
  async function reviewApprovalRequest(item:RecordItem,decision:"approved"|"rejected"){
    const note=decision==="rejected"?window.prompt("Enter the reason for returning this request:")||"": "Approved by the primary doctor";
    if(decision==="rejected"&&note.trim().length<3){notify("A reason is required before rejecting this request.");return;}
    try{
      await api("/api/approval-requests","PATCH",{id:item.id,decision,note});
      if(decision==="approved"&&item.request_type==="referral"){
        const referral=await api("/api/referrals","POST",{...(item.payload as Record<string,unknown>),patient_id:item.patient_id,approval_request_id:item.id});
        if(selectedPatient?.id===item.patient_id)await refreshPatient();
      }
      const r=await api("/api/approval-requests");setApprovalRequests(r.requests??[]);setCheckedApproval(null);
      notify(decision==="approved"?"Request approved.":"Request rejected.");
    }catch(error){notify(error instanceof Error?error.message:"Unable to review the request.");}
  }

  async function reviewSubmission(kind:"laboratory"|"document",id:string,decision:"approved"|"rejected"){
    const note=decision==="rejected"?window.prompt("Reason for returning this submission to staff:")||"":"";
    if(decision==="rejected"&&note.trim().length<3){notify("A short reason is required before returning a submission.");return;}
    try{await api("/api/reviews","POST",{kind,id,decision,note});await refreshReviews();notify(decision==="approved"?"Submission approved.":"Submission returned to staff.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to update the review.");}
  }
  async function reviewCardNumber(requestId:string,decision:"approved"|"rejected"){
    try{await api("/api/patient-card-requests","PATCH",{request_id:requestId,decision});const result=await api("/api/patient-card-requests");setCardRequests(result.requests??[]);void refreshPatients().catch(()=>{});notify(decision==="approved"?"Patient card number updated.":"Card number change rejected.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to review card number change.");}
  }
  async function deletePatientDocument(id:string,name:string){
    if(!isDoctor)return;
    if(!window.confirm("Permanently delete "+name+" from this patient's documents?"))return;
    try{await api("/api/documents?id="+encodeURIComponent(id),"DELETE");await refreshPatient();notify("Patient document deleted.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to delete the document.");}
  }
  async function openPrivateFile(id:string,kind:"laboratory"|"document",download=false){
    const popup=window.open("about:blank","_blank");
    try{const r=await api("/api/files/"+id+"?kind="+kind+(download?"&download=1":""));if(popup)popup.location.assign(r.url);else window.open(r.url,"_self");}
    catch(e){if(popup)popup.close();notify(e instanceof Error?e.message:"Unable to open file.");}
  }
  async function saveProfile(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setProfileBusy(true);
    try{const result=await api("/api/profile","PATCH",profileDetails);setStaff(current=>current?{...current,...result.profile}:current);notify("Profile details updated.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to update profile details.");}
    finally{setProfileBusy(false);}
  }
  async function changePassword(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(passwordDetails.next.length<8){notify("Use a password with at least 8 characters.");return;}
    if(passwordDetails.next!==passwordDetails.confirm){notify("The new passwords do not match.");return;}
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if(!url||!key){notify("Password service is not configured.");return;}
    setPasswordBusy(true);
    try{const client=createBrowserClient(url,key);const {error}=await client.auth.updateUser({password:passwordDetails.next,current_password:passwordDetails.current});if(error)throw error;setPasswordDetails({current:"",next:"",confirm:""});notify("Password changed successfully.");}
    catch(error){notify(error instanceof Error?error.message:"Unable to change password. Check your current password and try again.");}
    finally{setPasswordBusy(false);}
  }
  async function signOut(){
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if(url&&key){const client=createBrowserClient(url,key);await client.auth.signOut();}
    try { localStorage.removeItem("omololu-active-section"); localStorage.removeItem("omololu-open-patient-tabs"); } catch {}
    router.replace("/login");router.refresh();
  }

  const isDoctor=staff?.is_primary_doctor===true;
  const allowedSections=roleSections[staff?.role||""]??[];
  const visiblePatientTabs=patientTabsByRole[staff?.role||""]??[];
  const pageDescription:Record<string,string>={Overview:"Hospital activity and upcoming care.",Patients:"Register, search and manage patient profiles.",Appointments:"Daily and weekly patient scheduling.",Laboratory:"Patient laboratory uploads and results.", "Medical Records":"Clinical history, documents and patient summaries.",Prescriptions:"Medication records and prescription history.","Staff & Access":"Invite staff and manage role-based access.","Approval & Review":"Review documents and laboratory submissions from staff.",Settings:"Your staff profile and account information.","Audit History":"Doctor-only record of sensitive system activity."};

  if(!workspaceReady)return <main className="login-shell"><section className="login-card"><div className="login-brand"><img className="hospital-wordmark" src="/omololu-hospital-logo.svg" alt="Omololu Hospital" /><span>Restoring your workspace…</span></div><div className="login-copy">Loading your secure clinical workspace.</div></section></main>;

  return <div className="app-shell">
    <aside className={"sidebar "+(mobileOpen?"open":"")}>
      <div className="brand"><img className="hospital-wordmark" src={hospitalLogoUrl||"/omololu-hospital-logo.svg"} alt="Omololu Hospital" /></div>
      {["WORKSPACE","CLINICAL","MANAGEMENT"].map(group=><div key={group}><div className="nav-label">{group}</div><div className="nav-list">{nav.filter(n=>n.group===group&&allowedSections.includes(n.key)).map(item=>{const Icon=item.icon;return <button key={item.key} className={"nav-item "+(active===item.key?"active":"")} onClick={()=>{window.history.pushState({}, "", "/?section="+encodeURIComponent(item.key));setActive(item.key);if(item.key==="Staff & Access")refreshStaff().catch(()=>notify("Unable to load staff accounts."));if(item.key==="Prescriptions")refreshMedicationCatalog().catch(()=>notify("Unable to load medication catalogue."));setMobileOpen(false);setSelectedPatient(null);}}><Icon size={16}/><span>{item.label}</span></button>;})}</div></div>)}
      <div className="sidebar-bottom"><div className="security-note"><strong><ShieldCheck size={14}/> Private workspace</strong><p>Clinical records are available only to active, authorized hospital staff.</p></div><div className="profile-mini"><button type="button" className="avatar profile-avatar-button" aria-label="Open my profile" onClick={()=>setActive("Settings")}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Doctor profile" style={{width:"100%",height:"100%",objectFit:"cover",borderRadius:"50%"}}/>:initials(staff?.is_primary_doctor?"Dr. Omololu-Aso":staff?.full_name||"Doctor")}</button><button type="button" className="profile-mini-copy" onClick={()=>setActive("Settings")}><div className="profile-name">{staff?.is_primary_doctor?"Dr. Omololu-Aso":staff?.full_name||"Loading staff…"}</div><div className="profile-role">{staff?.role?.replaceAll("_"," ")||"Staff"}</div></button><button className="icon-btn" style={{marginLeft:"auto",background:"transparent",border:0,color:"#9fb4bd"}} aria-label="Sign out" onClick={signOut}><LogOut size={15}/></button></div></div>
    </aside>

    <main className="main">
      <header className="topbar"><div style={{display:"flex",alignItems:"center",gap:12}}><button className="icon-btn mobile-menu" aria-label="Open menu" onClick={()=>setMobileOpen(!mobileOpen)}><Menu size={17}/></button><div className="crumb">Omololu Hospital <span style={{margin:"0 8px",color:"#c2cbd0"}}>/</span><strong>{active}</strong></div></div><div className="top-actions"><div className="search-box"><Search size={15}/><input value={query} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();setActive("Patients");setSelectedPatient(null);}}} onChange={e=>{setQuery(e.target.value);if(e.target.value)setActive("Patients");}} placeholder="Search patients or card number…"/><button type="button" className="search-go" onClick={()=>{setActive("Patients");setSelectedPatient(null);}} disabled={!query.trim()}>Go</button></div><button className="icon-btn" aria-label="Refresh dashboard" onClick={()=>{refreshPatients();refreshOverview();refreshAppointments();}}><Activity size={16}/></button><button type="button" className="avatar" style={{width:34,height:34,overflow:"hidden",padding:0,border:0,cursor:"pointer"}} aria-label="Open my profile" onClick={()=>setActive("Settings")}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Staff profile" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:initials(staff?.full_name||"Staff")}</button></div></header>

      <div className="main-content">
        <div className="page-heading"><div><div className="eyebrow">OMOLOLU HOSPITAL · HEALTH DESK</div><h1 className="page-title">{active==="Overview"?"Hospital overview":active}</h1><p className="page-subtitle">{pageDescription[active]}</p></div><div className="toolbar">
          {active==="Patients"&&!selectedPatient&&["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("patient")}><Plus size={15}/> Register patient</button>}
          {active==="Appointments"&&["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("appointment")}><Plus size={15}/> New appointment</button>}
          {active==="Staff & Access"&&isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("staff")}><UserPlus size={15}/> Invite staff</button>}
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
          <div className="content-grid"><section className="panel"><div className="panel-head"><div><div className="panel-title">Recently registered patients</div><div className="panel-sub">Latest patient profiles</div></div><button className="text-link" onClick={()=>setActive("Patients")}>View all <ArrowRight size={12}/></button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Age / Gender</th><th>Status</th></tr></thead><tbody>{patients.slice(0,6).map(p=><tr key={p.id} onClick={()=>openPatient(p)} style={{cursor:"pointer"}}><td><div className="patient-cell"><div className="tiny-avatar">{initials(p.full_name)}</div><div><strong>{p.full_name}</strong><small>{p.phone||"No phone recorded"}</small></div></div></td><td>{p.card_number}</td><td>{ageOf(p.date_of_birth)} · {p.gender||"—"}</td><td><Status value={p.status}/></td></tr>)}{!patients.length&&<tr><td colSpan={4}><div className="empty-state">No patients registered yet.</div></td></tr>}</tbody></table></div></section><div style={{display:"grid",gap:16,alignContent:"start"}}><section className="panel"><div className="panel-head"><div><div className="panel-title">Quick actions</div><div className="panel-sub">Common hospital tasks</div></div></div><div className="quick-grid"><button className="quick-action" onClick={()=>openModal("patient")}><UserPlus size={17}/><strong>Register patient</strong><span>Create a new patient profile</span></button><button className="quick-action" onClick={()=>openModal("appointment")}><CalendarDays size={17}/><strong>Schedule appointment</strong><span>Add to the daily calendar</span></button><button className="quick-action" onClick={()=>setActive("Laboratory")}><FlaskConical size={17}/><strong>Laboratory</strong><span>Review patient reports</span></button><button className="quick-action" onClick={()=>setActive("Medical Records")}><FileText size={17}/><strong>Medical records</strong><span>Open patient history</span></button></div></section><section className="panel"><div className="panel-head"><div><div className="panel-title">Next appointments</div><div className="panel-sub">Upcoming schedule</div></div><button className="text-link" onClick={()=>setActive("Appointments")}>Calendar</button></div><div className="activity-list">{appointments.filter(a=>["scheduled","confirmed","checked_in","in_progress"].includes(a.status)&&new Date(a.scheduled_at).getTime()>=Date.now()).slice(0,5).map(a=><div className="activity-item" key={a.id}><div className="activity-icon"><Clock3 size={14}/></div><div className="activity-copy"><strong>{a.patients?.full_name||"Patient"}</strong><div>{dateTimeLabel(a.scheduled_at)} · {a.reason||"Appointment"}</div><div className="activity-time"><Status value={a.status}/></div></div></div>)}{!appointments.some(a=>["scheduled","confirmed","checked_in","in_progress"].includes(a.status)&&new Date(a.scheduled_at).getTime()>=Date.now())&&<div className="record-empty-state">No upcoming appointments.</div>}</div></section></div></div>
        </>}

        {active==="Patients"&&<>
          
          {selectedPatient?<section className="panel patient-record">
            <div className="patient-record-toolbar"><button className="text-link" onClick={()=>setSelectedPatient(null)}>← Patient directory</button><div className="toolbar">{["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("edit-patient")}><Settings2 size={14}/> Edit details</button>}{isDoctor&&<button className="btn btn-secondary" onClick={archivePatient}>{selectedPatient.status==="archived"?"Restore patient":"Archive patient"}</button>}<button className="btn btn-secondary" onClick={printPatientRecord}><Printer size={14}/> Print record</button><button className="btn btn-secondary" onClick={downloadPatientPdf}><ArrowDownToLine size={14}/> Download PDF</button>{["doctor","records_staff"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("email")}><Mail size={14}/> Email record</button>}{(isDoctor||staff?.role==="associate_doctor")&&<button className="btn btn-secondary" onClick={()=>openModal("referral-letter")}><Pencil size={14}/> Referral Letter</button>}{["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openModal("appointment")}><CalendarDays size={14}/> Appointment</button>}</div></div>
            <div className="patient-identity"><div className="avatar patient-avatar-large">{initials(selectedPatient.full_name)}</div><div className="patient-identity-copy"><div className="eyebrow">PATIENT RECORD · {selectedPatient.card_number}</div><h2>{selectedPatient.full_name}</h2><div className="patient-meta">{ageOf(selectedPatient.date_of_birth)} years <span>·</span>{selectedPatient.gender||"Gender not recorded"}<span>·</span>{selectedPatient.category} patient<span>·</span>{selectedPatient.phone||"No phone"}</div></div><div className="patient-identity-status"><Status value={selectedPatient.status}/></div></div>
            <div className="record-tabs" role="tablist" aria-label="Patient record sections">{visiblePatientTabs.map(t=><button key={t} role="tab" aria-selected={tab===t} className={"record-tab "+(tab===t?"active":"")} onClick={()=>selectTab(t)}>{t}</button>)}</div>
            {tab==="Summary"&&<div className="record-content">
              <div className="record-section-heading"><div><h3>Patient overview</h3><p>Demographics, clinical alerts and recent measurements</p></div><div className="toolbar">{["doctor","nurse"].includes(staff?.role||"")&&<><button className="btn btn-secondary" onClick={()=>openModal("allergy")}><Plus size={13}/> Add allergy</button><button className="btn btn-secondary" onClick={()=>openModal("condition")}><Plus size={13}/> Add condition</button><button className="btn btn-primary" onClick={()=>openModal("vitals")}><Plus size={14}/> Record vitals</button></>}</div></div>
              <div className="record-summary-grid">
                <div className="record-info-card"><div className="record-card-title">Personal information</div><dl><div><dt>Full name</dt><dd>{selectedPatient.full_name}</dd></div><div><dt>Card number</dt><dd>{selectedPatient.card_number}</dd></div><div><dt>Date of birth / Age</dt><dd>{dateLabel(selectedPatient.date_of_birth)} · {ageOf(selectedPatient.date_of_birth)} yrs</dd></div><div><dt>Gender</dt><dd>{selectedPatient.gender||"—"}</dd></div><div><dt>Phone</dt><dd>{selectedPatient.phone||"—"}</dd></div><div><dt>Email</dt><dd>{selectedPatient.email||"—"}</dd></div><div><dt>Address</dt><dd>{selectedPatient.address||"—"}</dd></div><div><dt>Occupation</dt><dd>{selectedPatient.occupation||"—"}</dd></div><div><dt>Marital status</dt><dd>{selectedPatient.marital_status||"—"}</dd></div></dl></div>
                <div className="record-info-card"><div className="record-card-title">Clinical alerts & allergies</div>{allergies.map(a=><div className="record-empty-line" key={a.id}><AlertCircle size={15}/><span>{a.allergen} · {a.severity} {a.reaction?"· "+a.reaction:""}</span></div>)}{!allergies.length&&<div className="record-empty-line"><ShieldCheck size={15}/><span>No allergies recorded</span></div>}<div className="record-card-title" style={{marginTop:16}}>Active conditions</div>{conditions.filter(c=>c.status==="active").map(c=><div className="record-empty-line" key={c.id}><HeartPulse size={15}/><span>{c.condition_name}</span></div>)}{!conditions.length&&<div className="record-empty-line"><HeartPulse size={15}/><span>No active conditions recorded</span></div>}</div>
                <div className="record-info-card"><div className="record-section-heading"><div className="record-card-title">Latest measurements</div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="text-link" onClick={()=>openModal("vitals")}><Plus size={13}/> Add measurement</button>}</div>{vitals[0]?<dl><div><dt>Blood pressure</dt><dd>{vitals[0].systolic_bp??"—"}/{vitals[0].diastolic_bp??"—"} mmHg</dd></div><div><dt>Pulse</dt><dd>{vitals[0].pulse_bpm??"—"} bpm</dd></div><div><dt>Temperature</dt><dd>{vitals[0].temperature_c??"—"} °C</dd></div><div><dt>Weight / Height</dt><dd>{vitals[0].weight_kg??"—"} kg / {vitals[0].height_cm??"—"} cm</dd></div><div><dt>BMI</dt><dd>{vitals[0].bmi??"—"}</dd></div><div><dt>Measured</dt><dd>{dateTimeLabel(vitals[0].measured_at)}</dd></div></dl>:<div className="record-empty-state">No measurements recorded yet.</div>}</div>
                <div className="record-info-card"><div className="record-card-title">Insurance & emergency contact</div><dl><div><dt>Insurance</dt><dd>{selectedPatient.insurance_provider||"—"}</dd></div><div><dt>Policy / ID</dt><dd>{selectedPatient.insurance_number||"—"}</dd></div><div><dt>Emergency contact</dt><dd>{selectedPatient.emergency_contact_name||"—"}</dd></div><div><dt>Relationship</dt><dd>{selectedPatient.emergency_contact_relationship||"—"}</dd></div><div><dt>Phone</dt><dd>{selectedPatient.emergency_contact_phone||"—"}</dd></div></dl></div>
              </div>
              <div className="record-info-card section-gap"><div className="record-card-title">Growth and measurement history</div>{growthRecords.length>1&&<div className="growth-chart"><div className="growth-chart-head"><strong>Weight trend</strong><span>{growthMin.toFixed(1)}–{growthMax.toFixed(1)} kg</span></div><svg viewBox="0 0 300 100" role="img" aria-label="Patient weight trend chart"><line x1="10" y1="88" x2="290" y2="88" stroke="#dbe6f0" strokeWidth="1"/><line x1="10" y1="18" x2="10" y2="88" stroke="#dbe6f0" strokeWidth="1"/><polyline points={growthPoints} fill="none" stroke="#2d78bd" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>{growthRecords.map((v,i)=>{const x=growthRecords.length===1?150:12+i*(276/(growthRecords.length-1));const y=88-(growthMax===growthMin?0.5:(Number(v.weight_kg)-growthMin)/(growthMax-growthMin))*68;return <circle key={v.id} cx={x} cy={y} r="3.5" fill="#2d78bd"/>;})}</svg><div className="growth-chart-dates"><span>{dateLabel(growthRecords[0]?.measured_at)}</span><span>{dateLabel(growthRecords[growthRecords.length-1]?.measured_at)}</span></div></div>}<MeasurementTrend records={vitals} title="Height trend" valueKey="height_cm" unit="cm"/><MeasurementTrend records={vitals} title="BMI trend" valueKey="bmi" unit="kg per square metre"/>{vitals.length>1?<div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Height (cm)</th><th>Weight (kg)</th><th>BMI</th><th>BP</th></tr></thead><tbody>{vitals.map(v=><tr key={v.id}><td>{dateLabel(v.measured_at)}</td><td>{v.height_cm??"—"}</td><td>{v.weight_kg??"—"}</td><td>{v.bmi??"—"}</td><td>{v.systolic_bp??"—"}/{v.diastolic_bp??"—"}</td></tr>)}</tbody></table></div>:<div className="record-empty-state">Add measurements over time to build the patient&apos;s growth and vital-sign history.</div>}</div><div className="record-info-card section-gap"><div className="record-card-title">Clinical timeline</div>{timeline.map(item=><div className="timeline-row" key={item.type+item.id}><span className="timeline-dot"/><div><strong>{item.label}</strong><small>{item.type} · {dateTimeLabel(item.date)}</small></div></div>)}{!timeline.length&&<div className="record-empty-state">No clinical activity has been recorded yet.</div>}</div>
            </div>}
            {tab==="Consultations"&&<div className="record-content"><div className="record-section-heading"><div><h3>Consultation history</h3><p>Clinical notes, review of systems, examination and treatment plans</p></div>{["doctor","associate_doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("encounter")}><Plus size={14}/> New consultation</button>}</div>{encounters.map(e=><div className="record-info-card record-timeline" key={e.id}><div className="row" style={{display:"flex",justifyContent:"space-between",gap:12}}><strong>{dateTimeLabel(e.encounter_date)}</strong><Status value={e.status}/></div><p><strong>Presenting complaint:</strong> <RichNote value={e.chief_complaint}/></p><p><strong>History:</strong> <RichNote value={e.history_of_present_illness}/></p><p><strong>Review of systems:</strong> <RichNote value={typeof e.review_of_systems?.notes==="string"?e.review_of_systems.notes:null}/></p><p><strong>Examination:</strong> <RichNote value={e.examination_notes}/></p><p><strong>Assessment:</strong> <RichNote value={e.assessment}/></p><p><strong>Diagnosis:</strong> <RichNote value={e.diagnosis}/></p><p><strong>Treatment plan:</strong> <RichNote value={e.treatment_plan}/></p>{e.follow_up_date&&<p><strong>Follow-up:</strong> {dateLabel(e.follow_up_date)}</p>}{e.amendment_reason&&<p><strong>Amendments:</strong> <RichNote value={e.amendment_reason}/></p>}{e.status==="signed"&&isDoctor&&<button className="btn btn-secondary" onClick={()=>amendEncounter(e)}><Pencil size={13}/> Add amendment</button>}{e.status==="draft"&&["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-secondary" onClick={()=>openEncounterEdit(e)}><Pencil size={13}/> Edit draft</button>}{e.status==="draft"&&isDoctor&&<button className="btn btn-secondary" onClick={()=>signEncounter(e)}><Check size={13}/> Review & sign</button>}</div>)}{!encounters.length&&<div className="record-empty-state">No consultations have been recorded.</div>}</div>}
            {tab==="Diagnoses"&&<div className="record-content"><div className="record-section-heading"><div><h3>Diagnoses and problem list</h3><p>Primary and secondary diagnoses linked to consultations</p></div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("diagnosis")}><Plus size={14}/> Add diagnosis</button>}</div>{encounters.flatMap(e=>(e.encounter_diagnoses??[]).map(d=>({...d,encounterDate:e.encounter_date}))).map(d=><div className="record-list-row" key={d.id}><HeartPulse size={16}/><span>{d.diagnosis_name}<small>{d.code||"No code"} · {dateLabel(d.encounterDate)}</small></span>{d.is_primary&&<Status value="primary"/>}{isDoctor&&<button className="text-link" onClick={()=>editDiagnosis(d)}>Amend</button>}</div>)}{encounters.filter(e=>e.diagnosis).map(e=><div className="record-list-row" key={e.id}><HeartPulse size={16}/><span>{e.diagnosis}<small>Consultation · {dateLabel(e.encounter_date)}</small></span></div>)}{!encounters.some(e=>e.diagnosis||(e.encounter_diagnoses??[]).length)&&<div className="record-empty-state">No diagnoses recorded yet.</div>}</div>}
            {tab==="Medication"&&<div className="record-content"><div className="record-section-heading"><div><h3>Medication and prescriptions</h3><p>Prescription details and medication history</p></div>{(isDoctor||staff?.role==="associate_doctor")&&<button className="btn btn-primary" onClick={()=>openModal("prescription")}><Plus size={14}/> {isDoctor?"New prescription":"Submit prescription for approval"}</button>}</div>{patientPrescriptions.map(p=><div className="record-list-row" key={p.id}><ClipboardList size={16}/><span>{p.medication_name}<small>{[p.dosage,p.route,p.frequency,p.duration].filter(Boolean).join(" · ")} · {dateLabel(p.created_at)}</small>{p.instructions&&<small>{p.instructions}</small>}</span><Status value={p.status}/>{isDoctor&&<button className="text-link" onClick={()=>openPrescriptionEdit(p)}>Edit</button>}<button className="text-link" onClick={()=>downloadPrescription(p.id,selectedPatient.full_name)}>PDF</button><button className="text-link" onClick={()=>printPrescription(p.id)}>Print</button>{["doctor","records_staff","nurse"].includes(staff?.role||"")&&<button className="text-link" onClick={()=>openPrescriptionEmail(p)}>Email PDF</button>}</div>)}{!patientPrescriptions.length&&<div className="record-empty-state">No prescriptions have been issued for this patient.</div>}</div>}
            {tab==="Laboratory"&&<div className="record-content"><div className="record-section-heading"><div><h3>Laboratory results</h3><p>Private patient-specific reports stored in Cloudflare R2</p></div>{["doctor","laboratory_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("laboratory" as ModalKind)}><Upload size={14}/> Upload result</button>}</div>{labs.map(l=><div className="record-list-row" key={l.id}><FlaskConical size={16}/><span>{l.test_name}<small>{l.original_file_name} · {dateLabel(l.result_date)} · {(l.file_size_bytes/1024/1024).toFixed(2)} MB</small></span><Status value={l.review_status==="rejected"?"Returned":l.review_status==="pending"?"Awaiting review":l.status}/>{l.review_status==="rejected"&&l.review_note&&<small className="review-return-note">Returned: {l.review_note}</small>}<button className="text-link" onClick={()=>openPrivateFile(l.id,"laboratory")}>Open</button>{isDoctor&&l.status!=="reviewed"&&<button className="text-link" onClick={async()=>{try{await api("/api/laboratory/"+l.id,"PATCH",{status:"reviewed"});void refreshPatient().catch(()=>notify("Saved, but the patient view could not refresh."));notify("Laboratory result marked as reviewed.");}catch(e){notify(e instanceof Error?e.message:"Unable to review result.");}}}>Mark reviewed</button>}</div>)}{!labs.length&&<div className="record-empty-state">No laboratory results uploaded for this patient.</div>}</div>}
            {tab==="Documents"&&<div className="record-content"><div className="record-section-heading"><div><h3>Patient documents</h3><p>Clinical documents and patient-specific files</p></div>{["doctor","nurse","records_staff","laboratory_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("document" as ModalKind)}><Upload size={14}/> Add document</button>}</div>{documents.map(d=><div className="record-list-row" key={d.id}><FileText size={16}/><span>{d.original_file_name}<small>{d.document_type} · {dateLabel(d.created_at)}{d.review_status==="rejected"?" · Returned":d.review_status==="pending"?" · Awaiting review":""}{d.review_status==="rejected"&&d.review_note?" · Reason: "+d.review_note:""}</small></span><div className="document-actions" style={{display:"flex",gap:12}}>{isDoctor&&d.document_type==="Referral Letter"&&<button className="text-link" onClick={()=>openReferralEditor(d)}>Edit</button>}<button className="text-link" onClick={()=>openPrivateFile(d.id,"document")}>Open</button><button className="text-link" onClick={()=>openPrivateFile(d.id,"document",true)}>Download</button>{isDoctor&&<button className="text-link" style={{color:"#b42318"}} onClick={()=>deletePatientDocument(d.id,d.original_file_name||"this document")}>Delete</button>}</div></div>)}{!documents.length&&<div className="record-empty-state">No documents attached to this patient.</div>}</div>}
            {tab==="Family"&&<div className="record-content"><div className="record-section-heading"><div><h3>Family information</h3><p>Related patient cards and family medical history</p></div>{["doctor","nurse"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("family-history")}><Plus size={14}/> Add family history</button>}</div>{selectedPatient.category==="family"?selectedFamilyMembers.map(p=><div className="record-list-row" key={p.id}><div className="tiny-avatar">{initials(p.full_name)}</div><span>{p.full_name}<small>{p.card_number} · {p.family_relationship||"Family member"}</small></span><button className="text-link" onClick={()=>openPatient(p)}>Open profile</button></div>):<div className="record-empty-state">This patient is registered as an individual, not under a family card.</div>}<div className="record-card-title section-gap">Family history</div>{familyHistory.map(h=><div className="record-list-row" key={h.id}><HeartPulse size={15}/><span>{h.condition_name}<small>{h.relationship} · {h.family_member_name||"Family member"} · {h.age_at_diagnosis??"Age unknown"}</small></span></div>)}{!familyHistory.length&&<div className="record-empty-state">No family history recorded.</div>}</div>}
            {tab==="Questionnaires"&&<div className="record-content"><div className="record-section-heading"><div><h3>Questionnaire assessments</h3><p>Symptom assessment and clinical screening responses</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-secondary" onClick={async()=>{try{const r=await api("/api/questionnaires");setQuestionnaires(r.questionnaires??[]);}catch(e){notify(e instanceof Error?e.message:"Unable to load questionnaires.");}}}>Refresh forms</button>{isDoctor&&<label className="btn btn-secondary" style={{cursor:"pointer"}}><Upload size={14}/> Upload<input type="file" accept=".json,application/json" style={{display:"none"}} onChange={e=>{uploadQuestionnaireTemplate(e.target.files?.[0]??null);e.currentTarget.value="";}}/></label>}</div></div>{questionnaires.length>0&&<button className="btn btn-primary" onClick={()=>openModal("questionnaire-response")}><Plus size={14}/> Start assessment</button>}{questionnaireResponses.map(r=><div className="record-list-row" key={r.id}><ClipboardList size={16}/><span>{r.questionnaires?.title||"Assessment"}<small>{dateTimeLabel(r.completed_at)} · {r.severity||"No severity recorded"}</small></span></div>)}{!questionnaireResponses.length&&<div className="record-empty-state">No questionnaire responses recorded.</div>}{(isDoctor||staff?.role==="associate_doctor")&&<div style={{display:"flex",gap:8,marginTop:12}}><button className="btn btn-secondary" onClick={()=>openModal("questionnaire")}>{isDoctor?"Create questionnaire":"Submit questionnaire for approval"}</button><label className="btn btn-secondary" style={{cursor:"pointer"}}><Upload size={14}/> Upload questionnaire<input type="file" accept=".json,application/json" style={{display:"none"}} onChange={e=>{uploadQuestionnaireTemplate(e.target.files?.[0]??null);e.currentTarget.value="";}}/></label></div>}</div>}
          </section>:<section className="panel"><div className="panel-head"><div><div className="panel-title">Patient directory</div><div className="panel-sub">{filteredPatients.length} matching patient records</div></div>{["doctor","records_staff","receptionist"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("patient")}><Plus size={14}/> Register patient</button>}</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Age / Gender</th><th>Category</th><th>Phone</th><th>Status</th><th></th></tr></thead><tbody>{filteredPatients.map(p=><tr key={p.id}><td><div className="patient-cell"><div className="tiny-avatar">{initials(p.full_name)}</div><div><strong>{p.full_name}</strong><small>{p.email||"No email"}</small></div></div></td><td>{p.card_number}</td><td>{ageOf(p.date_of_birth)} · {p.gender||"—"}</td><td>{p.category}</td><td>{p.phone||"—"}</td><td><Status value={p.status}/></td><td><button className="icon-btn" aria-label={"Open "+p.full_name} onClick={()=>openPatient(p)}><ChevronRight size={15}/></button></td></tr>)}{!filteredPatients.length&&<tr><td colSpan={7}><div className="empty-state">No matching patient records. Register a patient to get started.</div></td></tr>}</tbody></table></div></section>}
        </>}

        {active==="Appointments"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Appointment calendar</div><div className="panel-sub">Schedule, check in, reschedule and complete visits</div></div><div className="toolbar"><input className="filter-input" type="date" value={appointmentDate} onChange={e=>changeAppointmentDate(e.target.value)}/><button className={"btn "+(calendarMode==="day"?"btn-primary":"btn-secondary")} onClick={()=>changeCalendarMode("day")}>Day</button><button className={"btn "+(calendarMode==="week"?"btn-primary":"btn-secondary")} onClick={()=>changeCalendarMode("week")}>Week</button>{["doctor","receptionist","records_staff"].includes(staff?.role||"")&&<button className="btn btn-primary" onClick={()=>openModal("appointment")}><Plus size={14}/> New appointment</button>}</div></div><button type="button" className="btn btn-secondary" onClick={enableAppointmentNotifications}>Enable appointment alerts</button><span className="form-note">Browser notification and sound alerts at 5 and 3 minutes before each appointment. Keep this page open.</span>{calendarMode==="day"?<div className="day-calendar">{daySlots.map(hour=>{const slot=appointments.filter(a=>new Date(a.scheduled_at).getHours()===hour);return <div className="time-slot" key={hour}><div className="slot-time">{String(hour).padStart(2,"0")}:00</div><div className="slot-content">{slot.map(a=><div className="appointment-block" key={a.id}><div><strong>{new Date(a.scheduled_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})} · {a.patients?.full_name||"Patient"}</strong><small>{a.reason||"General visit"} · {a.duration_minutes} min · {relativeAppointmentTime(a.scheduled_at,clockNow)}</small></div><div className="appointment-block-actions">{isDoctor&&<><Status value={a.status}/><select className="filter-input" aria-label="Appointment status" value={a.status} onChange={e=>updateAppointmentStatus(a,e.target.value)}><option value="scheduled">Scheduled</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No show</option></select></>}<button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button>{isDoctor&&!["cancelled","completed"].includes(a.status)&&<button className="text-link" style={{color:"#b42318"}} onClick={()=>cancelAppointment(a)}>Cancel appointment</button>}</div></div>)}</div></div>;})}{appointments.filter(a=>new Date(a.scheduled_at).getHours()<8||new Date(a.scheduled_at).getHours()>20).map(a=><div className="record-list-row" key={a.id}><Clock3 size={15}/><span>{dateTimeLabel(a.scheduled_at)} · {a.patients?.full_name||"Patient"}</span><button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button></div>)}</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Date / Time</th><th>Countdown</th><th>Patient</th><th>Reason</th><th>Duration</th><th>Status</th><th>Update</th></tr></thead><tbody>{appointments.map(a=><tr key={a.id}><td>{dateTimeLabel(a.scheduled_at)}</td><td>{new Date(a.scheduled_at).getTime()>clockNow?`${Math.floor((new Date(a.scheduled_at).getTime()-clockNow)/60000)} min remaining`:"Due / passed"}</td><td><button className="text-link" onClick={()=>{const p=patients.find(x=>x.id===a.patient_id);if(p)openPatient(p);}}>{a.patients?.full_name||"Open patient"}</button></td><td>{a.reason||"General visit"}</td><td>{a.duration_minutes} min</td><td>{isDoctor?<Status value={a.status}/>:<span>Appointment scheduled</span>}</td><td><button className="text-link" onClick={()=>openAppointmentEdit(a)}>Reschedule</button>{isDoctor&&<><select className="filter-input" value={a.status} onChange={e=>updateAppointmentStatus(a,e.target.value)}><option value="scheduled">Scheduled</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No show</option></select>{!["cancelled","completed"].includes(a.status)&&<button className="text-link" style={{color:"#b42318"}} onClick={()=>cancelAppointment(a)}>Cancel</button>}</>}</td></tr>)}{!appointments.length&&<tr><td colSpan={6}><div className="empty-state">No appointments in this date range.</div></td></tr>}</tbody></table></div>}</section>}

        {active==="Audit History"&&isDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Audit history</div><div className="panel-sub">Recent sensitive actions recorded across the hospital workspace</div></div><button className="btn btn-secondary" onClick={()=>api("/api/audit").then(r=>setAudit(r.events??[])).catch(e=>notify(e.message))}>Refresh</button></div><div className="activity-list">{audit.map(a=><div className="activity-item" key={a.id}><div className="activity-icon"><ShieldCheck size={14}/></div><div className="activity-copy"><strong>{a.action}</strong><div><strong>{a.actor?.is_primary_doctor?"Dr. Omololu-Aso":a.actor?.full_name||"Former / unavailable staff member"}</strong> · {a.actor?.role?.replaceAll("_"," ")||"Unknown role"}</div><div>{a.entity_type} · {a.entity_id||"—"}</div><div className="activity-status"><span className={"audit-status audit-status-"+String(a.status||"successful").replace(/[^a-z0-9_-]/gi,"-")}>{String(a.status||"successful").replaceAll("_"," ")}</span></div><div className="activity-time">{dateTimeLabel(a.created_at)}</div></div></div>)}{!audit.length&&<div className="record-empty-state">No audit events yet.</div>}</div></section>}

        {active==="Approval & Review"&&(staff?.is_primary_doctor||staff?.role==="associate_doctor")&&<section className="panel"><div className="panel-head"><div><div className="panel-title">{isDoctor?"Doctor approval requests":"My approval requests"}</div><div className="panel-sub">Clinical actions submitted by associate doctors for primary-doctor review</div></div><button className="btn btn-secondary" onClick={async()=>{const r=await api("/api/approval-requests");setApprovalRequests(r.requests??[]);}}>Refresh</button></div>{checkedApproval&&<div className="review-detail-panel" style={{padding:16,marginBottom:16,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-soft,#f8fafc)"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}><div><strong>Submission check · {checkedApproval.title}</strong><div className="form-note">{checkedApproval.request_type} · {dateTimeLabel(checkedApproval.created_at)}</div></div><button className="text-link" onClick={()=>setCheckedApproval(null)}>Close</button></div><div className="form-grid" style={{marginTop:14}}>{Object.entries((checkedApproval.payload??{}) as Record<string,unknown>).map(([key,value])=><div key={key} className="form-field"><span style={{textTransform:"capitalize"}}>{key.replaceAll("_"," ")}</span><div style={{fontSize:13,fontWeight:500,overflowWrap:"anywhere"}}>{value===null||value===undefined||value===""?"—":typeof value==="object"?JSON.stringify(value):String(value)}</div></div>)}</div></div>}<div className="table-wrap"><table className="data-table"><thead><tr><th>Request</th><th>Patient</th><th>Submitted by</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>{approvalRequests.map(item=><tr key={item.id}><td>{item.title}<small>{item.request_type}</small></td><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||"—"}</td><td>{(Array.isArray(item.requester)?item.requester[0]:item.requester)?.full_name||"You"}</td><td>{dateTimeLabel(item.created_at)}</td><td><Status value={item.status}/></td><td>{isDoctor&&item.status==="pending"?<><button className="text-link" onClick={()=>inspectApprovalRequest(item)}><FileCheck size={12}/> Check</button><button className="text-link" style={{marginLeft:10}} onClick={()=>reviewApprovalRequest(item,"approved")}><Check size={12}/> Approve</button><button className="text-link" style={{marginLeft:10,color:"#b42318"}} onClick={()=>reviewApprovalRequest(item,"rejected")}>Reject</button></>:isDoctor&&item.status==="approved"&&item.request_type==="referral"?<button className="text-link" onClick={async()=>{const popup=window.open("about:blank","_blank");try{const result=await api("/api/referrals","POST",{...(item.payload as Record<string,unknown>),patient_id:item.patient_id,approval_request_id:item.id});if(result.download_url&&popup)popup.location.assign(result.download_url);else if(popup)popup.close();if(selectedPatient?.id===item.patient_id)await refreshPatient();}catch(error){if(popup)popup.close();notify(error instanceof Error?error.message:"Unable to open the referral letter.");}}}>Open letter</button>:<span>—</span>}</td></tr>)}{!approvalRequests.length&&<tr><td colSpan={6}><div className="empty-state">No approval requests.</div></td></tr>}</tbody></table></div></section>}{active==="Approval & Review"&&isDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Patient card number changes ({cardRequests.length})</div><div className="panel-sub">Records Staff submissions require doctor approval before the patient card is changed</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Current card</th><th>Requested card</th><th>Submitted</th><th>Decision</th></tr></thead><tbody>{cardRequests.map(request=><tr key={request.id}><td>{patients.find(p=>p.id===request.patient_id)?.full_name||request.patient_id}</td><td>{request.old_card_number}</td><td>{request.new_card_number}</td><td>{dateTimeLabel(request.created_at)}</td><td><button className="text-link" onClick={()=>reviewCardNumber(request.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewCardNumber(request.id,"rejected")}>Reject</button></td></tr>)}{!cardRequests.length&&<tr><td colSpan={5}><div className="empty-state">No patient card changes awaiting approval.</div></td></tr>}</tbody></table></div></section>}

        {active==="Approval & Review"&&isDoctor&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Staff submissions awaiting review</div><div className="panel-sub">Review clinical drafts and approve verified documents and laboratory reports</div></div><button className="btn btn-secondary" onClick={()=>refreshReviews().catch(e=>notify(e.message))}>Refresh queue</button></div><div className="record-section-heading"><div><h3>Clinical consultation drafts ({reviewQueue.encounters.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Presenting complaint</th><th>Submitted</th><th>Action</th></tr></thead><tbody>{reviewQueue.encounters.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.chief_complaint||item.diagnosis||"Clinical consultation draft"}</td><td>{dateTimeLabel(item.encounter_date)}</td><td><button className="text-link" onClick={()=>{const patient=patients.find(p=>p.id===item.patient_id);if(patient){openPatient(patient);selectTab("Consultations");}else notify("Patient record could not be found.");}}>Open for review</button></td></tr>)}{!reviewQueue.encounters.length&&<tr><td colSpan={4}><div className="empty-state">No staff consultation drafts are awaiting review.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Laboratory reports ({reviewQueue.laboratory.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Test</th><th>File</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>{reviewQueue.laboratory.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.test_name}</td><td>{item.original_file_name||"Laboratory report"}</td><td>{dateTimeLabel(item.created_at)}</td><td><button className="text-link" onClick={()=>openPrivateFile(item.id,"laboratory")}><FileCheck size={12}/> Check</button><button className="text-link" style={{marginLeft:12}} onClick={()=>reviewSubmission("laboratory",item.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewSubmission("laboratory",item.id,"rejected")}>Return</button></td></tr>)}{!reviewQueue.laboratory.length&&<tr><td colSpan={5}><div className="empty-state">No laboratory reports are awaiting review.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Patient documents ({reviewQueue.documents.length})</h3></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Document type</th><th>File</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>{reviewQueue.documents.map(item=><tr key={item.id}><td>{(Array.isArray(item.patients)?item.patients[0]:item.patients)?.full_name||item.patient_id}</td><td>{item.document_type}</td><td>{item.original_file_name||"Patient document"}</td><td>{dateTimeLabel(item.created_at)}</td><td><button className="text-link" onClick={()=>openPrivateFile(item.id,"document")}><FileCheck size={12}/> Check</button><button className="text-link" style={{marginLeft:12}} onClick={()=>reviewSubmission("document",item.id,"approved")}>Approve</button><button className="text-link" style={{marginLeft:12,color:"#b42318"}} onClick={()=>reviewSubmission("document",item.id,"rejected")}>Return</button></td></tr>)}{!reviewQueue.documents.length&&<tr><td colSpan={5}><div className="empty-state">No documents are awaiting review.</div></td></tr>}</tbody></table></div></section>}

        {active==="Laboratory"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Laboratory records</div><div className="panel-sub">Find a patient to view and upload their laboratory results</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Phone</th><th></th></tr></thead><tbody>{patients.map(p=><tr key={p.id}><td>{p.full_name}</td><td>{p.card_number}</td><td>{p.phone||"—"}</td><td><button className="text-link" onClick={()=>{openPatient(p);selectTab("Laboratory");}}>Open laboratory <ChevronRight size={13}/></button></td></tr>)}</tbody></table></div></section>}

        {active==="Medical Records"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Medical records index</div><div className="panel-sub">Open a patient to view consultations, diagnoses, medication and documents</div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Date of birth</th><th>Record status</th><th></th></tr></thead><tbody>{patients.map(p=><tr key={p.id}><td>{p.full_name}</td><td>{p.card_number}</td><td>{dateLabel(p.date_of_birth)}</td><td><Status value={p.status}/></td><td><button className="text-link" onClick={()=>openPatient(p)}>Open record <ChevronRight size={13}/></button></td></tr>)}</tbody></table></div></section>}

        {active==="Prescriptions"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Prescription history</div><div className="panel-sub">All issued prescriptions</div></div>{isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("medication")}><Plus size={14}/> Add medication</button>}</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Medication</th><th>Patient</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Date</th><th>Status</th><th>Document</th></tr></thead><tbody>{prescriptions.map(p=><tr key={p.id}><td>{p.medication_name}</td><td>{patients.find(x=>x.id===p.patient_id)?.full_name||p.patient_id}</td><td>{p.dosage||"—"}</td><td>{p.frequency||"—"}</td><td>{p.duration||"—"}</td><td>{dateLabel(p.created_at)}</td><td><Status value={p.status}/></td><td>{isDoctor&&<button className="text-link" onClick={()=>openPrescriptionEdit(p)}>Edit</button>} <button className="text-link" onClick={()=>downloadPrescription(p.id,patients.find(x=>x.id===p.patient_id)?.full_name||"patient")}>PDF</button> <button className="text-link" onClick={()=>printPrescription(p.id)}>Print</button> <button className="text-link" onClick={()=>openPrescriptionEmail(p)}>Email PDF</button></td></tr>)}{!prescriptions.length&&<tr><td colSpan={8}><div className="empty-state">No prescriptions have been issued.</div></td></tr>}</tbody></table></div><div className="record-section-heading"><div><h3>Medication catalogue</h3><p>Doctor-managed reference list for prescriptions</p></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Medication</th><th>Generic / brand</th><th>Strength</th><th>Form</th><th>Route</th><th>Access</th></tr></thead><tbody>{medicationCatalog.map(m=><tr key={m.id}><td>{m.name}</td><td>{m.generic_name||m.brand_name||"—"}</td><td>{m.strength||"—"}</td><td>{m.dosage_form||"—"}</td><td>{m.route||"—"}</td><td>{isDoctor&&<button className="text-link" onClick={async()=>{if(!window.confirm("Deactivate "+m.name+" from the active medication catalogue? Existing prescriptions will be retained."))return;try{await api("/api/medications","PATCH",{id:m.id,is_active:false});await refreshMedicationCatalog();notify("Medication removed from active catalogue.");}catch(e){notify(e instanceof Error?e.message:"Unable to update medication.");}}}>Deactivate</button>}</td></tr>)}{medicationCatalogLoading&&<tr><td colSpan={6}><div className="empty-state">Loading medication catalogue…</div></td></tr>}{!medicationCatalogLoading&&!medicationCatalog.length&&<tr><td colSpan={6}><div className="empty-state">The medication catalogue is empty. The doctor can add entries.</div></td></tr>}</tbody></table></div></section>}

        {active==="Staff & Access"&&<section className="panel"><div className="panel-head"><div><div className="panel-title">Staff accounts</div><div className="panel-sub">Doctor-managed invitations and role-based access</div></div>{isDoctor&&<button className="btn btn-primary" onClick={()=>openModal("staff")}><UserPlus size={14}/> Invite staff</button>}</div>{!isDoctor?<div className="record-empty-state">Staff administration is restricted to the primary doctor.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Access</th></tr></thead><tbody>{staffList.map(s=><tr key={s.id}><td>{s.is_primary_doctor?"Dr. Omololu-Aso":s.full_name}{s.is_primary_doctor&&" · Primary doctor"}</td><td>{s.email}</td><td>{s.role==="associate_doctor"?"Doctor":s.role==="pharmacy_staff"?"Pharmacy":s.role.replaceAll("_"," ")}</td><td><Status value={s.is_active?"active":s.invitation_accepted_at?"inactive":"pending"}/></td><td>{!s.is_primary_doctor&&<div>{(s.is_active||s.invitation_accepted_at)&&<button className="text-link" onClick={async()=>{try{await api("/api/staff","PATCH",{staff_id:s.id,is_active:!s.is_active});await refreshStaff();notify(s.is_active?"Staff access deactivated.":"Staff access reactivated.");}catch(e){notify(e instanceof Error?e.message:"Unable to update access.");}}}>{s.is_active?"Deactivate":"Reactivate"}</button>}<button className="text-link" style={{color:"#b42318",marginLeft:12}} onClick={async()=>{const confirmed=window.confirm(`Permanently delete ${s.full_name} and revoke their account? This cannot be undone.`);if(!confirmed)return;try{await api("/api/staff","DELETE",{staff_id:s.id});await refreshStaff();notify("Staff account permanently deleted.");}catch(e){notify(e instanceof Error?e.message:"Unable to delete staff account.");}}}>Delete</button></div>}</td></tr>)}</tbody></table></div>}</section>}

        {active==="Settings"&&<><section className="panel"><div className="panel-head"><div><div className="panel-title">My profile</div><div className="panel-sub">Your staff account and profile photo</div></div></div><div className="patient-identity"><div className="avatar patient-avatar-large" style={{overflow:"hidden"}}>{profilePhotoUrl?<img src={profilePhotoUrl} alt="Doctor profile" style={{width:"100%",height:"100%",objectFit:"cover"}}/>:initials(staff?.full_name||"Doctor")}</div><div className="patient-identity-copy"><h2>{staff?.full_name||"Doctor"}</h2><div className="patient-meta">{staff?.email} · {staff?.role?.replaceAll("_"," ")}</div><button type="button" className="btn btn-secondary" style={{marginTop:12}} onClick={signOut}><LogOut size={14}/> Log out</button><label className="btn btn-secondary" style={{display:"inline-flex",marginTop:12,cursor:profilePhotoBusy?"wait":"pointer"}}><Upload size={14}/>{profilePhotoBusy?"Uploading…":profilePhotoUrl?"Change profile photo":"Upload profile photo"}<input type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" disabled={profilePhotoBusy} onChange={e=>{uploadDoctorPhoto(e.target.files?.[0]??null);e.currentTarget.value="";}} style={{display:"none"}}/></label><div className="form-note" style={{marginTop:8}}>JPEG, PNG or WebP, maximum 5 MB. Each staff member can update their own photo.</div></div></div><form className="modal-body" onSubmit={saveProfile}><div className="form-grid"><label className="form-field"><span>Full name</span><input className="form-control" value={profileDetails.full_name} onChange={e=>setProfileDetails(v=>({...v,full_name:e.target.value}))} required minLength={2} maxLength={160}/></label><label className="form-field"><span>Phone</span><input className="form-control" value={profileDetails.phone} onChange={e=>setProfileDetails(v=>({...v,phone:e.target.value}))} maxLength={40}/></label><label className="form-field full"><span>Qualifications</span><textarea className="form-control" value={profileDetails.qualifications} onChange={e=>setProfileDetails(v=>({...v,qualifications:e.target.value}))} maxLength={500}/></label><label className="form-field full"><span>Signature</span><textarea className="form-control" value={profileDetails.signature} onChange={e=>setProfileDetails(v=>({...v,signature:e.target.value}))} maxLength={500}/></label></div><div className="modal-actions"><button className="btn btn-primary" type="submit" disabled={profileBusy}>{profileBusy?"Saving…":"Save profile"}</button></div></form></section><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Change password</div><div className="panel-sub">Verify your current password before setting a new one.</div></div></div><form className="modal-body" onSubmit={changePassword}><div className="form-grid"><label className="form-field full"><span>Current password</span><input className="form-control" type="password" value={passwordDetails.current} onChange={e=>setPasswordDetails(v=>({...v,current:e.target.value}))} required autoComplete="current-password"/></label><label className="form-field"><span>New password</span><input className="form-control" type="password" value={passwordDetails.next} onChange={e=>setPasswordDetails(v=>({...v,next:e.target.value}))} required minLength={8} autoComplete="new-password"/></label><label className="form-field"><span>Confirm new password</span><input className="form-control" type="password" value={passwordDetails.confirm} onChange={e=>setPasswordDetails(v=>({...v,confirm:e.target.value}))} required minLength={8} autoComplete="new-password"/></label></div><div className="modal-actions"><button className="btn btn-primary" type="submit" disabled={passwordBusy}>{passwordBusy?"Updating…":"Change password"}</button></div></form></section>{staff?.is_primary_doctor&&<section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Storage status</div><div className="panel-sub">Private file storage for the hospital workspace</div></div></div><div style={{display:"flex",alignItems:"center",gap:9,padding:"4px 0",fontSize:13,fontWeight:700,letterSpacing:"0.06em",color:"#167a43"}}><span aria-hidden="true" style={{width:9,height:9,borderRadius:"50%",background:"#22c55e",display:"inline-block",flexShrink:0}}/>STORAGE ACTIVE</div></section>}{isDoctor&&<><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Hospital website branding</div><div className="panel-sub">Upload the hospital logo used as the website favicon</div></div></div><div className="patient-identity"><div className="avatar patient-avatar-large" style={{overflow:"hidden",background:"#fff"}}>{hospitalLogoUrl?<img src={hospitalLogoUrl} alt="Hospital logo" style={{width:"100%",height:"100%",objectFit:"contain"}}/>:<HeartPulse size={24}/>}</div><div className="patient-identity-copy"><strong>Hospital favicon</strong><div className="form-note" style={{margin:"6px 0 10px"}}>PNG, JPEG, or WebP; square image recommended; maximum 5 MB.</div><label className="btn btn-secondary" style={{display:"inline-flex",cursor:hospitalLogoBusy?"wait":"pointer"}}><Upload size={14}/>{hospitalLogoBusy?"Uploading…":hospitalLogoUrl?"Change hospital logo":"Upload hospital logo"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={hospitalLogoBusy} onChange={e=>{uploadHospitalLogo(e.target.files?.[0]??null);e.currentTarget.value="";}} style={{display:"none"}}/></label></div></div></section></>}{isDoctor&&<><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Clinical note templates</div><div className="panel-sub">Reusable consultation structures</div></div><button className="btn btn-secondary" onClick={()=>openModal("template")}><Plus size={14}/> New template</button></div></section><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title">Questionnaire library</div><div className="panel-sub">Reusable symptom and screening assessments</div></div><button className="btn btn-secondary" onClick={()=>openModal("questionnaire")}><Plus size={14}/> New questionnaire</button></div></section></>}</>}
      </div>
    </main>

    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><form className={`modal${modal==="prescription"?" modal-prescription":""}`} onSubmit={submitModal}>
      <div className="modal-head"><h2>{modal==="patient"?"Register patient":modal==="edit-patient"?"Edit patient details":modal==="edit-encounter"?"Edit consultation":modal==="appointment"?"Schedule appointment":modal==="edit-appointment"?"Reschedule appointment":modal==="encounter"?"New consultation":modal==="vitals"?"Record vital signs":modal==="prescription"?"New prescription":modal==="edit-prescription"?"Edit prescription":modal==="medication"?"Add medication to catalogue":modal==="referral-letter"?(form.document_id?"Edit referral letter":"Create referral letter"):modal==="allergy"?"Record allergy":modal==="condition"?"Add clinical condition":modal==="family-history"?"Add family history":modal==="diagnosis"?"Add diagnosis":modal==="staff"?"Invite staff member":modal==="questionnaire"?"Create questionnaire":modal==="template"?"Create note template":modal==="laboratory"?"Upload laboratory result":modal==="document"?"Add patient document":modal==="questionnaire-response"?"Complete questionnaire":form.document_type==="prescription"?"Email prescription PDF":"Email medical record"}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={()=>setModal(null)}><X size={16}/></button></div>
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
        {modal==="appointment"&&<div className="form-grid"><label className="form-field full"><span>Patient name *</span><input className="form-control" required value={form.patient_name_query??patients.find(p=>p.id===(form.patient_id||selectedPatient?.id))?.full_name??""} onFocus={()=>setAppointmentSuggestionsOpen(true)} onChange={e=>{const name=e.target.value;const match=patients.find(p=>p.full_name.toLowerCase()===name.trim().toLowerCase()||p.card_number.toLowerCase()===name.trim().toLowerCase());setForm(v=>({...v,patient_name_query:name,patient_id:match?.id||""}));setAppointmentSuggestionsOpen(!match);}} placeholder="Type a patient name or card number to see suggestions"/><small className="rich-text-hint">Start typing a name or card number and choose a matching patient.</small>{appointmentSuggestionsOpen&&String(form.patient_name_query||"").trim().length>0&&<div className="autocomplete-suggestions" role="listbox">{patients.filter(p=>p.full_name.toLowerCase().includes(String(form.patient_name_query).trim().toLowerCase())||p.card_number.toLowerCase().includes(String(form.patient_name_query).trim().toLowerCase())).slice(0,6).map(p=><button type="button" key={p.id} role="option" onClick={()=>{setForm(v=>({...v,patient_id:p.id,patient_name_query:p.full_name}));setAppointmentSuggestionsOpen(false);}}><strong>{p.full_name}</strong><small>{p.card_number}</small></button>)}{patients.filter(p=>p.full_name.toLowerCase().includes(String(form.patient_name_query).trim().toLowerCase())||p.card_number.toLowerCase().includes(String(form.patient_name_query).trim().toLowerCase())).length===0&&<small>No matching patient found.</small>}</div>}</label><Field label="Appointment date and time" value={form.scheduled_at||localDateTime()} onChange={v=>setValue("scheduled_at",v)} type="datetime-local" required/><div className="form-note full"><strong>Appointment timetable for this date</strong><div className="appointment-form-timetable">{appointments.filter(a=>hospitalDateString(new Date(a.scheduled_at))===(form.scheduled_at||localDateTime()).slice(0,10)).sort((a,b)=>a.scheduled_at.localeCompare(b.scheduled_at)).map(a=><div key={a.id}>{new Date(a.scheduled_at).toLocaleTimeString("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})} · {a.patients?.full_name||"Booked appointment"} · {a.duration_minutes} min</div>)}{!appointments.some(a=>hospitalDateString(new Date(a.scheduled_at))===(form.scheduled_at||localDateTime()).slice(0,10))&&<span>No appointments booked for this date yet.</span>}</div></div><Field label="Duration (minutes)" value={form.duration_minutes||"30"} onChange={v=>setValue("duration_minutes",v)} type="number"/><Field label="Reason for visit" value={form.reason||""} onChange={v=>setValue("reason",v)}/><Area label="Appointment notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {(modal==="encounter"||modal==="edit-encounter")&&<div className="form-grid">{noteTemplates.length>0&&<label className="form-field full"><span>Apply a clinical note template</span><select className="form-control" defaultValue="" onChange={e=>{const t=noteTemplates.find(x=>x.id===e.target.value);if(t){const d=t.content||{};setForm(v=>({...v,chief_complaint:d.chief_complaint||v.chief_complaint||"",history_of_present_illness:d.history||v.history_of_present_illness||"",examination_notes:d.examination||v.examination_notes||"",assessment:d.assessment||v.assessment||"",treatment_plan:d.plan||v.treatment_plan||""}));}}}><option value="">Choose a template</option>{noteTemplates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}<RichTextArea label="Presenting complaint" value={form.chief_complaint||""} onChange={v=>setValue("chief_complaint",v)}/><RichTextArea label="History of present illness" value={form.history_of_present_illness||""} onChange={v=>setValue("history_of_present_illness",v)}/><RichTextArea label="Review of systems" value={form.review_of_systems||""} onChange={v=>setValue("review_of_systems",v)}/><RichTextArea label="Physical examination" value={form.examination_notes||""} onChange={v=>setValue("examination_notes",v)}/><RichTextArea label="Assessment" value={form.assessment||""} onChange={v=>setValue("assessment",v)}/><Area label="Diagnosis" value={form.diagnosis||""} onChange={v=>setValue("diagnosis",v)}/><RichTextArea label="Treatment plan" value={form.treatment_plan||""} onChange={v=>setValue("treatment_plan",v)}/><Field label="Follow-up date" value={form.follow_up_date||""} onChange={v=>setValue("follow_up_date",v)} type="date"/></div>}
        {modal==="vitals"&&<div className="form-grid"><Field label="Height (cm)" value={form.height_cm||""} onChange={v=>setValue("height_cm",v)} type="number"/><Field label="Weight (kg)" value={form.weight_kg||""} onChange={v=>setValue("weight_kg",v)} type="number"/><Field label="Temperature (°C)" value={form.temperature_c||""} onChange={v=>setValue("temperature_c",v)} type="number"/><Field label="Systolic BP" value={form.systolic_bp||""} onChange={v=>setValue("systolic_bp",v)} type="number"/><Field label="Diastolic BP" value={form.diastolic_bp||""} onChange={v=>setValue("diastolic_bp",v)} type="number"/><Field label="Pulse (bpm)" value={form.pulse_bpm||""} onChange={v=>setValue("pulse_bpm",v)} type="number"/><Field label="Respiratory rate" value={form.respiratory_rate||""} onChange={v=>setValue("respiratory_rate",v)} type="number"/><Field label="Oxygen saturation (%)" value={form.oxygen_saturation||""} onChange={v=>setValue("oxygen_saturation",v)} type="number"/><Field label="Blood glucose" value={form.blood_glucose||""} onChange={v=>setValue("blood_glucose",v)} type="number"/><Area label="Measurement notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {(modal==="prescription"||modal==="edit-prescription")&&<div className="form-grid"><label className="form-field full"><span>Patient *</span><select className="form-control" value={selectedPrescriptionPatient?.id||""} onChange={e=>setSelectedPrescriptionPatient(patients.find(p=>p.id===e.target.value)||null)} required><option value="">Choose the patient to prescribe to</option>{patients.filter(p=>!prescriptionPatientQuery.trim()||(p.full_name+" "+p.card_number).toLowerCase().includes(prescriptionPatientQuery.toLowerCase())).map(p=><option key={p.id} value={p.id}>{p.full_name} · {p.card_number}</option>)}</select><input className="form-control" value={prescriptionPatientQuery} onChange={e=>{setPrescriptionPatientQuery(e.target.value);setSelectedPrescriptionPatient(null);}} placeholder="Filter patients by name or card number"/><small className="rich-text-hint">Choose the patient. Then click directly on the prescription paper and type naturally.</small></label>{noteTemplates.some(t=>t.category==="prescription")&&<label className="form-field full"><span>Use a saved prescription template</span><select className="form-control" defaultValue="" onChange={event=>{const item=noteTemplates.find(t=>t.id===event.target.value);if(item){const content=item.content||{};const text=[content.medication_name,content.dosage&&"Dosage: "+content.dosage,content.route&&"Route: "+content.route,content.frequency&&"Frequency: "+content.frequency,content.duration&&"Duration: "+content.duration,content.quantity&&"Quantity: "+content.quantity,content.instructions].filter(Boolean).join("\n");setForm(current=>({...current,...content,instructions:text,medication_name:String(content.medication_name||text.split("\n")[0]||"Prescription")}));}}}><option value="">Choose a saved prescription</option>{noteTemplates.filter(t=>t.category==="prescription").map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}{allergies.length>0&&<div className="notice full">Allergy records exist for this patient: {allergies.map(a=>a.allergen).join(", ")}. Check for contraindications before prescribing.</div>}<Field label="Medication name" value={form.medication_name||""} onChange={v=>setValue("medication_name",v)} required/><Field label="Dosage" value={form.dosage||""} onChange={v=>setValue("dosage",v)} placeholder="e.g. 500 mg"/><Field label="Route" value={form.route||""} onChange={v=>setValue("route",v)} options={["Oral","Intravenous","Intramuscular","Subcutaneous","Topical","Inhaled","Ophthalmic","Otic","Rectal","Other"]}/><Field label="Frequency" value={form.frequency||""} onChange={v=>setValue("frequency",v)} placeholder="e.g. Twice daily"/><Field label="Duration" value={form.duration||""} onChange={v=>setValue("duration",v)} placeholder="e.g. 5 days"/><Field label="Quantity" value={form.quantity||""} onChange={v=>setValue("quantity",v)} placeholder="e.g. 10 tablets"/><Field label="Refills" value={form.refills||"0"} onChange={v=>setValue("refills",v)} type="number"/><Area label="Instructions" value={form.instructions||""} onChange={v=>setValue("instructions",v)} placeholder="Include any additional administration instructions."/><div className="full prescription-editor-wrap"><div className="prescription-paper" dir="ltr" style={{boxSizing:"border-box",width:"100%",maxWidth:720,minHeight:780,background:"#fff",color:"#20252b",border:"1px solid #333",padding:"24px 34px",fontFamily:"Arial, sans-serif",fontSize:10,boxShadow:"0 2px 12px rgba(20,40,60,.12)",direction:"ltr",textAlign:"left"}}><div style={{textAlign:"center",fontWeight:800,fontSize:20,letterSpacing:".3px",marginBottom:4}}>OMOLOLU HOSPITAL</div><div style={{textAlign:"center",fontSize:7.5,lineHeight:1.4}}>The Beacon Plaza, Opposite Grandmart Store, Akobo Ojuirin, Ibadan, Oyo State, Nigeria<br/>Tel: +234 806 748 9645, +234 803 377 0933<br/>Email: info@omololuhospital.com</div><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:15,marginBottom:9,fontSize:10}}><strong>Prescription form</strong><span>Date: {new Date().toLocaleDateString("en-NG")}</span></div><div style={{border:"1px solid #333",minHeight:445,position:"relative"}}><div style={{height:29,borderBottom:"1px solid #333",display:"flex",alignItems:"center",padding:"0 7px",gap:12}}><span>Clinic: __________</span><span>Age: {selectedPrescriptionPatient?.date_of_birth?ageOf(selectedPrescriptionPatient.date_of_birth):"—"}</span><span>Patient&apos;s No: {selectedPrescriptionPatient?.card_number||"________"}</span></div><div style={{height:27,borderBottom:"1px solid #333",display:"flex",alignItems:"center",padding:"0 7px",gap:20}}><span>Surname: {selectedPrescriptionPatient?.full_name.trim().split(/\s+/)[0]||"________"}</span><span>Other name(s): {selectedPrescriptionPatient?.full_name.trim().split(/\s+/).slice(1).join(" ")||"________"}</span></div><div className="prescription-format-toolbar"><button type="button" title="Bold (Ctrl+B)" onMouseDown={e=>e.preventDefault()} onClick={()=>{const el=document.querySelector(".prescription-writing") as HTMLDivElement|null;el?.focus();document.execCommand("bold",false);}}>B</button><button type="button" title="Underline (Ctrl+U)" onMouseDown={e=>e.preventDefault()} onClick={()=>{const el=document.querySelector(".prescription-writing") as HTMLDivElement|null;el?.focus();document.execCommand("underline",false);}}><u>U</u></button><span>Tab inserts an indent · Ctrl+B bold · Ctrl+U underline</span></div><div ref={prescriptionEditorRef} className="prescription-writing" contentEditable suppressContentEditableWarning role="textbox" aria-label="Prescription writing area" aria-multiline="true" dir="ltr" data-placeholder="Click here and start typing your prescription…" onInput={event=>{const editor=event.currentTarget;const html=editor.innerHTML;const text=editor.innerText.replace(/\u00a0/g," ");const firstLine=text.split(/\r?\n/).map(line=>line.trim()).find(Boolean)||"";const medicationName=firstLine.length>=2?firstLine:"";setForm(current=>({...current,instructions:html,medication_name:medicationName}));}} onKeyDown={event=>{if(event.key==="Tab"){event.preventDefault();document.execCommand("insertText",false,"    ");}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="b"){event.preventDefault();document.execCommand("bold",false);}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="u"){event.preventDefault();document.execCommand("underline",false);}}} style={{boxSizing:"border-box",width:"100%",minHeight:590,padding:"18px 14px",outline:"none",direction:"ltr",unicodeBidi:"plaintext",writingMode:"horizontal-tb",textAlign:"left",whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontFamily:"Arial, sans-serif",fontSize:12,lineHeight:1.65,cursor:"text"}}></div></div><div style={{display:"flex",gap:10,marginTop:18,fontSize:7,textAlign:"center"}}><div style={{flex:1,borderTop:"1px solid #333",paddingTop:5}}>Full name of Physician</div><div style={{flex:1,borderTop:"1px solid #333",paddingTop:5}}>Dr&apos;s Signature/GNO</div><div style={{flex:1,borderTop:"1px solid #333",paddingTop:5}}>Pharmacist&apos;s Signature</div></div></div></div><p className="rich-text-hint full">Click inside the prescription area to type. Text flows left-to-right, and the larger writing area supports normal keyboard editing. The printed prescription keeps the original paper layout.</p></div>}
        {modal==="medication"&&<div className="form-grid"><Field label="Medication name" value={form.name||""} onChange={v=>setValue("name",v)} required/><Field label="Generic name" value={form.generic_name||""} onChange={v=>setValue("generic_name",v)}/><Field label="Brand name" value={form.brand_name||""} onChange={v=>setValue("brand_name",v)}/><Field label="Strength" value={form.strength||""} onChange={v=>setValue("strength",v)} placeholder="e.g. 500 mg"/><Field label="Dosage form" value={form.dosage_form||""} onChange={v=>setValue("dosage_form",v)} options={["","Tablet","Capsule","Syrup","Suspension","Injection","Cream","Ointment","Drops","Inhaler","Other"]}/><Field label="Usual route" value={form.route||""} onChange={v=>setValue("route",v)} options={["","Oral","Topical","Intravenous","Intramuscular","Subcutaneous","Inhalation","Other"]}/><Area label="Catalogue notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="allergy"&&<div className="form-grid"><Field label="Allergen" value={form.allergen||""} onChange={v=>setValue("allergen",v)} required/><Field label="Reaction" value={form.reaction||""} onChange={v=>setValue("reaction",v)}/><Field label="Severity" value={form.severity||"unknown"} onChange={v=>setValue("severity",v)} options={["unknown","mild","moderate","severe"]}/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="condition"&&<div className="form-grid"><Field label="Condition" value={form.condition_name||""} onChange={v=>setValue("condition_name",v)} required/><Field label="Clinical code" value={form.code||""} onChange={v=>setValue("code",v)}/><Field label="Category" value={form.category||""} onChange={v=>setValue("category",v)}/><Field label="Onset date" value={form.onset_date||""} onChange={v=>setValue("onset_date",v)} type="date"/><Field label="Status" value={form.status||"active"} onChange={v=>setValue("status",v)} options={["active","resolved","inactive"]}/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="family-history"&&<div className="form-grid"><Field label="Relationship" value={form.relationship||"Father"} onChange={v=>setValue("relationship",v)} options={["Father","Mother","Sibling","Grandparent","Child","Aunt / Uncle","Other"]}/><Field label="Family member name" value={form.family_member_name||""} onChange={v=>setValue("family_member_name",v)}/><Field label="Condition / disease" value={form.condition_name||""} onChange={v=>setValue("condition_name",v)} required/><Field label="Age at diagnosis" value={form.age_at_diagnosis||""} onChange={v=>setValue("age_at_diagnosis",v)} type="number"/><Area label="Notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="diagnosis"&&<div className="form-grid"><Field label="Diagnosis" value={form.diagnosis_name||""} onChange={v=>setValue("diagnosis_name",v)} required/>{diagnosisSuggestions.length>0&&<div className="diagnosis-suggestions full">{diagnosisSuggestions.map(d=><button type="button" key={d.id} onClick={()=>{setForm(v=>({...v,diagnosis_name:d.name,code:d.code||""}));setDiagnosisSuggestions([]);}}><strong>{d.name}</strong><small>{d.code} · {d.category}</small></button>)}</div>}<Field label="Diagnosis code" value={form.code||""} onChange={v=>setValue("code",v)}/><Field label="Primary diagnosis" value={form.is_primary||"false"} onChange={v=>setValue("is_primary",v)} options={["false","true"]}/><Area label="Clinical notes" value={form.notes||""} onChange={v=>setValue("notes",v)}/></div>}
        {modal==="referral-letter"&&<div className="form-grid"><div className="full"><LetterheadEditor value={form.letter_html||""} onChange={html=>setValue("letter_html",html)}/></div></div>}
        {modal==="email"&&<div className="form-grid"><Field label="Recipient email address" value={form.recipient_email||""} onChange={v=>setValue("recipient_email",v)} type="email" required/><Field label="Email subject" value={form.email_subject||""} onChange={v=>setValue("email_subject",v)} required/><Area label="Message" value={form.email_message||""} onChange={v=>setValue("email_message",v)}/>{form.document_type!=="prescription"&&<label className="form-field full"><span><input type="checkbox" checked={form.include_laboratory_zip==="true"} onChange={e=>setValue("include_laboratory_zip",e.target.checked?"true":"false")}/> Include approved laboratory results and patient documents as a ZIP attachment</span></label>}<div className="form-note full"><strong>Attachments:</strong> {form.document_type==="prescription"?"Selected prescription PDF":"Complete patient medical record PDF"+(form.include_laboratory_zip==="true"?" plus approved laboratory and patient documents ZIP":"")}<br/>The recipient is automatically filled from the patient&apos;s saved profile email. You can edit it, but for privacy it must match the email saved in the patient profile. If no email is shown, update the patient profile first. The PDF is generated and attached automatically.</div></div>}
        {modal==="staff"&&<div className="form-grid"><Field label="Full name" value={form.full_name||""} onChange={v=>setValue("full_name",v)} required/><Field label="Email address" value={form.email||""} onChange={v=>setValue("email",v)} type="email" required/><Field label="Role" value={form.role||"records_staff"} onChange={v=>setValue("role",v)} options={["records_staff","laboratory_staff","receptionist","nurse","associate_doctor","pharmacy_staff"]}/><p className="form-note full">The staff member will receive an invitation through the configured Supabase Auth email service.</p></div>}
        {modal==="questionnaire-response"&&<div className="form-grid"><Field label="Questionnaire" value={form.questionnaire_id||""} onChange={v=>setValue("questionnaire_id",v)} options={questionnaires.map(q=>q.id)}/>{(questionnaires.find(q=>q.id===form.questionnaire_id)?.schema??[]).map((question:{id:string;label:string;required?:boolean})=><Field key={question.id} label={question.label} value={form["answer_"+question.id]||""} onChange={v=>setValue("answer_"+question.id,v)} required={Boolean(question.required)}/>)}<Field label="Overall severity" value={form.severity||"Not assessed"} onChange={v=>setValue("severity",v)} options={["Not assessed","Mild","Moderate","Severe"]}/></div>}
        {modal==="questionnaire"&&<div className="form-grid"><Field label="Questionnaire title" value={form.title||""} onChange={v=>setValue("title",v)} required/><Field label="Description" value={form.description||""} onChange={v=>setValue("description",v)}/><Area label="Questions (one per line)" value={form.questions||""} onChange={v=>setValue("questions",v)} placeholder={"Describe your symptoms\nWhen did they begin?\nHow severe are they?"}/></div>}
        {modal==="template"&&<div className="form-grid"><Field label="Template name" value={form.name||""} onChange={v=>setValue("name",v)} required/><Field label="Category" value={form.category||"consultation"} onChange={v=>setValue("category",v)} options={["consultation","follow_up","review","discharge","referral","prescription"]}/>{form.category==="prescription"?<><Field label="Medication name" value={form.medication_name||""} onChange={v=>setValue("medication_name",v)}/><Field label="Dosage" value={form.dosage||""} onChange={v=>setValue("dosage",v)}/><Field label="Route" value={form.route||""} onChange={v=>setValue("route",v)}/><Field label="Frequency" value={form.frequency||""} onChange={v=>setValue("frequency",v)}/><Field label="Duration" value={form.duration||""} onChange={v=>setValue("duration",v)}/><Field label="Quantity" value={form.quantity||""} onChange={v=>setValue("quantity",v)}/><Field label="Refills" value={form.refills||"0"} onChange={v=>setValue("refills",v)}/><Area label="Instructions" value={form.instructions||""} onChange={v=>setValue("instructions",v)}/></>:form.category==="referral"?<><Field label="Receiving facility" value={form.facility||""} onChange={v=>setValue("facility",v)}/><Field label="Attention / clinician" value={form.recipient||""} onChange={v=>setValue("recipient",v)}/><Field label="Working diagnosis" value={form.diagnosis||""} onChange={v=>setValue("diagnosis",v)}/><Area label="Reason for referral" value={form.reason||""} onChange={v=>setValue("reason",v)}/><Area label="Clinical summary" value={form.summary||""} onChange={v=>setValue("summary",v)}/></>:<><RichTextArea label="Presenting complaint prompt" value={form.chief_complaint||""} onChange={v=>setValue("chief_complaint",v)}/><RichTextArea label="History prompt" value={form.history||""} onChange={v=>setValue("history",v)}/><RichTextArea label="Examination prompt" value={form.examination||""} onChange={v=>setValue("examination",v)}/><RichTextArea label="Assessment prompt" value={form.assessment||""} onChange={v=>setValue("assessment",v)}/><RichTextArea label="Treatment plan prompt" value={form.plan||""} onChange={v=>setValue("plan",v)}/></>}</div>}
        {(modal==="laboratory"||modal==="document")&&<div className="form-grid">{modal==="laboratory"?<><Field label="Test name" value={form.test_name||""} onChange={v=>setValue("test_name",v)} required/><Field label="Category" value={form.category||""} onChange={v=>setValue("category",v)}/><Field label="Laboratory name" value={form.laboratory_name||""} onChange={v=>setValue("laboratory_name",v)}/><Field label="Result date" value={form.result_date||localDateString()} onChange={v=>setValue("result_date",v)} type="date"/></>:<><Field label="Document category" value={form.document_type||"General"} onChange={v=>setValue("document_type",v)} options={["General","Referral","Discharge summary","Imaging","Consent","Medical report","Other"]}/><Field label="Description" value={form.description||""} onChange={v=>setValue("description",v)}/></>}<label className="form-field full"><span>{modal==="laboratory"?"Select PDF only (max 15 MB)":"Select PDF, PNG or JPEG (max 15 MB)"}</span><input className="form-control" type="file" accept={modal==="laboratory"?".pdf,application/pdf":".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"} onChange={e=>setFile(e.target.files?.[0]??null)} required/></label><p className="form-note full">The file is uploaded to private storage and is accessible only after staff authorization.</p></div>}
      </div>
      <div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={()=>setModal(null)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy?"Sending…":modal==="laboratory"||modal==="document"?"Upload securely":modal==="email"?"Send email":modal==="referral-letter"?(form.document_id?"Save changes & Download PDF":"Save & Download PDF"):"Save"}</button></div>
    </form></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}