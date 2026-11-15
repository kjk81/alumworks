"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { distText } from "@/lib/geo";
import { useApp } from "@/components/store";
import { Avatar, Icon, PostCard, ProfileCard, cover } from "@/components/ui";

type Mode = "feed" | "postings" | "swipe";

export default function FeedPage() {
  const a = useApp();
  const [mode, setMode] = useState<Mode>("feed");
  const canPost = a.role !== "student";

  return (
    <>
      <div className="row wrap" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <div className="seg">
          <button className={mode === "feed" ? "on" : ""} onClick={() => setMode("feed")}>Feed</button>
          <button className={mode === "postings" ? "on" : ""} onClick={() => setMode("postings")}><Icon n="brief" s={15} /> Postings</button>
          <button className={mode === "swipe" ? "on" : ""} onClick={() => setMode("swipe")}><Icon n="heart" s={15} /> Swipe</button>
        </div>
        {canPost ? (
          <button className="btn" onClick={() => a.openModal({ t: "compose" })}>
            <Icon n="plus" s={16} /> {a.role === "recruiter" ? "Post a role" : "New post"}
          </button>
        ) : (
          <span className="muted sm">{a.live ? "Only alumni and recruiters can post" : "Switch to Alumni or Recruiter to post"}</span>
        )}
      </div>
      {a.role === "recruiter" && (
        <div className="card banner">
          <Icon n="brief" s={20} />
          <span className="sm"><b>Recruiter access.</b> Post roles and message students directly. Replies land in your Business inbox, and alumni can refer candidates to your posts.</span>
        </div>
      )}
      {mode === "feed" && <FeedList />}
      {mode === "postings" && <Postings />}
      {mode === "swipe" && <Swipe />}
    </>
  );
}

