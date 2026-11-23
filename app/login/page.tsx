"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [setupMissing, setSetupMissing] = useState(false);
  const [hospitalLogoUrl,setHospitalLogoUrl]=useState<string|null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  useEffect(() => {
    // Read redirect flags after hydration; these values are browser-only URL state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSetupMissing(new URLSearchParams(window.location.search).get("setup") === "missing");
    setUnauthorized(new URLSearchParams(window.location.search).get("unauthorized") === "1");
    fetch("/api/hospital/logo",{cache:"no-store"}).then(r=>r.json()).then(r=>{if(r.ok&&r.url)setHospitalLogoUrl(r.url);}).catch(()=>{});
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [credentialsEditable, setCredentialsEditable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || "Unable to sign in. Please try again.");
      try { localStorage.removeItem("omololu-active-section"); localStorage.removeItem("omololu-open-patient-tabs"); } catch {}
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="login-brand"><div className="brand-mark" style={{overflow:"hidden",background:"#fff"}}>{hospitalLogoUrl?<img src={hospitalLogoUrl} alt="Omololu Hospital logo" style={{width:"100%",height:"100%",objectFit:"contain"}}/>:<img src="https://omololuhospital.com/photo_2026-09-26_02-25-49.jpg" alt="Omololu Hospital logo" style={{width:"100%",height:"100%",objectFit:"contain"}}/>}</div><div><strong>Omololu Health Desk</strong><span>Private clinical workspace</span></div></div>
        <div className="login-icon"><LockKeyhole size={20}/></div>
        <h1>Staff sign in</h1>
        <p className="login-copy">Use your authorized hospital account to access patient records.</p>
        {setupMissing && <div className="login-error">The application connection is not configured. Please contact the system administrator.</div>}{unauthorized && <div className="login-error">This account is not authorized for Omololu Health Desk.</div>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <form onSubmit={submit} className="login-form" autoComplete="off">
          <label>Email address<input type="email" name="omololu-login-identity" autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={!credentialsEditable} onFocus={()=>setCredentialsEditable(true)} required value={email} onChange={event=>setEmail(event.target.value)} placeholder="name@hospital.com"/></label>
          <label>Password<div className="password-input-wrap"><input type={showPassword ? "text" : "password"} name="omololu-login-secret" autoComplete="new-password" readOnly={!credentialsEditable} onFocus={()=>setCredentialsEditable(true)} required minLength={8} value={password} onChange={event=>setPassword(event.target.value)} placeholder="Enter your password"/><button type="button" className="password-toggle" onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
          <button type="submit" className="btn btn-primary login-submit" disabled={loading}>{loading ? "Signing in…" : "Sign in securely"}</button>
        </form>
        <div className="login-security"><ShieldCheck size={15}/> Access is restricted to active, authorized staff.</div>
      </section>
    </main>
  );
}
