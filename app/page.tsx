"use client";

import { useMemo, useState } from "react";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, Bell, CalendarDays,
  Check, ChevronDown, ClipboardList, Clock3, FilePlus2, FileText, FlaskConical,
  HeartPulse, LayoutDashboard, LogOut, Menu, MoreHorizontal, Plus, Search,
  Settings2, ShieldCheck, Stethoscope, Upload, UserCog, UserPlus, Users,
  X, Mail, Printer, ChevronRight, FolderHeart, ScanSearch
} from "lucide-react";

type Patient = {
  id: string; name: string; age: number; gender: string; phone: string;
  category: "Individual" | "Family"; familyRelationship?: string; status: "Active" | "Review";
  lastVisit: string; initials: string;
};

const initialPatients: Patient[] = [
  { id: "4364-523a", name: "Adebayo Johnson", age: 52, gender: "Male", phone: "+234 803 000 1122", category: "Family", status: "Active", lastVisit: "12 Nov 2026", initials: "AJ" },
  { id: "4364-523b", name: "Adebayo Folake", age: 47, gender: "Female", phone: "+234 803 000 1123", category: "Family", status: "Active", lastVisit: "12 Nov 2026", initials: "AF" },
  { id: "4364-523c", name: "Adebayo David", age: 18, gender: "Male", phone: "+234 803 000 1124", category: "Family", status: "Review", lastVisit: "08 Nov 2026", initials: "AD" },
  { id: "OH-002184", name: "Grace Oluwatoyin", age: 34, gender: "Female", phone: "+234 806 111 2200", category: "Individual", status: "Active", lastVisit: "11 Nov 2026", initials: "GO" },
  { id: "OH-002183", name: "Samuel Adekunle", age: 61, gender: "Male", phone: "+234 809 333 4411", category: "Individual", status: "Active", lastVisit: "10 Nov 2026", initials: "SA" },
];

const appointments = [
  { time: "09:00 AM", name: "Grace Oluwatoyin", type: "Follow-up consultation", doctor: "Dr. Omololu", status: "Checked in" },
  { time: "10:30 AM", name: "Adebayo Johnson", type: "General consultation", doctor: "Dr. Omololu", status: "Confirmed" },
  { time: "11:15 AM", name: "Samuel Adekunle", type: "Blood pressure review", doctor: "Dr. Omololu", status: "Confirmed" },
  { time: "01:00 PM", name: "Adebayo Folake", type: "Routine check-up", doctor: "Dr. Omololu", status: "Pending" },
];

const navGroups = [
  { label: "WORKSPACE", items: [
    { key: "Overview", icon: LayoutDashboard },
    { key: "Patients", icon: Users, count: "248" },
    { key: "Appointments", icon: CalendarDays, count: "6" },
  ]},
  { label: "CLINICAL", items: [
    { key: "Laboratory", icon: FlaskConical },
    { key: "Medical Records", icon: FolderHeart },
    { key: "Prescriptions", icon: ClipboardList },
  ]},
  { label: "MANAGEMENT", items: [
    { key: "Staff & Access", icon: UserCog },
    { key: "Settings", icon: Settings2 },
  ]},
];

