"use client";

import type { CSSProperties, ReactNode } from "react";
import { distText } from "@/lib/geo";
import type { Item, Person, Post } from "@/lib/types";
import { useApp } from "./store";

const IC: Record<string, ReactNode> = {
  feed: <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  search: (<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>),
  cal: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
  mail: (<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 8l9 6 9-6" /></>),
  user: (<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  pin: (<><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
  users: (<><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2.4.6 4 2.2 4 5.2" /></>),
  brief: (<><rect x="3" y="7" width="18" height="13" rx="3" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></>),
  send: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  sun: (<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  map: (<><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" /><path d="M9 4v14M15 6v14" /></>),
  reset: <path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4" />,
  bell: (<><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 21a2 2 0 0 0 4 0" /></>),
};

export function Icon({ n, s = 20 }: { n: string; s?: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {IC[n] ?? IC.bell}
    </svg>
  );
}

export const hue = (s: string) => {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

export const cover = (t: string): CSSProperties => {
  const h = hue(t);
  return {
    background: `radial-gradient(at 15% 20%,hsl(${h} 88% 64%),transparent 55%),radial-gradient(at 85% 75%,hsl(${(h + 70) % 360} 85% 58%),transparent 55%),hsl(${(h + 25) % 360} 55% 38%)`,
  };
};

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const h = hue(name);
  const i = name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  return (
    <div className="av" style={{ width: size, height: size, fontSize: size * 0.38, background: `linear-gradient(135deg,hsl(${h} 72% 58%),hsl(${(h + 45) % 360} 70% 46%))` }}>
      {i}
    </div>
  );
}

export const unit = (it: Item) => (it.kind === "event" ? "going" : it.kind === "group" ? "members" : "applied");

export function ActBtn({ it }: { it: Item }) {
  const a = useApp();
  if (it.kind === "event") {
    const on = a.going.includes(it.id);
    return (
      <button className={`btn sm ${on ? "done" : ""}`} onClick={() => a.rsvp(it, on ? "none" : "going")}>
        {on ? <><Icon n="check" s={14} /> Going</> : a.maybe.includes(it.id) ? "Maybe" : "RSVP"}
      </button>
    );
  }
  if (it.kind === "job") {
    const host = it.by ? a.person(it.by) : undefined;
    return (
      <button className="btn sm" disabled={!host} onClick={() => it.by && a.openThread(it.by, true)}>
        <Icon n="send" s={14} /> {it.tag === "mentorship" ? "Ask to join" : `Message ${host?.name.split(" ")[0] ?? "poster"}`}
      </button>
    );
  }
  const on = a.joined.includes(it.id);
  return (
    <button className={`btn sm ${on ? "done" : ""}`} onClick={() => a.join(it)}>
      {on ? <><Icon n="check" s={14} /> Joined</> : "Join group"}
    </button>
  );
}

export function ItemCard({ it }: { it: Item }) {
  const a = useApp();
  const open = () => a.openModal({ t: "item", id: it.id });
  return (
    <article className="card ev">
      <div className="cv" onClick={open} style={cover(it.title)}>
        <span className="tag">{it.tag}</span>
      </div>
      <div className="bd">
        <h3><button className="linkbtn" onClick={open}>{it.title}</button></h3>
        <span className="muted sm">{it.when}</span>
        <span className="muted sm"><Icon n="pin" s={13} /> {a.city(it.city).name} · {distText(a.dist(it.city))}</span>
        <span className="sm"><b>{it.n}</b> {unit(it)}</span>
        <ActBtn it={it} />
      </div>
    </article>
  );
}

export function PersonCard({ p }: { p: Person }) {
  const a = useApp();
  return (
    <button className="card person" onClick={() => a.openModal({ t: "person", id: p.id })} style={{ font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left" }}>
      <div className="row">
        <Avatar name={p.name} size={48} />
        <div style={{ minWidth: 0 }}>
          <h3>{p.name}</h3>
          <div className="muted sm">{p.role}{p.co ? ` · ${p.co}` : ""}</div>
        </div>
      </div>
      <div className="muted sm"><Icon n="pin" s={13} /> {a.city(p.city).name}{p.yr ? ` · Class of ${p.yr}` : ""}{p.maj ? ` · ${p.maj}` : ""}</div>
      <div className="row wrap" style={{ gap: 6 }}>{p.open.map((o) => <span key={o} className="tag biz">{o}</span>)}</div>
      <div className="row wrap" style={{ gap: 6 }}>{p.int.map((i) => <span key={i} className="chip">{i}</span>)}</div>
    </button>
  );
}

export function ProfileCard({ p, mine, noact }: { p: Person; mine?: boolean; noact?: boolean }) {
  const a = useApp();
  const role = mine ? `${a.role === "student" ? "Student" : a.me.role || "Alum"}${p.yr ? ` · Class of ${p.yr}` : ""}` : `${p.role}${p.co ? ` · ${p.co}` : ""}`;
  const open = mine ? (a.role === "student" ? ["Mentors", "Internships"] : p.open) : p.open;
  return (
    <article className="card pcard">
      <div className="cv" style={cover(p.name)} />
      <div className="bd">
        <Avatar name={p.name} size={88} />
        <h2>{p.name}</h2>
        <div className="muted">{role}</div>
        <div className="muted sm" style={{ marginTop: 2 }}>
          <Icon n="pin" s={13} /> {a.city(p.city).name}{mine ? "" : `${p.yr ? ` · Class of ${p.yr}` : ""}${p.maj ? ` · ${p.maj}` : ""}`}
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
          {open.map((o) => <span key={o} className="tag biz">{mine && a.role === "student" ? "Looking for: " : "Open to: "}{o}</span>)}
        </div>
        {(p.q || p.a) && (
          <div className="prompt">
            <small>{p.q || "Best GT memory"}</small>
            <p>{p.a || "Add a prompt so alumni have something to reply to."}</p>
          </div>
        )}
        <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>{p.int.map((i) => <span key={i} className="chip on">{i}</span>)}</div>
        {!mine && !noact && (
          <div className="row wrap" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => a.openThread(p.id, a.role === "recruiter")}>
              <Icon n="send" s={16} /> {a.role === "recruiter" ? "Reach out" : "Say hi"}
            </button>
            {a.role === "student" && p.open.includes("Mentoring") && !p.stu && (
              <button className="btn ghost" onClick={() => a.openThread(p.id, false, "Hi, I am a CS student and would love to ask about your path. Could you spare 20 minutes?")}>
                Ask for mentorship
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

const kindLabel = { announce: "Announcement", job: "Job posting", group: "Group invite", talk: "Discussion" };

export function PostCard({ p }: { p: Post }) {
  const a = useApp();
  const who = a.person(p.by);
  const it = p.item ? a.item(p.item) : undefined;
  const liked = a.liked.includes(p.id);
  const name = who?.name ?? "Alum";
  return (
    <article className="card post">
      <div className="row">
        <Avatar name={name} size={42} />
        <div style={{ minWidth: 0 }}>
          <b>{name}</b> <span className="muted sm">{who?.yr ? `’${String(who.yr).slice(2)} · ` : ""}{who?.co || who?.role}</span>
          <div className="muted sm">{p.time === "now" ? "just now" : `${p.time} ago`} · {p.aud}</div>
        </div>
        <span style={{ marginLeft: "auto" }} className="row">
          {p.biz && <span className="tag biz">Business</span>}
          <span className="tag">{kindLabel[p.kind]}</span>
        </span>
      </div>
      <h3>{p.title}</h3>
      <p>{p.body}</p>
      <div className="acts">
        <button className="chip" onClick={() => a.like(p.id)} style={liked ? { color: "var(--accent)", borderColor: "var(--accent)" } : undefined}>
          <Icon n="heart" s={14} /> {p.likes + (liked ? 1 : 0)}
        </button>
        {p.replies ? <span className="chip">{p.replies} replies</span> : null}
        {p.kind === "job" && who && p.by !== a.me.id && (
          <button className="btn sm" onClick={() => a.openThread(p.by, true)}><Icon n="send" s={14} /> Message {name.split(" ")[0]}</button>
        )}
        {it && <ActBtn it={it} />}
      </div>
    </article>
  );
}
