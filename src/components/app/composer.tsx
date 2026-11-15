"use client";

import { Briefcase, Megaphone, MessageCircle, Plus, SendHorizontal, Users } from "lucide-react";
import { useState } from "react";
import { createPost, type NewPost } from "@/app/actions/posts";
import type { CityRow, InterestRow } from "@/lib/models";
import { atLocal } from "@/lib/time";
import { OPP_LABEL, POST_KIND_LABEL } from "@/lib/ui";
import { OPP_TYPES, type Audience, type OppType, type PostKind, type ProfileKind } from "@/lib/vocab";
import { useAct } from "./act";
import { Avatar } from "./kit";

const KIND_ICON: Record<PostKind, typeof Users> = { lfg: Users, discussion: MessageCircle, opportunity: Briefcase, announcement: Megaphone };

type Props = {
  me?: { name: string; avatar_url: string | null; kind: string };
  myKind: ProfileKind;
  myCity: string | null;
  cities: CityRow[];
  interests: InterestRow[];
  groupId?: string;
  kinds?: PostKind[];
  prompt?: string;
};

const PLACEHOLDER: Record<PostKind, string> = {
  lfg: "Looking for people to… (play pickleball Tuesday, split a cabin, study for 2110)",
  discussion: "Ask the network something",
  opportunity: "Role title, e.g. Backend Intern, Summer 2027",
  announcement: "What should everyone know?",
};

export function Composer({ me, myKind, myCity, cities, interests, groupId, kinds, prompt = "What’s on your mind?" }: Props) {
  const allowed = (kinds ?? (["lfg", "discussion", "opportunity", "announcement"] as PostKind[])).filter(
    (k) => myKind !== "student" || (k !== "opportunity" && k !== "announcement"),
  );
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<PostKind>(allowed[0] ?? "discussion");
  const [err, setErr] = useState("");
  const { act, pending } = useAct();
  const audiences: Audience[] = myKind === "official" ? ["all", "alumni", "student"] : ["all", myKind as Audience];

  if (!open)
    return (
      <div className="composer">
        <div className="composer-open">
          {me ? <Avatar p={me} size={24} /> : <span />}
          <button type="button" className="link" style={{ color: "var(--text-3)", textAlign: "left" }} onClick={() => setOpen(true)}>{prompt}</button>
          <button type="button" className="tag" style={{ border: 0, cursor: "pointer", gap: 3 }} onClick={() => setOpen(true)}>
            <Plus size={11} aria-hidden /> Add tag
          </button>
        </div>
        <div className="composer-tools">
          {allowed.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <button key={k} type="button" className="icon-btn" aria-label={`New ${POST_KIND_LABEL[k].toLowerCase()} post`} title={POST_KIND_LABEL[k]} onClick={() => { setKind(k); setOpen(true); }}>
                <Icon size={16} strokeWidth={1.8} />
              </button>
            );
          })}
          <span className="grow" />
          <button type="button" className="icon-btn" aria-label="Write a post" onClick={() => setOpen(true)}>
            <SendHorizontal size={19} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setErr("");
    const s = (k: string) => String(fd.get(k) ?? "").trim();
    const iso = (k: string) => (s(k) ? new Date(s(k)).toISOString() : undefined);
    if (!s("title")) return setErr("Add a title.");
    const p: NewPost = { kind, title: s("title"), body: s("body"), audience: (s("audience") || "all") as Audience, city: s("city") || null, groupId };
    if (kind === "opportunity") Object.assign(p, { oppType: s("opp_type") as OppType, company: s("company"), locationText: s("location"), remote: fd.get("remote") === "on", applyUrl: s("apply_url") || undefined, expiresAt: s("expires_at") ? atLocal(s("expires_at"), "23:59", "America/New_York").toISOString() : undefined });
    if (kind === "lfg") Object.assign(p, { activity: s("activity") || undefined, happensAt: iso("happens_at") });
    const ok = await act(() => createPost(p), { ok: "Posted" });
    if (ok) setOpen(false);
  }

  return (
    <form className="composer form" onSubmit={submit}>
      <div className="chips" role="radiogroup" aria-label="Post type">
        {allowed.map((k) => (
          <button type="button" key={k} role="radio" aria-checked={kind === k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{POST_KIND_LABEL[k]}</button>
        ))}
      </div>
      <label className="fl">Title<input className="field" name="title" required maxLength={200} placeholder={PLACEHOLDER[kind]} autoFocus /></label>
      {kind === "opportunity" && (
        <>
          <div className="grid3">
            <label className="fl">Type
              <select className="field" name="opp_type" defaultValue="internship">{OPP_TYPES.map((t) => <option key={t} value={t}>{OPP_LABEL[t]}</option>)}</select>
            </label>
            <label className="fl">Company<input className="field" name="company" /></label>
            <label className="fl">Location<input className="field" name="location" placeholder="Atlanta, hybrid" /></label>
          </div>
          <div className="grid2">
            <label className="fl">Apply link<input className="field" name="apply_url" type="url" placeholder="https://…" pattern="https://.*" title="Use an https:// link" /></label>
            <label className="fl">Closes<input className="field" name="expires_at" type="date" /></label>
          </div>
          <label className="check"><input type="checkbox" name="remote" /> Remote OK</label>
        </>
      )}
      {kind === "lfg" && (
        <div className="grid2">
          <label className="fl">Activity
            <select className="field" name="activity" defaultValue=""><option value="">Something else</option>{interests.map((i) => <option key={i.slug} value={i.slug}>{i.label}</option>)}</select>
          </label>
          <label className="fl">When<input className="field" name="happens_at" type="datetime-local" /></label>
        </div>
      )}
      <label className="fl">Details<textarea className="field" name="body" maxLength={5000} /></label>
      <div className="grid2">
        <label className="fl">Who sees it
          <select className="field" name="audience" defaultValue="all">{audiences.map((a) => <option key={a} value={a}>{a === "all" ? "Everyone" : a === "alumni" ? "Alumni only" : "Students only"}</option>)}</select>
        </label>
        {!groupId && (
          <label className="fl">City
            <select className="field" name="city" defaultValue={kind === "discussion" || kind === "announcement" ? "" : (myCity ?? "")}><option value="">Anywhere</option>{cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
          </label>
        )}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn quiet" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn" disabled={pending}>{pending ? "Posting…" : "Post"}</button>
      </div>
    </form>
  );
}
