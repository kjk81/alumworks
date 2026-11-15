"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/store";
import { Avatar, Icon } from "@/components/ui";

export default function InboxPage() {
  const a = useApp();
  const [sort, setSort] = useState("recent");
  const [msg, setMsgLocal] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  let th = a.threads.filter((t) => t.box === a.box);
  if (sort === "unread") th = [...th].sort((x, y) => y.unread - x.unread);
  else if (sort === "name") th = [...th].sort((x, y) => x.name.localeCompare(y.name));
  const act = a.threads.find((t) => t.id === a.active);
  const cnt = (b: string) => a.threads.filter((t) => t.box === b && t.unread).length;

  const { draft, setDraft, readThread } = a;
  useEffect(() => {
    if (draft) { setMsgLocal(draft); setDraft(""); }
  }, [draft, setDraft]);
  useEffect(() => {
    if (act && act.unread) readThread(act.id);
  }, [act, readThread]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [act?.msgs.length, act?.id]);

  return (
    <div className={`card dm ${act ? "has" : ""}`}>
      <div className="lst">
        <div className="tabs">
          {([["primary", "Primary"], ["business", "Business"], ["groups", "Groups"]] as const).map(([k, l]) => (
            <button key={k} className={`chip ${a.box === k ? "on" : ""}`} onClick={() => a.setBox(k)}>
              {l}{cnt(k) ? ` · ${cnt(k)}` : ""}
            </button>
          ))}
        </div>
        <div className="tabs" style={{ paddingTop: 0 }}>
          <select className="field" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort inbox" style={{ width: "100%" }}>
            <option value="recent">Sort: most recent</option>
            <option value="unread">Sort: unread first</option>
            <option value="name">Sort: name</option>
          </select>
        </div>
        <div className="th">
          {th.map((t) => (
            <button key={t.id} className={`trow ${a.active === t.id ? "on" : ""}`} onClick={() => a.setActive(t.id)}>
              <Avatar name={t.name} size={40} />
              <div className="l">
                <div><b>{t.name}</b></div>
                <div className="muted sm">{t.msgs[t.msgs.length - 1]?.t ?? "No messages yet"}</div>
              </div>
              {t.unread > 0 && <span className="unread" />}
            </button>
          ))}
          {th.length === 0 && <div className="empty">Nothing in this inbox.</div>}
        </div>
      </div>
      <div className="chat">
        {act ? (
          <>
            <header>
              <button className="iconbtn back" onClick={() => a.setActive(null)} aria-label="Back"><Icon n="x" s={16} /></button>
              <Avatar name={act.name} size={40} />
              <div>
                <b>{act.name}</b>
                <div className="muted sm">{act.sub}</div>
              </div>
              {act.box !== "groups" ? (
                <div className="seg" style={{ marginLeft: "auto" }}>
                  <button className={act.box === "primary" ? "on" : ""} onClick={() => a.moveThread("primary")}>Personal</button>
                  <button className={act.box === "business" ? "on" : ""} onClick={() => a.moveThread("business")}>Business</button>
                </div>
              ) : (
                <span className="tag" style={{ marginLeft: "auto" }}>Group chat</span>
              )}
            </header>
            <div className="msgs">
              {act.msgs.map((m, i) => (
                <div key={i} className={`bubble ${m.f === "me" ? "me" : ""}`}>
                  {m.who && <small>{m.who}</small>}
                  {m.t}
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <form
              className="send"
              onSubmit={(e) => {
                e.preventDefault();
                a.send(msg);
                setMsgLocal("");
              }}
            >
              <input value={msg} onChange={(e) => setMsgLocal(e.target.value)} placeholder="Write a message" autoComplete="off" aria-label="Message" autoFocus />
              <button className="btn" aria-label="Send"><Icon n="send" s={16} /></button>
            </form>
          </>
        ) : (
          <div className="empty">Pick a conversation. Cold messages from the directory can be tagged Personal or Business, and sort themselves.</div>
        )}
      </div>
    </div>
  );
}