function initials(name: string) {
  return name.split(" ").slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function StatusPill({ children }: { children: string }) {
  const cls = children === "Active" || children === "Checked in" || children === "Completed"
    ? "pill pill-green" : children === "Review" || children === "Pending" ? "pill pill-amber" : "pill pill-blue";
  return <span className={cls}><span>•</span>{children}</span>;
}

export default function Home() {
  const [active, setActive] = useState("Overview");
  const [patients, setPatients] = useState(initialPatients);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<"patient" | "lab" | "staff" | null>(null);
  const [toast, setToast] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [patientRecordTab, setPatientRecordTab] = useState("Summary");
  const [clinicalNote, setClinicalNote] = useState("");
  const [diagnosisText, setDiagnosisText] = useState("");
  const [prescriptionText, setPrescriptionText] = useState("");
  const [savedNotes, setSavedNotes] = useState<string[]>([]);
  const [savedDiagnoses, setSavedDiagnoses] = useState<string[]>([]);
  const [savedPrescriptions, setSavedPrescriptions] = useState<string[]>([]);
  const [patientType, setPatientType] = useState<"Individual" | "Family">("Individual");
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [patientGender, setPatientGender] = useState("Female");
  const [familyNumber, setFamilyNumber] = useState("4364-524");
  const [familySuffix, setFamilySuffix] = useState("a");
  const [familyRelationship, setFamilyRelationship] = useState("Father");
  const [individualCardNumber, setIndividualCardNumber] = useState("OH-002185");
  const [labFile, setLabFile] = useState("");
  const [labPatient, setLabPatient] = useState("");
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");

  const filteredPatients = useMemo(() => patients.filter((patient) =>
    [patient.name, patient.id, patient.phone].some((value) => value.toLowerCase().includes(query.toLowerCase()))
  ), [patients, query]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2800);
  }

  function addPatient() {
    if (!patientName.trim() || !patientAge.trim()) {
      notify("Please complete the patient's name and age.");
      return;
    }
    const id = patientType === "Family" ? familyNumber.trim() + familySuffix : individualCardNumber.trim();
    if (!id || (patientType === "Family" && !familyNumber.trim())) { notify("Enter a valid patient card number."); return; }
    if (patients.some((p) => p.id.toLowerCase() === id.toLowerCase())) { notify("That card number already exists in this demo."); return; }
    const patient: Patient = {
      id, name: patientName.trim(), age: Number(patientAge), gender: patientGender,
      phone: patientPhone || "Not provided", category: patientType, familyRelationship: patientType === "Family" ? familyRelationship : undefined, status: "Active",
      lastVisit: "New registration", initials: initials(patientName),
    };
    setPatients((current) => [patient, ...current]);
    setModal(null);
    setPatientName(""); setPatientPhone(""); setPatientAge("");
    notify("Patient added to the demonstration workspace.");
  }

  function resetPatientForm() {
    setPatientName(""); setPatientPhone(""); setPatientAge("");
    setPatientType("Individual"); setFamilyNumber("4364-524"); setFamilySuffix("a"); setFamilyRelationship("Father"); setIndividualCardNumber("OH-002185");
  }

  const pageTitle = active === "Overview" ? "Good morning, Doctor" : active;
  const pageDescription: Record<string, string> = {
    Overview: "Here is what is happening across your hospital today.",
    Patients: "Search, register and manage individual and family patient profiles.",
    Appointments: "Review today's bookings and appointment activity.",
    Laboratory: "Manage laboratory requests and uploaded patient results.",
    "Medical Records": "Access consultations, diagnoses, treatment notes and patient documents.",
    Prescriptions: "Review prescription history and medication records.",
    "Staff & Access": "Manage staff accounts and their access permissions.",
    Settings: "Manage hospital preferences and protected system settings.",
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">OH</div>
          <div><div className="brand-name">Omololu Health Desk</div><div className="brand-sub">Clinical workspace</div></div>
        </div>
        {navGroups.map((group) => <div key={group.label}>
          <div className="nav-label">{group.label}</div>
          <div className="nav-list">
            {group.items.map((item) => {
              const Icon = item.icon;
              return <button key={item.key} className={`nav-item ${active === item.key ? "active" : ""}`}
                onClick={() => { setActive(item.key); setMobileOpen(false); setSelectedPatient(null); }}>
                <Icon size={16} strokeWidth={1.8}/><span>{item.key}</span>
                {"count" in item && <span className="nav-count">{item.count}</span>}
              </button>;
            })}
          </div>
        </div>)}
        <div className="sidebar-bottom">
          <div className="security-note">
            <strong><ShieldCheck size={14}/> Private workspace</strong>
            <p>Access is restricted to authorized hospital personnel. All actions will be audited when connected.</p>
          </div>
          <div className="profile-mini">
            <div className="avatar">DO</div>
            <div><div className="profile-name">Dr. Omololu</div><div className="profile-role">Doctor · Administrator</div></div>
            <button className="icon-btn" style={{marginLeft:"auto",background:"transparent",border:0,color:"#9fb4bd"}} aria-label="Sign out" onClick={() => notify("Authentication will be enabled with the Supabase integration.")}><LogOut size={15}/></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            <button className="icon-btn mobile-menu" aria-label="Open menu" onClick={() => setMobileOpen(!mobileOpen)}><Menu size={17}/></button>
            <div className="crumb">Omololu Hospital <span style={{margin:"0 8px",color:"#c2cbd0"}}>/</span> <strong>{active}</strong></div>
          </div>
          <div className="top-actions">
            <label className="search-box"><Search size={15}/><input value={query} onChange={(e) => {setQuery(e.target.value); if (e.target.value) setActive("Patients");}} placeholder="Search patients, card number..."/></label>
            <button className="icon-btn" aria-label="Notifications" onClick={() => notify("You are all caught up on the demo workspace.")}><Bell size={16}/><span className="notify-dot"/></button>
            <div className="avatar" style={{width:34,height:34}}>DO</div>
          </div>
        </header>

        <div className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">{active === "Overview" ? "THURSDAY, 13 NOVEMBER 2026" : "OMOLOLU HOSPITAL · HEALTH DESK"}</div>
              <h1 className="page-title">{pageTitle}</h1>
              <p className="page-subtitle">{pageDescription[active]}</p>
            </div>
            <div className="toolbar">
              {active === "Patients" && <button className="btn btn-primary" onClick={() => setModal("patient")}><Plus size={15}/> Register patient</button>}
              {active === "Laboratory" && <button className="btn btn-primary" onClick={() => setModal("lab")}><Upload size={15}/> Upload result</button>}
              {active === "Staff & Access" && <button className="btn btn-primary" onClick={() => setModal("staff")}><UserPlus size={15}/> Add staff</button>}
              {active === "Overview" && <button className="btn btn-primary" onClick={() => setModal("patient")}><Plus size={15}/> New patient</button>}
              {active === "Medical Records" && <button className="btn btn-secondary" onClick={() => notify("Choose a patient to view or export their record.")}><FilePlus2 size={15}/> New record</button>}
            </div>
          </div>

          {active === "Overview" && <>
            <div className="stats-grid">
              <div className="stat-card"><div className="stat-top">Total patients <span className="stat-icon"><Users size={16}/></span></div><div className="stat-value">248</div><div className="stat-foot"><span>+12</span> registered this month</div></div>
              <div className="stat-card"><div className="stat-top">Appointments today <span className="stat-icon"><CalendarDays size={16}/></span></div><div className="stat-value">06</div><div className="stat-foot"><span>4 confirmed</span> · 2 awaiting</div></div>
              <div className="stat-card"><div className="stat-top">Lab results <span className="stat-icon"><FlaskConical size={16}/></span></div><div className="stat-value">14</div><div className="stat-foot">Uploaded this month</div></div>
              <div className="stat-card"><div className="stat-top">Records updated <span className="stat-icon"><FileText size={16}/></span></div><div className="stat-value">32</div><div className="stat-foot">During the last 7 days</div></div>
            </div>
            <div className="content-grid">
              <section className="panel">
                <div className="panel-head"><div><div className="panel-title">Recent patients</div><div className="panel-sub">Recently accessed patient profiles</div></div><button className="text-link" onClick={() => setActive("Patients")}>View all <ArrowRight size={12} style={{verticalAlign:"middle"}}/></button></div>
                <div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Last visit</th><th>Status</th></tr></thead><tbody>
                  {patients.slice(0,4).map((p) => <tr key={p.id} onClick={() => {setSelectedPatient(p);setActive("Patients");}} style={{cursor:"pointer"}}><td><div className="patient-cell"><div className="tiny-avatar">{p.initials}</div><div><strong>{p.name}</strong><small>{p.age} yrs · {p.gender}</small></div></div></td><td>{p.id}</td><td>{p.lastVisit}</td><td><StatusPill>{p.status}</StatusPill></td></tr>)}
                </tbody></table></div>
              </section>
              <div style={{display:"grid",gap:16,alignContent:"start"}}>
                <section className="panel"><div className="panel-head"><div><div className="panel-title">Quick actions</div><div className="panel-sub">Common clinical tasks</div></div></div>
                  <div className="quick-grid">
                    <button className="quick-action" onClick={() => setModal("patient")}><UserPlus size={17}/><strong>Register patient</strong><span>Create a new profile</span></button>
                    <button className="quick-action" onClick={() => setActive("Appointments")}><CalendarDays size={17}/><strong>Appointments</strong><span>View daily schedule</span></button>
                    <button className="quick-action" onClick={() => setModal("lab")}><Upload size={17}/><strong>Upload lab result</strong><span>Add a patient result</span></button>
                    <button className="quick-action" onClick={() => setActive("Medical Records")}><FileText size={17}/><strong>Medical records</strong><span>Open patient history</span></button>
                  </div>
                </section>
                <section className="panel"><div className="panel-head"><div><div className="panel-title">Today's schedule</div><div className="panel-sub">Next appointments</div></div><button className="text-link" onClick={() => setActive("Appointments")}>See all</button></div>
                  <div className="activity-list">{appointments.slice(0,3).map((a) => <div className="activity-item" key={a.time}><div className="activity-icon"><Clock3 size={14}/></div><div style={{minWidth:0,flex:1}}><div className="activity-copy"><strong>{a.name}</strong> · {a.type}</div><div className="activity-time">{a.time} · {a.status}</div></div></div>)}</div>
                </section>
              </div>
            </div>
            <div className="notice section-gap"><strong>DEMONSTRATION MODE:</strong> This workspace currently displays sample data. Supabase authentication, database writes, file storage and email delivery will be connected after the API configuration stage.</div>
          </>}

          {active === "Patients" && <>
            {selectedPatient ? <section className="panel patient-record">
              <div className="patient-record-toolbar">
                <button className="text-link" onClick={() => {setSelectedPatient(null);setPatientRecordTab("Summary");}}>← Patient directory</button>
                <div className="toolbar">
                  <button className="btn btn-secondary" onClick={() => notify("PDF export will be enabled after the records API is connected.")}><ArrowDownToLine size={14}/> Export PDF</button>
                  <button className="btn btn-secondary" onClick={() => notify("The complete PDF will be sent as an email attachment once email delivery is configured.")}><Mail size={14}/> Email record</button>
                </div>
              </div>
              <div className="patient-record-layout">
                <div className="patient-record-main">
                  <div className="patient-identity">
                    <div className="avatar patient-avatar-large">{selectedPatient.initials}</div>
                    <div className="patient-identity-copy">
                      <div className="eyebrow">PATIENT OVERVIEW</div>
                      <h2>{selectedPatient.name}</h2>
                      <div className="patient-meta">{selectedPatient.id} <span>·</span> {selectedPatient.age} years <span>·</span> {selectedPatient.gender} <span>·</span> {selectedPatient.category} patient</div>
                    </div>
                    <div className="patient-identity-status"><StatusPill>{selectedPatient.status}</StatusPill></div>
                  </div>
                  <div className="record-tabs" role="tablist" aria-label="Patient medical record sections">
                    {["Summary","Consultations","Diagnoses","Medication","Laboratory","Documents","Family"].map(tab => <button key={tab} role="tab" aria-selected={patientRecordTab===tab} className={patientRecordTab===tab ? "record-tab active" : "record-tab"} onClick={() => setPatientRecordTab(tab)}>{tab}</button>)}
                  </div>
                  {patientRecordTab === "Summary" && <div className="record-content">
                    <div className="record-section-heading"><div><h3>Patient summary</h3><p>Key information and recent clinical activity</p></div><button className="btn btn-primary" onClick={() => setPatientRecordTab("Consultations")}><Plus size={14}/> New consultation</button></div>
                    <div className="record-summary-grid">
                      <div className="record-info-card"><div className="record-card-title">Personal information</div><dl><div><dt>Full name</dt><dd>{selectedPatient.name}</dd></div><div><dt>Age / Gender</dt><dd>{selectedPatient.age} years · {selectedPatient.gender}</dd></div><div><dt>Phone number</dt><dd>{selectedPatient.phone}</dd></div><div><dt>Patient category</dt><dd>{selectedPatient.category}{selectedPatient.familyRelationship ? " · "+selectedPatient.familyRelationship : ""}</dd></div></dl></div>
                      <div className="record-info-card"><div className="record-card-title">Conditions & medications</div><div className="record-empty-line"><HeartPulse size={16}/><span>No conditions recorded in this demo profile</span></div><div className="record-empty-line"><ClipboardList size={16}/><span>No current medication recorded</span></div></div>
                      <div className="record-info-card"><div className="record-card-title">Clinical activity</div><div className="record-kpi"><strong>{savedNotes.length}</strong><span>Consultation notes saved in this session</span></div><div className="record-kpi"><strong>{savedDiagnoses.length}</strong><span>Diagnoses recorded in this session</span></div></div>
                    </div>
                    <div className="record-info-card record-timeline"><div className="record-card-title">Patient timeline</div>{[...savedNotes.map((n,i)=>({title:"Consultation note",detail:n,date:"Just now",key:"n"+i})),...savedDiagnoses.map((n,i)=>({title:"Diagnosis added",detail:n,date:"Just now",key:"d"+i}))].length ? [...savedNotes.map((n,i)=>({title:"Consultation note",detail:n,date:"Just now",key:"n"+i})),...savedDiagnoses.map((n,i)=>({title:"Diagnosis added",detail:n,date:"Just now",key:"d"+i}))].map(item=><div className="record-timeline-item" key={item.key}><span className="timeline-dot"/><div><strong>{item.title}</strong><p>{item.detail}</p><small>{item.date}</small></div></div>) : <div className="record-empty-state">No clinical activity has been recorded for this patient yet.</div>}</div>
                  </div>}
                  {patientRecordTab === "Consultations" && <div className="record-content">
                    <div className="record-section-heading"><div><h3>Consultations & clinical notes</h3><p>Document symptoms, examination findings and the care provided</p></div></div>
                    <div className="record-info-card note-editor"><label htmlFor="clinical-note">Consultation note</label><textarea id="clinical-note" className="form-control record-textarea" value={clinicalNote} onChange={e=>setClinicalNote(e.target.value)} placeholder="Enter presenting complaint, history, examination findings, assessment and treatment plan..."/><div className="note-editor-footer"><span>Patient: {selectedPatient.name} · {selectedPatient.id}</span><button className="btn btn-primary" onClick={()=>{if(!clinicalNote.trim()){notify("Enter the consultation note first.");return;}setSavedNotes(v=>[clinicalNote.trim(),...v]);setClinicalNote("");notify("Consultation note saved in this demonstration session.");}}><Check size={14}/> Save note</button></div></div>
                    <div className="record-info-card record-timeline"><div className="record-card-title">Previous consultations</div>{savedNotes.length ? savedNotes.map((n,i)=><div className="record-timeline-item" key={i}><span className="timeline-dot"/><div><strong>Consultation note</strong><p>{n}</p><small>Saved in this session</small></div></div>) : <div className="record-empty-state">No consultation notes yet.</div>}</div>
                  </div>}
                  {patientRecordTab === "Diagnoses" && <div className="record-content"><div className="record-section-heading"><div><h3>Diagnoses & problem list</h3><p>Record and review the patient's clinical diagnoses</p></div></div><div className="record-info-card note-editor"><label htmlFor="diagnosis-input">Add diagnosis</label><div className="inline-entry"><input id="diagnosis-input" className="form-control" value={diagnosisText} onChange={e=>setDiagnosisText(e.target.value)} placeholder="Enter diagnosis or clinical condition"/><button className="btn btn-primary" onClick={()=>{if(!diagnosisText.trim()){notify("Enter a diagnosis first.");return;}setSavedDiagnoses(v=>[diagnosisText.trim(),...v]);setDiagnosisText("");notify("Diagnosis added to the demonstration record.");}}><Plus size={14}/> Add</button></div></div><div className="record-info-card record-timeline"><div className="record-card-title">Recorded diagnoses</div>{savedDiagnoses.length?savedDiagnoses.map((d,i)=><div className="record-list-row" key={i}><HeartPulse size={16}/><span>{d}</span><StatusPill>Active</StatusPill></div>):<div className="record-empty-state">No diagnosis has been recorded.</div>}</div></div>}
                  {patientRecordTab === "Medication" && <div className="record-content"><div className="record-section-heading"><div><h3>Medication & prescriptions</h3><p>Medication prescribed for this patient</p></div></div><div className="record-info-card note-editor"><label htmlFor="prescription-input">Add prescription entry</label><div className="inline-entry"><input id="prescription-input" className="form-control" value={prescriptionText} onChange={e=>setPrescriptionText(e.target.value)} placeholder="Medication, dosage and frequency"/><button className="btn btn-primary" onClick={()=>{if(!prescriptionText.trim()){notify("Enter medication details first.");return;}setSavedPrescriptions(v=>[prescriptionText.trim(),...v]);setPrescriptionText("");notify("Prescription entry saved in this demo.");}}><Plus size={14}/> Add</button></div></div><div className="record-info-card record-timeline"><div className="record-card-title">Prescription history</div>{savedPrescriptions.length?savedPrescriptions.map((d,i)=><div className="record-list-row" key={i}><ClipboardList size={16}/><span>{d}</span><StatusPill>Recorded</StatusPill></div>):<div className="record-empty-state">No prescriptions have been recorded.</div>}</div></div>}
                  {patientRecordTab === "Laboratory" && <div className="record-content"><div className="record-section-heading"><div><h3>Laboratory results</h3><p>Test reports and diagnostic attachments linked to this patient</p></div><button className="btn btn-primary" onClick={()=>{setLabPatient(selectedPatient.id);setModal("lab");}}><Upload size={14}/> Upload result</button></div><div className="record-info-card record-empty-state"><FlaskConical size={24}/><p>No laboratory results have been uploaded for this patient.</p></div></div>}
                  {patientRecordTab === "Documents" && <div className="record-content"><div className="record-section-heading"><div><h3>Patient documents</h3><p>Clinical documents and generated medical summaries</p></div><button className="btn btn-secondary" onClick={()=>notify("Document upload will be enabled with private Cloudflare R2 storage.")}><Upload size={14}/> Add document</button></div><div className="record-info-card record-empty-state"><FileText size={24}/><p>No documents are attached to this patient profile.</p></div></div>}
                  {patientRecordTab === "Family" && <div className="record-content"><div className="record-section-heading"><div><h3>Family members</h3><p>Separate patient records connected by the shared family card number</p></div></div><div className="record-info-card">{selectedPatient.category==="Family" ? patients.filter(p=>p.category==="Family" && p.id.replace(/[a-z]$/,"")===selectedPatient.id.replace(/[a-z]$/,"")).map(p=><div className="record-list-row" key={p.id}><div className="tiny-avatar">{p.initials}</div><span><strong>{p.name}</strong><small>{p.id} · {p.familyRelationship || "Family member"}</small></span><button className="text-link" onClick={()=>{setSelectedPatient(p);setPatientRecordTab("Summary");}}>Open record <ChevronRight size={13}/></button></div>) : <div className="record-empty-state">This patient is registered as an individual, not under a family card.</div>}</div></div>}
                </div>
                <aside className="patient-side-panel">
                  <div className="patient-side-heading">Patient details</div>
                  <div className="patient-side-profile"><div className="avatar">{selectedPatient.initials}</div><strong>{selectedPatient.name}</strong><span>{selectedPatient.id}</span></div>
                  <div className="patient-side-group"><span>Age</span><strong>{selectedPatient.age} years</strong></div>
                  <div className="patient-side-group"><span>Gender</span><strong>{selectedPatient.gender}</strong></div>
                  <div className="patient-side-group"><span>Phone</span><strong>{selectedPatient.phone}</strong></div>
                  <div className="patient-side-group"><span>Last visit</span><strong>{selectedPatient.lastVisit}</strong></div>
                  <div className="patient-side-group"><span>Registration</span><strong>{selectedPatient.category}</strong></div>
                  <div className="patient-side-help"><ShieldCheck size={15}/><span>Patient information is restricted to authorized hospital staff.</span></div>
                </aside>
              </div>
            </section> : <section className="panel"><div className="panel-head"><div><div className="panel-title">Patient directory</div><div className="panel-sub">{filteredPatients.length} matching demonstration profiles</div></div><div className="toolbar"><div className="search-box" style={{width:220}}><Search size={14}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or card number"/></div><button className="btn btn-primary" onClick={() => setModal("patient")}><Plus size={14}/> Add patient</button></div></div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Patient name</th><th>Card number</th><th>Age / Gender</th><th>Registration</th><th>Last visit</th><th>Status</th><th></th></tr></thead><tbody>
                {filteredPatients.map((p) => <tr key={p.id}><td><div className="patient-cell"><div className="tiny-avatar">{p.initials}</div><div><strong>{p.name}</strong><small>{p.phone}</small></div></div></td><td>{p.id}</td><td>{p.age} yrs · {p.gender}</td><td>{p.category}</td><td>{p.lastVisit}</td><td><StatusPill>{p.status}</StatusPill></td><td><button className="icon-btn" onClick={() => setSelectedPatient(p)} aria-label="Open patient"><ChevronRight size={15}/></button></td></tr>)}
                {filteredPatients.length === 0 && <tr><td colSpan={7}><div className="empty-state"><ScanSearch size={25}/><p>No matching patients found.</p></div></td></tr>}
              </tbody></table></div>
            </section>}
          </>}

          {active === "Appointments" && <section className="panel"><div className="panel-head"><div><div className="panel-title">Appointment schedule</div><div className="panel-sub">Today's appointments · Demonstration data</div></div><button className="btn btn-secondary" onClick={() => notify("Appointment creation will connect to the hospital booking API.")}><Plus size={14}/> New appointment</button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Time</th><th>Patient</th><th>Appointment</th><th>Doctor</th><th>Status</th></tr></thead><tbody>{appointments.map((a) => <tr key={a.time}><td><strong>{a.time}</strong></td><td><strong>{a.name}</strong></td><td>{a.type}</td><td>{a.doctor}</td><td><StatusPill>{a.status}</StatusPill></td></tr>)}</tbody></table></div></section>}

          {active === "Laboratory" && <><div className="notice">Laboratory files will be stored in a private Cloudflare R2 bucket. The patient association and upload audit trail will be enforced by the backend.</div><div className="page-cards"><div className="feature-card"><div className="feature-icon"><FlaskConical size={18}/></div><h3>Upload laboratory result</h3><p>Attach PDF or image results to the correct patient's medical record.</p><button className="btn btn-primary" style={{marginTop:14}} onClick={() => setModal("lab")}><Upload size={14}/> Upload result</button></div><div className="feature-card"><div className="feature-icon"><Clock3 size={18}/></div><h3>Pending review</h3><p>Results awaiting review by the doctor will be listed here.</p><h2 style={{font:"800 25px Manrope",margin:"13px 0 0"}}>03</h2></div><div className="feature-card"><div className="feature-icon"><Check size={18}/></div><h3>Reviewed results</h3><p>Previously reviewed laboratory results linked to patient profiles.</p><h2 style={{font:"800 25px Manrope",margin:"13px 0 0"}}>11</h2></div></div><section className="panel page-table"><div className="panel-head"><div><div className="panel-title">Recent laboratory activity</div><div className="panel-sub">Sample records only</div></div></div><div className="empty-state"><FileText size={25}/><p>No real laboratory files have been uploaded.</p></div></section></>}

          {active === "Medical Records" && <><div className="page-cards"><div className="feature-card"><div className="feature-icon"><FolderHeart size={18}/></div><h3>Consultation history</h3><p>Chronological clinical notes, symptoms, examinations and diagnoses.</p></div><div className="feature-card"><div className="feature-icon"><FileText size={18}/></div><h3>Patient PDF export</h3><p>Generate an individual medical record as a downloadable PDF.</p></div><div className="feature-card"><div className="feature-icon"><Mail size={18}/></div><h3>Email record</h3><p>Send an authorized patient's PDF record as an email attachment.</p></div></div><section className="panel page-table"><div className="panel-head"><div><div className="panel-title">Find a patient record</div><div className="panel-sub">Select a patient to view their record workspace</div></div><div className="search-box" style={{width:230}}><Search size={14}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or card number"/></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Patient</th><th>Card number</th><th>Record category</th><th>Last visit</th><th></th></tr></thead><tbody>{filteredPatients.map(p => <tr key={p.id}><td><strong>{p.name}</strong></td><td>{p.id}</td><td>Clinical record</td><td>{p.lastVisit}</td><td><button className="text-link" onClick={() => {setSelectedPatient(p);setActive("Patients");}}>Open record <ChevronRight size={12}/></button></td></tr>)}</tbody></table></div></section></>}

          {active === "Prescriptions" && <><div className="notice">Prescription creation and medication history will be connected to the clinical records API. No prescriptions are being issued in this prototype.</div><div className="page-cards"><div className="feature-card"><div className="feature-icon"><ClipboardList size={18}/></div><h3>Prescription history</h3><p>View medication prescribed during previous consultations.</p></div><div className="feature-card"><div className="feature-icon"><FilePlus2 size={18}/></div><h3>New prescription</h3><p>Record medication, dosage, frequency and duration.</p><button className="btn btn-secondary" style={{marginTop:14}} onClick={() => notify("Prescription API is not connected yet.")}>Create prescription</button></div><div className="feature-card"><div className="feature-icon"><HeartPulse size={18}/></div><h3>Medication safety</h3><p>Keep medication records attached to the correct patient.</p></div></div></>}

          {active === "Staff & Access" && <><div className="notice">Only the doctor administrator can create, deactivate or delete staff accounts. Every account change will be recorded in the audit log.</div><section className="panel"><div className="panel-head"><div><div className="panel-title">Staff accounts</div><div className="panel-sub">Role-based access management</div></div><button className="btn btn-primary" onClick={() => setModal("staff")}><UserPlus size={14}/> Create staff account</button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Staff member</th><th>Role</th><th>Access</th><th>Account status</th><th></th></tr></thead><tbody><tr><td><strong>Dr. Omololu</strong><small style={{display:"block",color:"#8b99a1",marginTop:3}}>Primary administrator</small></td><td>Doctor</td><td>Full access</td><td><StatusPill>Active</StatusPill></td><td><span className="pill pill-gray">Protected</span></td></tr><tr><td><strong>Staff account placeholder</strong><small style={{display:"block",color:"#8b99a1",marginTop:3}}>No staff connected yet</small></td><td>—</td><td>—</td><td><StatusPill>Pending</StatusPill></td><td>—</td></tr></tbody></table></div></section><section className="panel section-gap"><div className="panel-head"><div><div className="panel-title" style={{color:"#a54848"}}>Danger Zone</div><div className="panel-sub">Sensitive account actions require additional confirmation.</div></div><AlertCircle size={17} color="#bd5b55"/></div><div style={{padding:18,display:"flex",alignItems:"center",justifyContent:"space-between",gap:16}}><div><strong style={{fontSize:11}}>Staff account deletion</strong><p style={{fontSize:10,color:"#87949d",margin:"5px 0 0"}}>Delete a staff account and revoke its access. The action will be audited.</p></div><button className="btn btn-danger" onClick={() => notify("Staff deletion will be enabled after secure account management is connected.")}>Manage deletion</button></div></section></>}

          {active === "Settings" && <><div className="page-cards"><div className="feature-card"><div className="feature-icon"><Stethoscope size={18}/></div><h3>Hospital profile</h3><p>Hospital name, contact details and document branding.</p></div><div className="feature-card"><div className="feature-icon"><ShieldCheck size={18}/></div><h3>Security & access</h3><p>Authentication, staff permissions and audit history.</p></div><div className="feature-card"><div className="feature-icon"><Settings2 size={18}/></div><h3>System preferences</h3><p>Patient card formats, family identifiers and record settings.</p></div></div><section className="panel page-table"><div className="panel-head"><div><div className="panel-title">System status</div><div className="panel-sub">Integration readiness</div></div></div><div className="activity-list">{["Supabase database and authentication","Cloudflare R2 private file storage","Email delivery for PDF attachments","Audit logging and access policies"].map((item) => <div className="activity-item" key={item}><div className="activity-icon"><AlertCircle size={14}/></div><div className="activity-copy" style={{flex:1}}><strong>{item}</strong><div className="activity-time">Awaiting API configuration</div></div><span className="pill pill-amber">Not connected</span></div>)}</div></section></>}
        </div>
      </main>

      {modal && <div className="modal-backdrop" onMouseDown={(e) => {if (e.target === e.currentTarget) setModal(null);}}>
        <div className="modal">
          <div className="modal-head"><h2>{modal === "patient" ? "Register new patient" : modal === "lab" ? "Upload laboratory result" : "Create staff account"}</h2><button className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><X size={16}/></button></div>
          {modal === "patient" && <>
            <div className="modal-body">
              <div className="notice">Demonstration form: entries are kept only in this browser session and are not sent to a database.</div>
              <div className="form-field" style={{marginBottom:14}}><label>Registration type</label><div className="toolbar"><button className={`btn ${patientType === "Individual" ? "btn-primary" : "btn-secondary"}`} onClick={() => setPatientType("Individual")}>Individual</button><button className={`btn ${patientType === "Family" ? "btn-primary" : "btn-secondary"}`} onClick={() => setPatientType("Family")}>Family member</button></div></div>
              <div className="form-grid">
                <div className="form-field full"><label>Patient full name *</label><input className="form-control" value={patientName} onChange={e => setPatientName(e.target.value)} placeholder="Enter full name"/></div>\n                {patientType === "Individual" && <div className="form-field full"><label>Physical patient card number *</label><input className="form-control" value={individualCardNumber} onChange={e => setIndividualCardNumber(e.target.value)} placeholder="Enter the number on the patient card"/></div>}
                <div className="form-field"><label>Age *</label><input className="form-control" type="number" min="0" value={patientAge} onChange={e => setPatientAge(e.target.value)} placeholder="Age"/></div>
                <div className="form-field"><label>Gender</label><select className="form-control" value={patientGender} onChange={e => setPatientGender(e.target.value)}><option>Female</option><option>Male</option><option>Other</option></select></div>
                <div className="form-field full"><label>Phone number</label><input className="form-control" value={patientPhone} onChange={e => setPatientPhone(e.target.value)} placeholder="+234..."/></div>
                {patientType === "Family" && <><div className="form-field"><label>Family card number</label><input className="form-control" value={familyNumber} onChange={e => setFamilyNumber(e.target.value)} placeholder="4364-523"/></div><div className="form-field"><label>Member suffix</label><select className="form-control" value={familySuffix} onChange={e => setFamilySuffix(e.target.value)}>{["a","b","c","d","e","f","g"].map(s => <option key={s} value={s}>{s.toUpperCase()}</option>)}</select></div><div className="form-field full"><label>Relationship in family</label><select className="form-control" value={familyRelationship} onChange={e => setFamilyRelationship(e.target.value)}>{["Father","Mother","Son","Daughter","Child","Guardian","Other"].map(r => <option key={r}>{r}</option>)}</select></div><div className="form-field full"><p className="form-note">Preview card number: <strong>{familyNumber}{familySuffix}</strong>. Each family member has an individual medical record.</p></div></>}
              </div>
            </div>
            <div className="modal-actions"><button className="btn btn-secondary" onClick={() => {setModal(null);resetPatientForm();}}>Cancel</button><button className="btn btn-primary" onClick={addPatient}><Plus size={14}/> Add patient</button></div>
          </>}
          {modal === "lab" && <><div className="modal-body"><div className="notice">Files selected here are not uploaded to cloud storage yet. R2 integration will be connected later.</div><div className="form-grid"><div className="form-field full"><label>Patient</label><select className="form-control" value={labPatient} onChange={e => setLabPatient(e.target.value)}><option value="">Select patient</option>{patients.map(p => <option key={p.id} value={p.id}>{p.name} — {p.id}</option>)}</select></div><div className="form-field full"><label>Laboratory result file (PDF, JPG, PNG)</label><input className="form-control" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => setLabFile(e.target.files?.[0]?.name || "")}/>{labFile && <p className="form-note">Selected: {labFile}</p>}</div></div></div><div className="modal-actions"><button className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button><button className="btn btn-primary" onClick={() => {if (!labPatient || !labFile) {notify("Select a patient and a file first.");return;} setModal(null);setLabFile("");setLabPatient("");notify("Demo file selected. Cloud upload API is not connected.");}}><Upload size={14}/> Continue</button></div></>}
          {modal === "staff" && <><div className="modal-body"><div className="notice">Staff invitations and account creation will be handled securely through Supabase Auth. The doctor is the only account administrator.</div><div className="form-grid"><div className="form-field full"><label>Staff full name</label><input className="form-control" value={staffName} onChange={e => setStaffName(e.target.value)} placeholder="Enter staff name"/></div><div className="form-field full"><label>Email address</label><input className="form-control" type="email" value={staffEmail} onChange={e => setStaffEmail(e.target.value)} placeholder="staff@hospital.com"/></div><div className="form-field full"><label>Staff role</label><select className="form-control"><option>Medical records staff</option><option>Laboratory staff</option><option>Receptionist</option><option>Nurse</option></select></div><div className="form-field full"><p className="form-note">Staff permissions will be assigned by role and can be adjusted by the doctor.</p></div></div></div><div className="modal-actions"><button className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button><button className="btn btn-primary" onClick={() => {if (!staffName.trim() || !staffEmail.trim()) {notify("Enter the staff name and email.");return;}setModal(null);setStaffName("");setStaffEmail("");notify("Staff invitation API is not connected yet.");}}>Create account</button></div></>}
        </div>
      </div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