function FeedList() {
  const a = useApp();
  const [kind, setKind] = useState("all");
  const kinds = [["all", "All"], ["job", "Jobs"], ["group", "Groups"], ["talk", "Discussions"], ["announce", "Announcements"]];
  const list = a.posts.filter((p) => kind === "all" || p.kind === kind);
  const near = [...a.items].sort((x, y) => a.dist(x.city) - a.dist(y.city) || y.n - x.n).slice(0, 4);
  const side =
    a.role === "student"
      ? a.people.filter((p) => p.open.includes("Mentoring") && !p.stu).slice(0, 3)
      : a.people.filter((p) => p.stu).slice(0, 3);
  return (
    <div className="layout">
      <div className="stack">
        <div className="row wrap" style={{ gap: 8 }}>
          {kinds.map(([k, l]) => <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        {list.map((p) => <PostCard key={p.id} p={p} />)}
        {list.length === 0 && <div className="card post muted">Nothing here yet.</div>}
      </div>
      <aside className="stack">
        <div className="card side">
          <h3>Near {a.city(a.home).name} this week</h3>
          {near.map((it) => (
            <button key={it.id} className="mini" onClick={() => a.showOnMap(it.id)} style={{ font: "inherit", color: "inherit", cursor: "pointer" }}>
              <div className="sq" style={cover(it.title)} />
              <div style={{ minWidth: 0, textAlign: "left" }}>
                <b className="sm">{it.title}</b>
                <div className="muted sm">{it.when}</div>
              </div>
            </button>
          ))}
          <Link className="btn ghost sm" href="/discover" style={{ marginTop: 8 }}>See all events</Link>
        </div>
        <div className="card side">
          <h3>{a.role === "student" ? "Mentors open this week" : a.role === "alumni" ? "Students asking for you" : "Students open to roles"}</h3>
          {side.map((p) => (
            <button key={p.id} className="mini" onClick={() => a.openModal({ t: "person", id: p.id })} style={{ font: "inherit", color: "inherit", cursor: "pointer" }}>
              <Avatar name={p.name} size={38} />
              <div style={{ textAlign: "left" }}>
                <b className="sm">{p.name}</b>
                <div className="muted sm">{p.role}{p.co ? ` · ${p.co}` : ""}</div>
              </div>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}

function Postings() {
  const a = useApp();
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [az, setAz] = useState(false);
  const types = [["all", "All"], ["Internship", "Internships"], ["Full-time", "Full-time"], ["Co-op", "Co-ops"], ["Mentorship", "Mentorships"]];
  const rows = a.posts
    .filter((p) => p.kind === "job" && (type === "all" || p.jt === type) && `${p.title} ${p.co} ${p.loc}`.toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => (az ? x.title.localeCompare(y.title) : 0));
  return (
    <>
      <div className="fil"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search roles, companies, cities" aria-label="Search postings" /></div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 16 }}>
        {types.map(([k, l]) => <button key={k} className={`chip ${type === k ? "on" : ""}`} onClick={() => setType(k)}>{l}</button>)}
      </div>
      <div className="card scroll-x">
        <table>
          <thead>
            <tr>
              <th><button onClick={() => setAz(!az)}>Role {az ? "(A to Z)" : "(newest)"}</button></th>
              <th>Type</th><th>Company</th><th>City</th><th>Posted by</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const who = a.person(p.by);
              return (
                <tr key={p.id}>
                  <td><b>{p.title.split(" · ")[0]}</b><div className="muted sm">{p.time === "now" ? "just now" : `${p.time} ago`}</div></td>
                  <td><span className="tag">{p.jt || "Role"}</span></td>
                  <td>{p.co}</td>
                  <td>{p.loc}</td>
                  <td><div className="row"><Avatar name={who?.name ?? "Alum"} size={30} /><span>{who?.name}</span></div></td>
                  <td><button className="btn sm" onClick={() => a.openThread(p.by, true)}>Message</button></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="muted">No matching postings.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted sm" style={{ marginTop: 12 }}>Applicants message the poster first. Replies land in the poster&apos;s Business inbox.</p>
    </>
  );
}

function Swipe() {
  const a = useApp();
  const [i, setI] = useState(0);
  const el = useRef<HTMLDivElement>(null);
  const yes = useRef<HTMLSpanElement>(null);
  const no = useRef<HTMLSpanElement>(null);
  const busy = useRef(false);

  const deck = useMemo(() => {
    const stuSide = a.role !== "student";
    const mine = new Set(a.me.int);
    return a.people
      .filter((p) => !p.official && p.id !== a.me.id && !!p.stu === stuSide)
      .map((p) => ({ p, shared: p.int.filter((x) => mine.has(x)) }))
      .sort((x, y) => y.shared.length - x.shared.length);
  }, [a.people, a.role, a.me.int, a.me.id]);

  const c = deck[i];

  const go = useCallback(
    (dir: "yes" | "no") => {
      if (!c || busy.current) return;
      busy.current = true;
      const node = el.current;
      if (node) {
        node.classList.remove("drag");
        node.style.transform = `translateX(${dir === "yes" ? 600 : -600}px) rotate(${dir === "yes" ? 20 : -20}deg)`;
        node.style.opacity = "0";
      }
      setTimeout(() => {
        if (dir === "yes") a.connect(c.p.id);
        setI((n) => n + 1);
        busy.current = false;
      }, 230);
    },
    [c, a],
  );

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (e.key === "ArrowRight") go("yes");
      if (e.key === "ArrowLeft") go("no");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [go]);

  const drag = useRef<{ x: number } | null>(null);
  const move = (dx: number) => {
    const node = el.current;
    if (!node) return;
    node.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
    if (yes.current) yes.current.style.opacity = String(Math.min(1, Math.max(0, dx / 110)));
    if (no.current) no.current.style.opacity = String(Math.min(1, Math.max(0, -dx / 110)));
  };

  if (!c) {
    return (
      <div className="card post empty" style={{ minHeight: 260, flexDirection: "column", gap: 12 }}>
        <b>You are caught up.</b>
        <span className="muted">New people appear as others join and update their profiles.</span>
        <button className="btn" onClick={() => setI(0)}>Start over</button>
      </div>
    );
  }

  return (
    <div className="swipe">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <span className="muted sm">{i + 1} of {deck.length} · {a.role === "student" ? "Alumni picked for you" : "Students picked for you"}</span>
        <span className="chip">{a.conn.length} connected</span>
      </div>
      {c.shared.length > 0 && (
        <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
          <span className="sm muted">You both like</span>
          {c.shared.map((x) => <span key={x} className="chip on">{x}</span>)}
        </div>
      )}
      <div
        key={c.p.id}
        ref={el}
        className="swcard drag"
        onPointerDown={(e) => { drag.current = { x: e.clientX }; el.current?.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => drag.current && move(e.clientX - drag.current.x)}
        onPointerUp={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x;
          drag.current = null;
          if (Math.abs(dx) > 110) return go(dx > 0 ? "yes" : "no");
          el.current?.classList.remove("drag");
          move(0);
          setTimeout(() => el.current?.classList.add("drag"), 260);
        }}
      >
        <span className="stamp yes" ref={yes}>CONNECT</span>
        <span className="stamp no" ref={no}>PASS</span>
        <ProfileCard p={c.p} noact />
      </div>
      <div className="swbtns">
        <button className="swb" onClick={() => go("no")} aria-label="Pass"><Icon n="x" s={26} /></button>
        <button className="swb yes" onClick={() => go("yes")} aria-label="Connect"><Icon n="heart" s={26} /></button>
      </div>
      <p className="muted sm" style={{ textAlign: "center" }}>Drag the card, use the buttons, or press the arrow keys. {distText(a.dist(c.p.city))} away.</p>
    </div>
  );
}
