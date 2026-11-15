"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { saveProfile } from "@/app/actions/profile";
import { useAct } from "@/components/app/act";
import type { CityRow, CollegeRow, InterestRow, ProfileRow, Prompt } from "@/lib/models";
import { OPEN_TO } from "@/lib/vocab";

const SOCIALS = ["linkedin", "github", "website", "instagram"] as const;
const PROMPT_IDEAS = ["Ask me about", "Best GT memory", "I’m looking to meet", "Currently obsessed with", "Best project"];

function Picker({ name, options, value, onChange }: { name: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chips" role="group" aria-label={name}>
      {options.map(([k, l]) => {
        const on = value.includes(k);
        return (
          <button key={k} type="button" className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}>
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function ProfileEditor({ me, cities, colleges, interests }: { me: ProfileRow; cities: CityRow[]; colleges: CollegeRow[]; interests: InterestRow[] }) {
  const { act, pending } = useAct();
  const [openTo, setOpenTo] = useState(me.open_to);
  const [likes, setLikes] = useState(me.interests);
  const [downFor, setDownFor] = useState(me.down_for);
  const [prompts, setPrompts] = useState<Prompt[]>(me.prompts);
  const [discoverable, setDiscoverable] = useState(me.discoverable);
  const alum = me.kind !== "student";
  const interestOpts = interests.map((i) => [i.slug, i.label] as [string, string]);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const year = s("grad_year");
    act(
      () =>
        saveProfile({
          firstName: s("first_name"), lastName: s("last_name"), pronouns: s("pronouns"), avatarUrl: s("avatar_url") || null,
          headline: s("headline"), bio: s("bio"), jobTitle: s("job_title"), company: s("company"), industry: s("industry"),
          city: s("city") || null, college: s("college") || null, major: s("major"), degree: s("degree"),
          gradYear: year ? Number(year) : null, hometown: s("hometown"),
          interests: likes, openTo, downFor, discoverable,
          prompts: prompts.filter((p) => p.q.trim() && p.a.trim()),
          socials: Object.fromEntries(SOCIALS.map((n) => [n, s(`social_${n}`)])),
        }),
      { ok: "Profile saved" },
    );
  };

  return (
    <form onSubmit={submit} className="form" style={{ gap: 26 }}>
      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>The basics</legend>
        <div className="grid3">
          <label className="fl">First name<input className="field" name="first_name" defaultValue={me.first_name} required /></label>
          <label className="fl">Last name<input className="field" name="last_name" defaultValue={me.last_name} /></label>
          <label className="fl">Pronouns<input className="field" name="pronouns" defaultValue={me.pronouns} placeholder="she/her" /></label>
        </div>
        <label className="fl">Headline<span className="hint">One line under your name.</span><input className="field" name="headline" defaultValue={me.headline} maxLength={140} /></label>
        <label className="fl">About you<textarea className="field" name="bio" defaultValue={me.bio} rows={4} maxLength={2000} /></label>
        <label className="fl">Photo URL<span className="hint">An https link to an image.</span><input className="field" name="avatar_url" type="url" pattern="https://.*" defaultValue={me.avatar_url ?? ""} placeholder="https://…" /></label>
      </fieldset>

      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>{alum ? "Work" : "School"}</legend>
        <div className="grid2">
          <label className="fl">Job title<input className="field" name="job_title" defaultValue={me.job_title} placeholder={alum ? "Product manager" : "Research assistant"} /></label>
          <label className="fl">Company<input className="field" name="company" defaultValue={me.company} /></label>
          <label className="fl">Industry<input className="field" name="industry" defaultValue={me.industry} /></label>
          <label className="fl">City
            <select className="field" name="city" defaultValue={me.city ?? ""}>
              <option value="">Not set</option>
              {cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <label className="fl">College
            <select className="field" name="college" defaultValue={me.college ?? ""}>
              <option value="">Not set</option>
              {colleges.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <label className="fl">Major<input className="field" name="major" defaultValue={me.major} /></label>
          <label className="fl">Degree<input className="field" name="degree" defaultValue={me.degree} placeholder="BS, MS, PhD…" /></label>
          <label className="fl">Class year<input className="field" name="grad_year" type="number" min={1950} max={2040} defaultValue={me.grad_year ?? ""} /></label>
          <label className="fl">Hometown<input className="field" name="hometown" defaultValue={me.hometown} /></label>
        </div>
      </fieldset>

      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>{alum ? "Open to" : "Looking for"}</legend>
        <p className="sm muted">This drives who gets suggested to you, and who finds you.</p>
        <Picker name="Open to" options={Object.entries(OPEN_TO)} value={openTo} onChange={setOpenTo} />
      </fieldset>

      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>Interests</legend>
        <Picker name="Interests" options={interestOpts} value={likes} onChange={setLikes} />
        <span className="label" style={{ marginTop: 8 }}>Down for, in person</span>
        <p className="sm muted" style={{ marginTop: -6 }}>Things you’d actually show up for this month.</p>
        <Picker name="Down for" options={interestOpts} value={downFor} onChange={setDownFor} />
      </fieldset>

      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>Prompts</legend>
        {prompts.map((p, i) => (
          <div key={i} className="grid2" style={{ alignItems: "end" }}>
            <label className="fl">Prompt
              <input className="field" list="prompt-ideas" value={p.q} onChange={(e) => setPrompts((l) => l.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
            </label>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <label className="fl" style={{ flex: 1 }}>Answer
                <input className="field" value={p.a} maxLength={280} onChange={(e) => setPrompts((l) => l.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
              </label>
              <button type="button" className="icon-btn" aria-label="Remove prompt" onClick={() => setPrompts((l) => l.filter((_, j) => j !== i))}><X size={16} /></button>
            </div>
          </div>
        ))}
        <datalist id="prompt-ideas">{PROMPT_IDEAS.map((q) => <option key={q} value={q} />)}</datalist>
        {prompts.length < 3 && (
          <button type="button" className="btn quiet" style={{ alignSelf: "start" }} onClick={() => setPrompts((l) => [...l, { q: PROMPT_IDEAS[l.length] ?? "", a: "" }])}>
            <Plus size={14} /> Add a prompt
          </button>
        )}
      </fieldset>

      <fieldset className="form">
        <legend className="h3" style={{ marginBottom: 4 }}>Links</legend>
        <div className="grid2">
          {SOCIALS.map((n) => (
            <label key={n} className="fl" style={{ textTransform: "capitalize" }}>{n}
              <input className="field" name={`social_${n}`} type="url" pattern="https://.*" defaultValue={me.socials[n] ?? ""} placeholder="https://…" style={{ textTransform: "none" }} />
            </label>
          ))}
        </div>
      </fieldset>

      <label className="row" style={{ gap: 10 }}>
        <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} />
        <span>Show me in the directory and on suggestions</span>
      </label>

      <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save profile"}</button></div>
    </form>
  );
}
