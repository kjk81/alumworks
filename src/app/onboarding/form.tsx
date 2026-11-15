"use client";

import { useActionState, useState } from "react";
import { createProfile } from "./actions";

export function OnboardingForm({ cities, gt }: { cities: { code: string; name: string }[]; gt: boolean }) {
  const [state, action, pending] = useActionState(createProfile, undefined);
  const [kind, setKind] = useState(gt ? "student" : "alumni");
  return (
    <div className="login">
      <form action={action} className="card composer">
        <h1 style={{ fontSize: 26 }}>Set up your profile</h1>
        <div className="seg" role="group" aria-label="Role">
          {(["student", "alumni", "recruiter"] as const).map((k) => (
            <button type="button" key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{k[0].toUpperCase() + k.slice(1)}</button>
          ))}
        </div>
        <input type="hidden" name="kind" value={kind} />
        {kind === "student" && !gt && <p className="sm muted">Students need to sign in with an @gatech.edu address.</p>}
        <label>Name<input className="field" name="name" required /></label>
        <label>Headline<input className="field" name="headline" placeholder={kind === "student" ? "CS junior, into robotics" : "Software engineer"} /></label>
        {kind !== "student" && <label>Company<input className="field" name="company" /></label>}
        <label>City
          <select className="field" name="city" defaultValue="ATL">
            {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
        {kind !== "recruiter" && (
          <>
            <label>Graduation year<input className="field" name="grad_year" type="number" min={1960} max={2035} /></label>
            <label>Major<input className="field" name="major" /></label>
          </>
        )}
        {state?.error && <p className="sm" role="alert" style={{ color: "var(--accent)" }}>{state.error}</p>}
        <button className="btn" disabled={pending}>{pending ? "Saving…" : "Join Swarm"}</button>
      </form>
    </div>
  );
}
