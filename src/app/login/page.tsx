"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isLive } from "@/lib/supabase/env";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("up");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [err, setErr] = useState("");

  // Password sign-in/sign-up. With "Confirm email" off in Supabase this sends no email, so there is no rate limit.
  async function pw(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setState("sending");
    const sb = createClient();
    const creds = { email: email.trim(), password };
    const { data, error } = mode === "up" ? await sb.auth.signUp(creds) : await sb.auth.signInWithPassword(creds);
    if (error) {
      setErr(error.message);
      setState("idle");
    } else if (!data.session) {
      setErr("Account created, but Supabase still wants email confirmation. Turn off Confirm email.");
      setState("idle");
    } else location.href = "/feed";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setState("sending");
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${location.origin}/auth/callback` },
    });
    if (error) {
      setErr(error.message);
      setState("idle");
    } else setState("sent");
  }

  return (
    <div className="login">
      <div className="card">
        <div className="logo" style={{ marginBottom: 16 }}>S</div>
        <h1 style={{ fontSize: 28 }}>Swarm</h1>
        <p className="muted">The Georgia Tech alumni network. Create an account with your email and a password. Students use their @gatech.edu address.</p>
        {!isLive() ? (
          <p className="sm">Demo mode: no Supabase keys are set, so there is nothing to sign in to. <a href="/feed" className="linkbtn">Open the demo</a></p>
        ) : state === "sent" ? (
          <p>Check <b>{email}</b> for your sign-in link.</p>
        ) : (
          <>
            <form onSubmit={pw} className="composer" style={{ padding: 0 }}>
              <label>Email
                <input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gatech.edu" autoFocus />
              </label>
              <label>Password
                <input className="field" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={mode === "up" ? "new-password" : "current-password"} />
              </label>
              {err && <p className="sm" role="alert" style={{ color: "var(--accent)" }}>{err}</p>}
              <button className="btn" disabled={state === "sending"}>{state === "sending" ? "One sec…" : mode === "up" ? "Create account" : "Sign in"}</button>
            </form>
            <p className="sm muted" style={{ marginTop: 12 }}>
              {mode === "up" ? "Already have an account?" : "New here?"}{" "}
              <button type="button" className="linkbtn" onClick={() => { setMode(mode === "up" ? "in" : "up"); setErr(""); }}>{mode === "up" ? "Sign in" : "Create account"}</button>
              {" · "}
              <button type="button" className="linkbtn" onClick={submit} disabled={!email}>Email me a link instead</button>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
