"use client";

import { useState, type ReactNode } from "react";
import { distText, streetViewUrl } from "@/lib/geo";
import type { Item, Post } from "@/lib/types";
import { useApp } from "./store";
import { ActBtn, Avatar, ProfileCard, Icon, cover, hue } from "./ui";

function Frame({ onClose, plain, children }: { onClose: () => void; plain?: boolean; children: ReactNode }) {
  return (
    <div className="ovl" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={plain ? "modal" : "card modal"} role="dialog" aria-modal="true">
        <button className="iconbtn x" onClick={onClose} aria-label="Close"><Icon n="x" s={16} /></button>
        {children}
      </div>
    </div>
  );
}

export function ModalHost() {
  const a = useApp();
  const m = a.modal;
  if (!m) return null;
  if (m.t === "item") {
    const it = a.item(m.id);
    return it ? <ItemModal it={it} /> : null;
  }
  if (m.t === "person") {
    const p = a.person(m.id);
    return p ? <Frame plain onClose={a.closeModal}><ProfileCard p={p} /></Frame> : null;
  }
  if (m.t === "notifs") return <NotifModal />;
  return <ComposeModal />;
}

function ItemModal({ it }: { it: Item }) {
  const a = useApp();
  const ev = it.kind === "event";
  const gr = it.kind === "group";
  const pool = a.people.filter((p) => !p.stu && !p.official && p.id !== a.me.id);
  const start = pool.length ? hue(it.id) % pool.length : 0;
  const gs = [...pool.slice(start), ...pool.slice(0, start)].slice(0, 6);
  const host = (it.by && a.person(it.by)) || pool.find((p) => p.city === it.city) || pool[0];
  const st = a.going.includes(it.id) ? "going" : a.maybe.includes(it.id) ? "maybe" : "";
  const th = gr ? a.threads.find((t) => t.item === it.id) : undefined;
  const first = (i: number) => gs[i]?.name.split(" ")[0] ?? "Someone";

  return (
    <Frame onClose={a.closeModal}>
      <div style={{ height: 150, ...cover(it.title) }} />
      <div className="composer">
        <span className="tag" style={{ alignSelf: "flex-start" }}>{it.kind} · {it.tag}</span>
        <h2 style={{ fontSize: 24 }}>{it.title}</h2>
        <div className="muted">{it.when}</div>
        <div className="muted sm"><Icon n="pin" s={13} /> {a.city(it.city).name} · {distText(a.dist(it.city))}</div>
        {host && (
          <div className="row">
            <Avatar name={host.name} size={32} />
            <span className="sm">{ev ? "Hosted" : gr ? "Run" : "Posted"} by <b>{host.name}</b></span>
          </div>
        )}
        {gs.length > 1 && (
          <div className="row">
            <div className="stack-av">{gs.map((g) => <Avatar key={g.id} name={g.name} size={34} />)}</div>
            <span className="sm">
              {it.n < 3 ? (
                `You would be one of the first. Alumni near ${a.city(it.city).name} get an invite.`
              ) : (
                <><b>{first(0)}</b>, <b>{first(1)}</b> and {it.n - 2} others {ev ? "are going" : gr ? "are in this group" : "applied"}</>
              )}
            </span>
          </div>
        )}
        {ev && (
          <div className="prompt"><small>Host update</small><p>Doors at 6:30. Name tags are optional, snacks are not.</p></div>
        )}
        {ev ? (
          <div className="seg" role="group" aria-label="RSVP" style={{ alignSelf: "flex-start" }}>
            {([["going", "Going"], ["maybe", "Maybe"], ["none", "Can’t go"]] as const).map(([k, l]) => (
              <button key={k} className={st === k ? "on" : ""} onClick={() => a.rsvp(it, k)}>{l}</button>
            ))}
          </div>
        ) : (
          <div><ActBtn it={it} /></div>
        )}
        <div className="row wrap">
          <button className="btn ghost sm" onClick={() => a.toast(`Invite sent to alumni near ${a.city(it.city).name}`)}>Invite alumni nearby</button>
          <button className="btn ghost sm" onClick={() => a.showOnMap(it.id)}><Icon n="map" s={14} /> See on map</button>
          <a className="btn ghost sm" href={streetViewUrl(it.lat, it.lng)} target="_blank" rel="noopener noreferrer">Street view</a>
          {th && <button className="btn ghost sm" onClick={() => a.openGroupChat(it.id)}>Open group chat</button>}
        </div>
      </div>
    </Frame>
  );
}

function NotifModal() {
  const a = useApp();
  const close = () => { a.readNotifs(); a.closeModal(); };
  return (
    <Frame onClose={close}>
      <div style={{ padding: "20px 20px 12px" }}>
        <h2 style={{ fontSize: 22 }}>Notifications</h2>
        <p className="muted sm" style={{ margin: "4px 0 0" }}>Push and email, Partiful style: RSVPs, reminders, replies and Send-to-all posts.</p>
      </div>
      {a.notifs.length === 0 && <div className="empty">Nothing yet.</div>}
      {a.notifs.map((n) => (
        <button key={n.id} className={`notif ${n.new ? "new" : ""}`} onClick={() => { a.readNotifs(); a.openNotif(n); }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: "var(--surface2)", display: "grid", placeItems: "center", color: "var(--accent)", flex: "none" }}>
            <Icon n={n.ic || "bell"} s={18} />
          </div>
          <div style={{ textAlign: "left" }}>
            <b className="sm">{n.t}</b>
            <div className="muted sm">{n.s}</div>
          </div>
        </button>
      ))}
    </Frame>
  );
}

function ComposeModal() {
  const a = useApp();
  const rec = a.role === "recruiter";
  const aud = rec ? ["Students and recent grads"] : ["All alumni", ...a.cities.map((c) => `Alumni in ${c.name}`), "Students and recent grads"];
  const kinds: [Post["kind"], string][] = rec ? [["job", "Job posting"]] : [["announce", "Announcement"], ["job", "Job posting"], ["group", "Group invite"], ["talk", "Discussion"]];
  const [kind, setKind] = useState<Post["kind"]>(kinds[0][0]);
  const [to, setTo] = useState(aud[0]);
  const [item, setItem] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [biz, setBiz] = useState(rec);
  const n = a.reach(to);

  return (
    <Frame onClose={a.closeModal}>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          a.publish({ kind, aud: to, item: item || undefined, title: title.trim(), body: body.trim(), biz });
        }}
      >
        <h2 style={{ fontSize: 22 }}>{rec ? "Post a role" : "New post"}</h2>
        <label>Type
          <select className="field" value={kind} onChange={(e) => setKind(e.target.value as Post["kind"])}>
            {kinds.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Send to
          <select className="field" value={to} onChange={(e) => setTo(e.target.value)}>
            {aud.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label>Attach an event or group (optional)
          <select className="field" value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">None</option>
            {a.items.filter((i) => i.kind !== "job").map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
          </select>
        </label>
        <label>Title
          <input className="field" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is this about?" />
        </label>
        <label>Message
          <textarea required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Keep it casual. Applicants will message you, not upload a resume." />
        </label>
        <label className="row">
          <input type="checkbox" checked={biz} onChange={(e) => setBiz(e.target.checked)} /> Route replies to my Business inbox
        </label>
        <div className="card banner" style={{ margin: 0 }}>
          <span className="sm">Will notify {n.toLocaleString()} {to === "Students and recent grads" ? "students" : "alumni"} by push and email.</span>
        </div>
        <button className="btn" style={{ alignSelf: "flex-start" }}>Send to all</button>
      </form>
    </Frame>
  );
}


