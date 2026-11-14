"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole, ShieldCheck } from "lucide-react";

export default function FirstRunSetupPage() {
  const router = useRouter();
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [token,setToken]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError("");setSuccess("");
    try{
      const response=await fetch("/api/setup/doctor",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({full_name:name,email,password,setup_token:token})});
      const result=await response.json();
      if(!response.ok||!result.ok) throw new Error(result.error||"Setup could not be completed.");
      setSuccess(result.message||"Doctor account created.");
      setPassword("");setToken("");
    }catch(reason){setError(reason instanceof Error?reason.message:"Setup failed. Please try again.");}
    finally{setBusy(false);}
  }

  return <main className="login-shell"><section className="login-card">
    <div className="login-brand"><div className="brand-mark">OH</div><div><strong>Omololu Health Desk</strong><span>First-run administrator setup</span></div></div>
    <div className="login-icon"><LockKeyhole size={20}/></div>
    <h1>Set up the primary doctor</h1>
    <p className="login-copy">This one-time setup creates the hospital&apos;s primary doctor account. It is disabled automatically after the first staff profile is created.</p>
    {error&&<div className="login-error" role="alert">{error}</div>}
    {success&&<div className="login-success" role="status">{success}<button className="text-link" onClick={()=>router.push("/login")}>Go to sign in</button></div>}
    {!success&&<form onSubmit={submit} className="login-form">
      <label>Doctor full name<input required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>
      <label>Doctor email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></label>
      <label>Create password<input required type="password" minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 12 characters"/></label>
      <label>One-time setup token<input required type="password" value={token} onChange={e=>setToken(e.target.value)} autoComplete="off"/></label>
      <button type="submit" className="btn btn-primary login-submit" disabled={busy}>{busy?"Creating secure account…":"Create primary doctor account"}</button>
    </form>}
    <div className="login-security"><ShieldCheck size={15}/> Use this page only after adding the one-time token to Vercel.</div>
  </section></main>;
}
