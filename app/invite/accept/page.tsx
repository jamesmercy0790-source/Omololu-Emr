"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";

export default function AcceptInvitationPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invitationIssue] = useState(() => {
    if (typeof window === "undefined") return "";
    const issue = new URLSearchParams(window.location.search).get("invite");
    if (issue === "expired") return "This invitation link has expired or has already been used. Ask the doctor to resend your invitation, then open the newest email.";
    if (issue === "invalid") return "This invitation link is invalid. Ask the doctor to send you a fresh invitation.";
    return "";
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) { setError("Use at least 8 characters for your password."); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) { setError("The hospital sign-in service is not configured. Contact the administrator."); return; }
    setBusy(true);
    try {
      const supabase = createBrowserClient(url, key);
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      const activation = await fetch("/api/staff/accept-invitation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      const activationResult = await activation.json().catch(() => ({}));
      if (!activation.ok || !activationResult.ok) {
        throw new Error(activationResult.error || "Your password was saved, but staff access could not be activated. Contact the hospital administrator.");
      }
      router.replace("/");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to set your password. Open the invitation link again.");
    } finally { setBusy(false); }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="login-brand"><div className="brand-mark">OH</div><div><strong>Omololu Health Desk</strong><span>Secure staff access</span></div></div>
        <div className="login-icon"><LockKeyhole size={20}/></div>
        <h1>Accept your invitation</h1>
        <p className="login-copy">Create a password for your Omololu Hospital staff account to finish setting up access.</p>
        {invitationIssue && <div className="login-error" role="alert">{invitationIssue}</div>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <form onSubmit={submit} className="login-form" autoComplete="off">
          <label>Create password<div className="password-input-wrap"><input type={showPassword ? "text" : "password"} name="new-password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters"/><button type="button" className="password-toggle" onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
          <label>Confirm password<div className="password-input-wrap"><input type={showConfirmPassword ? "text" : "password"} name="confirm-password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter the password again"/><button type="button" className="password-toggle" onClick={()=>setShowConfirmPassword(value=>!value)} aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"} aria-pressed={showConfirmPassword}>{showConfirmPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
          <button type="submit" className="btn btn-primary login-submit" disabled={busy}>{busy ? "Setting password…" : "Complete invitation"}</button>
        </form>
        <div className="login-security"><ShieldCheck size={15}/> Your account is protected by hospital staff access controls.</div>
      </section>
    </main>
  );
}
