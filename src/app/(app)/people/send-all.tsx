"use client";

import { CalendarDays, Mail, Send, UsersRound } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { previewBulk, sendBulk, type BulkPreview, type BulkTarget } from "@/app/actions/bulk";
import { useAct } from "@/components/app/act";
import { Sheet } from "@/components/app/sheet";
import type { Params } from "@/lib/queries/people";
import { humanError } from "@/lib/ui";

type Mode = "event" | "group" | "message";
type Option = { id: string; label: string };
type Props = { params: Params; summary: string; shown: number; events: Option[]; groups: Option[]; canMessage: boolean };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const toTarget = (m: Mode, id: string): BulkTarget | null =>
  m === "message" ? { message: true } : !id ? null : m === "event" ? { eventId: id } : { groupId: id };

/** Directory bulk action: invite everyone matching the filters to an event or group, or (alumni) message them. */
export function SendToAll({ params, summary, shown, events, groups, canMessage }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setOpen(true)} disabled={!shown}><Send size={14} aria-hidden /> Send to all</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Send to everyone here">
        <Panel params={params} summary={summary} events={events} groups={groups} canMessage={canMessage} onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

function Panel({ params, summary, events, groups, canMessage, onDone }: Omit<Props, "shown"> & { onDone: () => void }) {
  const first: Mode = events.length ? "event" : groups.length ? "group" : canMessage ? "message" : "event";
  const [mode, setMode] = useState<Mode>(first);
  const [target, setTarget] = useState(first === "event" ? (events[0]?.id ?? "") : first === "group" ? (groups[0]?.id ?? "") : "");
  const [note, setNote] = useState("");
  const [step, setStep] = useState<"compose" | "confirm">("compose");
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [err, setErr] = useState("");
  const [loading, startPreview] = useTransition();
  const { act, pending } = useAct();

  const load = (t: BulkTarget | null) => {
    if (!t) return;
    startPreview(async () => {
      const r = await previewBulk(params, t);
      if (r.ok) setPreview(r.data ?? null);
      else setErr(humanError(r.error));
    });
  };
  const check = (m: Mode, id: string) => {
    setPreview(null);
    setErr("");
    load(toTarget(m, id));
  };
  // The sheet mounts this panel on open; count the first choice's recipients once, straight away.
  useEffect(() => {
    load(toTarget(first, target));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (m: Mode) => {
    const id = m === "event" ? (events[0]?.id ?? "") : m === "group" ? (groups[0]?.id ?? "") : "";
    setMode(m);
    setTarget(id);
    setStep("compose");
    check(m, id);
  };
  const choose = (id: string) => {
    setTarget(id);
    check(mode, id);
  };

  const options = mode === "event" ? events : groups;
  const what = mode === "message" ? "" : options.find((o) => o.id === target)?.label ?? "";
  const over = preview ? preview.more || preview.matched > preview.cap : false;
  const out = preview && (preview.sends_left === 0 || preview.eligible > preview.people_left);
  const needsNote = mode === "message" && !note.trim();
  const ready = !!preview && preview.eligible > 0 && !over && !out && !needsNote && !loading;
  const noun = mode === "message" ? "message" : "invite";

  const send = () => {
    const t = toTarget(mode, target);
    if (!t) return;
    act(() => sendBulk(params, t, note.trim()), {
      ok: (r) => (r?.sent ? `${plural(r.sent, noun)} sent` : "No one new to send to"),
      refresh: false,
      then: onDone,
    });
  };

  return (
    <div className="form bulk">
      <p className="bulk-sum"><UsersRound size={16} aria-hidden /> <span>{summary}</span></p>

      {step === "compose" ? (
        <>
          <div className="chips" role="radiogroup" aria-label="What to send">
            <label className="chip radio"><input type="radio" className="sr-only" checked={mode === "event"} onChange={() => pick("event")} disabled={!events.length} /> <CalendarDays size={14} aria-hidden /> Invite to an event</label>
            <label className="chip radio"><input type="radio" className="sr-only" checked={mode === "group"} onChange={() => pick("group")} disabled={!groups.length} /> <UsersRound size={14} aria-hidden /> Invite to a group</label>
            {canMessage && <label className="chip radio"><input type="radio" className="sr-only" checked={mode === "message"} onChange={() => pick("message")} /> <Mail size={14} aria-hidden /> Message</label>}
          </div>

          {mode !== "message" && (options.length ? (
            <label className="fl">{mode === "event" ? "Event" : "Group"}
              <select className="field" value={target} onChange={(e) => choose(e.target.value)}>
                {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </label>
          ) : (
            <p className="sm muted">{mode === "event" ? "RSVP to or host an upcoming event to invite people to it." : "Join a group to invite people to it."}</p>
          ))}

          <label className="fl">{mode === "message" ? "Message" : "Note"}
            <span className="hint">{mode === "message" ? "Each person gets it as a direct message from you." : "Optional. Shown with the invite."}</span>
            <textarea className="field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={mode === "message" ? 2000 : 500} />
          </label>

          <Breakdown preview={preview} loading={loading} err={err} mode={mode} over={over} />

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" disabled={!ready} onClick={() => setStep("confirm")}>
              Review {preview && ready ? plural(preview.eligible, noun) : ""}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="bulk-confirm">
            <p className="h3">
              {mode === "message" ? <>Message {plural(preview!.eligible, "person", "people")}?</> : <>Invite {plural(preview!.eligible, "person", "people")} to <b>{what}</b>?</>}
            </p>
            {note.trim() && <blockquote className="sm">{note.trim()}</blockquote>}
            <p className="xs muted">This can’t be undone. {mode === "message" ? "Each person gets a separate direct message." : "They’ll see it in their inbox."}</p>
          </div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <button type="button" className="btn quiet" onClick={() => setStep("compose")} disabled={pending}>Back</button>
            <button type="button" className="btn" onClick={send} disabled={pending}>{pending ? "Sending…" : `Send ${plural(preview!.eligible, noun)}`}</button>
          </div>
        </>
      )}
    </div>
  );
}

function Breakdown({ preview: p, loading, err, mode, over }: { preview: BulkPreview | null; loading: boolean; err: string; mode: Mode; over: boolean }) {
  if (err) return <p className="sm alert" role="alert">{err}</p>;
  if (loading || !p) return <p className="sm muted" aria-live="polite">{loading ? "Checking who’d get it…" : ""}</p>;
  if (!p.matched) return <p className="sm muted">No one matches these filters.</p>;
  if (over) return <p className="sm alert" role="alert">{p.more ? `More than ${p.matched}` : p.matched} people match. Narrow the filters to {p.cap} or fewer to send.</p>;
  const skipped = [
    p.already > 0 && `${p.already} already ${mode === "event" ? "going or invited" : "in or invited"}`,
    p.no_access > 0 && `${p.no_access} can’t see it (audience)`,
  ].filter(Boolean);
  return (
    <div className="bulk-break" aria-live="polite">
      <p><b className="num">{p.eligible}</b> of {plural(p.matched, "person", "people")} will get {mode === "message" ? "your message" : "an invite"}{skipped.length ? `; ${skipped.join(", ")}` : ""}.</p>
      <p className="xs muted">
        {p.sends_left === 0 ? "You’ve used today’s 5 bulk sends. Try again tomorrow."
          : p.eligible > p.people_left ? `That’s more than the ${p.people_left} people you can reach today. Narrow the filters.`
          : `Up to ${p.cap} people per send. ${plural(p.sends_left, "send")} and ${p.people_left} people left today.`}
      </p>
    </div>
  );
}
