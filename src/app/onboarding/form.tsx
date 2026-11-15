"use client";

import { useActionState, useState } from "react";
import { createProfile } from "./actions";

type Option = { code: string; name: string };

export function OnboardingForm({ cities, colleges, gt }: { cities: Option[]; colleges: Option[]; gt: boolean }) {
  const [state, action, pending] = useActionState(createProfile, undefined);
  const [kind, setKind] = useState(gt ? "student" : "alumni");
  const alum = kind === "alumni";
  return (
    <div className="login">
      <form action={action} className="card composer">
        <h1 style={{ fontSize: 26 }}>Set up your profile</h1>
        <div className="seg" role="group" aria-label="Role">
          {(["student", "alumni"] as const).map((k) => (
            <button type="button" key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{k[0].toUpperCase() + k.slice(1)}</button>
          ))}
        </div>
        <input type="hidden" name="kind" value={kind} />
        {kind === "student" && !gt && <p className="sm muted">Students need to sign in with an @gatech.edu address.</p>}
        <div className="row" style={{ gap: 8 }}>
          <label style={{ flex: 1 }}>First name<input className="field" name="first_name" required /></label>
          <label style={{ flex: 1 }}>Last name<input className="field" name="last_name" required={alum} /></label>
        </div>
        {alum && (
          <>
            <label>GT student ID<input className="field" name="student_id" inputMode="numeric" pattern="[0-9]{5,12}" required /></label>
            <label>Graduation year<input className="field" name="grad_year" type="number" min={1950} max={new Date().getFullYear()} required /></label>
          </>
        )}
        {!alum && <label>Expected graduation year<input className="field" name="grad_year" type="number" min={2020} max={2040} /></label>}
        <label>Headline<input className="field" name="headline" placeholder={alum ? "Software engineer" : "CS junior, into robotics"} /></label>
        {alum && <label>Company<input className="field" name="company" /></label>}
        <label>City
          <select className="field" name="city" defaultValue="ATL">
            {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
        <label>College
          <select className="field" name="college" defaultValue="">
            <option value="">Choose one</option>
            {colleges.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
        <label>Major<input className="field" name="major" /></label>
        {state?.error && <p className="sm" role="alert" style={{ color: "var(--accent)" }}>{state.error}</p>}
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Join Swarm"}</button>
      </form>
    </div>
  );
}
