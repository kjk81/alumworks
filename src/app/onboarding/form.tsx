"use client";

import { useState, useTransition } from "react";
import { AuthFrame } from "@/components/app/auth-frame";
import { createProfile } from "./actions";

type Option = { code: string; name: string };

export function OnboardingForm({ cities, colleges, gt }: { cities: Option[]; colleges: Option[]; gt: boolean }) {
  const [state, setState] = useState<{ error?: string }>();
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => setState(await createProfile(undefined, fd)));
  };
  const [kind, setKind] = useState(gt ? "student" : "alumni");
  const alum = kind === "alumni";
  return (
    <AuthFrame>
      <h1 className="h1">Set up your profile</h1>
      <p className="muted" style={{ margin: "6px 0 20px" }}>Step 1 of 2. Next you’ll pick a few groups to join.</p>
      <form onSubmit={submit} className="form">
        <div className="seg" role="group" aria-label="I am a">
          {(["student", "alumni"] as const).map((k) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "student" ? "Student" : "Alum"}</button>
          ))}
        </div>
        <input type="hidden" name="kind" value={kind} />
        {kind === "student" && !gt && <p className="sm alert">Students need to sign in with an @gatech.edu address.</p>}
        <div className="grid2">
          <label className="fl">First name<input className="field" name="first_name" required autoComplete="given-name" /></label>
          <label className="fl">Last name<input className="field" name="last_name" required={alum} autoComplete="family-name" /></label>
        </div>
        {alum ? (
          <div className="grid2">
            <label className="fl">GT student ID<span className="hint">Checks you’re an alum. Never shown.</span><input className="field" name="student_id" inputMode="numeric" pattern="[0-9]{5,12}" required /></label>
            <label className="fl">Graduation year<span className="hint">&nbsp;</span><input className="field" name="grad_year" type="number" min={1950} max={new Date().getFullYear()} required /></label>
          </div>
        ) : (
          <label className="fl">Expected graduation year<input className="field" name="grad_year" type="number" min={2020} max={2040} /></label>
        )}
        <label className="fl">Headline<input className="field" name="headline" placeholder={alum ? "Software engineer at Delta" : "CS junior, into robotics"} /></label>
        {alum && <label className="fl">Company<input className="field" name="company" autoComplete="organization" /></label>}
        <div className="grid2">
          <label className="fl">City
            <select className="field" name="city" defaultValue="ATL">
              {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <label className="fl">College
            <select className="field" name="college" defaultValue="">
              <option value="">Choose one</option>
              {colleges.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <label className="fl">Major<input className="field" name="major" /></label>
        {state?.error && <p className="sm alert" role="alert">{state.error}</p>}
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Continue"}</button>
      </form>
    </AuthFrame>
  );
}
