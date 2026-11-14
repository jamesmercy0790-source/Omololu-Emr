"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { LockKeyhole, ShieldCheck } from "lucide-react";

function getClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase connection settings are missing.");
  return createBrowserClient(url, key);
}

export default function LoginPage() {
  const router = useRouter();
  const [setupMissing, setSetupMissing] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  useEffect(() => {
    // Read redirect flags after hydration; these values are browser-only URL state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSetupMissing(new URLSearchParams(window.location.search).get("setup") === "missing");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnauthorized(new URLSearchParams(window.location.search).get("unauthorized") === "1");
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const supabase = getClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInError) throw new Error("The email or password is incorrect, or this account is not enabled.");
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Your session could not be verified. Please sign in again.");
      const { data: profile, error: profileError } = await supabase
        .from("staff_profiles")
        .select("id,is_active")
        .eq("auth_user_id", user.id)
        .maybeSingle();
      if (profileError || !profile?.is_active) {
        await supabase.auth.signOut();
        throw new Error("This account is not authorized for Omololu Health Desk. Contact the doctor.");
      }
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
        <div className="login-brand"><div className="brand-mark">OH</div><div><strong>Omololu Health Desk</strong><span>Private clinical workspace</span></div></div>
        <div className="login-icon"><LockKeyhole size={20}/></div>
        <h1>Staff sign in</h1>
        <p className="login-copy">Use your authorized hospital account to access patient records.</p>
        {setupMissing && <div className="login-error">The application connection is not configured. Please contact the system administrator.</div>}{unauthorized && <div className="login-error">This account is not authorized for Omololu Health Desk.</div>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <form onSubmit={submit} className="login-form">
          <label>Email address<input type="email" autoComplete="username" required value={email} onChange={event=>setEmail(event.target.value)} placeholder="name@hospital.com"/></label>
          <label>Password<input type="password" autoComplete="current-password" required minLength={8} value={password} onChange={event=>setPassword(event.target.value)} placeholder="Enter your password"/></label>
          <button type="submit" className="btn btn-primary login-submit" disabled={loading}>{loading ? "Signing in…" : "Sign in securely"}</button>
        </form>
        <div className="login-security"><ShieldCheck size={15}/> Access is restricted to active, authorized staff.</div>
      </section>
    </main>
  );
}
