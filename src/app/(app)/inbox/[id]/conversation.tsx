"use client";

import { ArrowLeft, SendHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { markThreadRead, sendMessage } from "@/app/actions/inbox";
import { useToast } from "@/components/app/act";
import { Avatar } from "@/components/app/kit";
import type { ThreadDetail } from "@/lib/queries/inbox";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";
import { humanError } from "@/lib/ui";

type Msg = ThreadDetail["messages"][number] & { pending?: boolean };

const stamp = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export function Conversation({ thread }: { thread: ThreadDetail }) {
  const router = useRouter();
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[]>(thread.messages);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const people = Object.fromEntries(thread.members.map((m) => [m.id, m]));
  const group = thread.kind !== "direct";

  const [seen, setSeen] = useState(thread.messages);
  if (seen !== thread.messages) {
    setSeen(thread.messages);
    setMsgs((l) => [...thread.messages, ...l.filter((m) => m.pending && !thread.messages.some((x) => x.sender_id === m.sender_id && x.body === m.body))]);
  }

  useEffect(() => {
    markThreadRead(thread.id).then(() => router.refresh());
    return subscribeAsUser(createClient(), (sb) =>
      sb
        .channel(`thread-${thread.id}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `thread_id=eq.${thread.id}` }, (p) => {
          const m = p.new as Msg;
          setMsgs((l) => (l.some((x) => x.id === m.id) ? l : [...l.filter((x) => !(x.pending && x.body === m.body && x.sender_id === m.sender_id)), m]));
          // The shell refreshes on the same event, possibly before the read lands; refresh again once it has.
          if (m.sender_id !== thread.me) markThreadRead(thread.id).then(() => router.refresh());
        }),
    );
  }, [thread.id, thread.me, router]);

  // Braces matter: Chrome's scrollIntoView now returns a Promise, and an effect must return nothing or a cleanup function.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    const temp: Msg = { id: -Date.now(), sender_id: thread.me, body, created_at: new Date().toISOString(), pending: true };
    setMsgs((l) => [...l, temp]);
    setText("");
    const r = await sendMessage(thread.id, body);
    if (!r.ok) {
      setMsgs((l) => l.filter((m) => m.id !== temp.id));
      setText(body);
      toast(humanError(r.error), "error");
      return;
    }
    const saved: Msg = r.data ?? { ...temp, pending: false };
    setMsgs((l) => (l.some((m) => m.id === saved.id) ? l.filter((m) => m.id !== temp.id) : l.map((m) => (m.id === temp.id ? saved : m))));
  };

  return (
    <section className="convo" aria-label={`Conversation: ${thread.title}`}>
      <header className="convo-h">
        <Link href="/inbox" className="icon-btn back" aria-label="All conversations"><ArrowLeft size={18} /></Link>
        <div style={{ minWidth: 0 }}>
          <b className="ell" style={{ display: "block" }}>{thread.link ? <Link href={thread.link} className="u">{thread.title}</Link> : thread.title}</b>
          {group && <span className="xs muted num">{thread.members.length} people</span>}
        </div>
      </header>
      <div className="msgs" aria-live="polite">
        {msgs.length === 0 && <p className="sm muted" style={{ textAlign: "center", margin: "auto" }}>No messages yet. Say hi.</p>}
        {msgs.map((m, i) => {
          const mine = m.sender_id === thread.me;
          const who = people[m.sender_id];
          const first = i === 0 || msgs[i - 1].sender_id !== m.sender_id;
          return (
            <div key={m.id} className={`msg ${mine ? "mine" : ""} ${m.pending ? "pending" : ""}`}>
              {!mine && group && first && who && <span className="xs muted" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}><Avatar p={who} size={18} /> {who.name}</span>}
              <p>{m.body}</p>
              <span className="xs muted">{m.pending ? "Sending…" : stamp(m.created_at)}</span>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <form className="send" onSubmit={send}>
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" aria-label="Message" maxLength={4000} autoFocus />
        <button className="btn" disabled={!text.trim()} aria-label="Send"><SendHorizontal size={16} /></button>
      </form>
    </section>
  );
}
