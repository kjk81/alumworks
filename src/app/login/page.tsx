"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthFrame } from "@/components/app/auth-frame";
import { createClient } from "@/lib/supabase/client";
import { isLive } from "@/lib/supabase/env";

/** Only same-site paths, so ?next= can't bounce people to another site. */
const safeNext = () => {
  const n = new URLSearchParams(location.search).get("next") ?? "";
  return /^\/(?!\/)/.test(n) ? n : "";
};

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const linkFailed = useSearchParams().get("error") === "link";
  const [err, setErr] = useState(linkFailed ? "That sign-in link expired or was opened in a different browser. Sign in below, or send a new link." : "");

  const go = () => {
    const next = safeNext();
    if (next) sessionStorage.setItem("swarm-next", next);
    location.href = next || "/feed";
  };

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
    } else go();
  }

  async function magic() {
    setErr("");
    setState("sending");
    const next = safeNext();
    if (next) sessionStorage.setItem("swarm-next", next);
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}` },
    });
    if (error) {
      setErr(error.message);
      setState("idle");
    } else setState("sent");
  }

  return (
    <AuthFrame>
      <h1 className="h1">{mode === "up" ? "Join the network" : "Welcome back"}</h1>
      <p className="muted" style={{ margin: "6px 0 20px" }}>
        Georgia Tech students and alumni: find people worth knowing, then go meet them. Students sign up with an @gatech.edu address.
      </p>
      {!isLive() ? (
        <p className="sm">Demo mode: no Supabase keys are set, so there is nothing to sign in to. <a href="/feed" className="u">Look around the demo</a></p>
      ) : state === "sent" ? (
        <p>Check <b>{email}</b> for your sign-in link.</p>
      ) : (
        <>
          <form onSubmit={pw} className="form">
            <label className="fl">Email
              <input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gatech.edu" autoFocus autoComplete="email" />
            </label>
            <label className="fl">Password
              <input className="field" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={mode === "up" ? "new-password" : "current-password"} />
            </label>
            {err && <p className="sm alert" role="alert">{err}</p>}
            <button className="btn" disabled={state === "sending"}>{state === "sending" ? "One sec…" : mode === "up" ? "Create account" : "Sign in"}</button>
          </form>
          <p className="sm muted" style={{ marginTop: 14 }}>
            {mode === "up" ? "Already have an account?" : "New here?"}{" "}
            <button type="button" className="u link" onClick={() => { setMode(mode === "up" ? "in" : "up"); setErr(""); }}>{mode === "up" ? "Sign in" : "Create an account"}</button>
            {" · "}
            <button type="button" className="u link" onClick={magic} disabled={!email || state === "sending"}>Email me a link instead</button>
          </p>
        </>
      )}
    </AuthFrame>
  );
}
