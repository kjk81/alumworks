"use client";

import { Check, Copy, Link2, Send, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { connect, removeConnection, respondConnection } from "@/app/actions/connections";
import { cancelEvent, rsvp } from "@/app/actions/events";
import { joinGroup, leaveGroup, removeGroupMember, setMemberRole } from "@/app/actions/groups";
import { markNotificationsRead, startThread } from "@/app/actions/inbox";
import { acceptInviteLink, createInviteLink, respondInvite, sendInvites } from "@/app/actions/invites";
import { findPeople } from "@/app/(app)/reads";
import type { ConnectionStatus, PersonHit } from "@/lib/models";
import { classYear } from "@/lib/ui";
import type { RsvpStatus } from "@/lib/vocab";
import { useAct, useToast } from "./act";
import { Avatar, roleLine } from "./kit";
import { Sheet } from "./sheet";

// ---------- people ----------

export function ConnectButton({ id, status = "none", small, primary }: { id: string; status?: ConnectionStatus; small?: boolean; primary?: boolean }) {
  const { act, pending } = useAct();
  const [s, setS] = useState(status);
  const [prop, setProp] = useState(status);
  if (prop !== status) {
    setProp(status);
    setS(status);
  }
  const cls = `btn ${small ? "sm" : ""}`;
  if (s === "accepted") return <span className="sm muted"><Check size={14} style={{ display: "inline", verticalAlign: "-2px" }} /> Connected</span>;
  if (s === "pending_out") return <span className="sm muted">Request sent</span>;
  if (s === "pending_in")
    return (
      <span className="row" style={{ gap: 6 }}>
        <button className={cls} disabled={pending} onClick={() => act(() => respondConnection(id, true), { ok: "Connected", then: () => setS("accepted") })}>Accept</button>
        <button className={`${cls} line`} disabled={pending} onClick={() => act(() => respondConnection(id, false), { ok: "Request declined", then: () => setS("none") })}>Decline</button>
      </span>
    );
  return (
    <button className={`${cls} ${primary ? "" : "line"}`} disabled={pending} onClick={() => act(() => connect(id), { ok: (r) => (r === "accepted" ? "Connected" : "Request sent"), then: (r) => setS(r === "accepted" ? "accepted" : "pending_out") })}>
      <UserPlus size={14} /> Connect
    </button>
  );
}

export function RemoveConnection({ id, name }: { id: string; name: string }) {
  const { act, pending } = useAct();
  return (
    <button className="btn danger sm" disabled={pending} onClick={() => confirm(`Remove ${name} from your connections?`) && act(() => removeConnection(id), { ok: "Connection removed" })}>
      Remove connection
    </button>
  );
}

export function MessageButton({ id, label = "Message", primary }: { id: string; label?: string; primary?: boolean }) {
  const { act, pending } = useAct();
  const router = useRouter();
  return (
    <button className={`btn ${primary ? "" : "line"}`} disabled={pending} onClick={() => act(() => startThread(id), { refresh: false, then: (t) => t && router.push(`/inbox/${t}`) })}>
      <Send size={14} /> {label}
    </button>
  );
}

// ---------- events ----------

export function RsvpControl({ eventId, status, cancelled }: { eventId: string; status: "going" | "maybe" | null; cancelled?: boolean }) {
  const { act, pending } = useAct();
  const set = (s: RsvpStatus) => act(() => rsvp(eventId, s), { ok: s === "going" ? "You’re on the list" : s === "maybe" ? "Marked maybe" : "RSVP removed" });
  if (cancelled) return <span className="alert sm">Cancelled</span>;
  return (
    <span className="row" style={{ gap: 6 }}>
      <button className={`btn ${status === "going" ? "on" : ""}`} disabled={pending} onClick={() => set(status === "going" ? "none" : "going")} aria-pressed={status === "going"}>
        {status === "going" ? "You’re going" : "Hop on"}
      </button>
      <button className={`btn line ${status === "maybe" ? "on" : ""}`} disabled={pending} onClick={() => set(status === "maybe" ? "none" : "maybe")} aria-pressed={status === "maybe"}>
        Maybe
      </button>
    </span>
  );
}

export function CancelEventButton({ eventId }: { eventId: string }) {
  const { act, pending } = useAct();
  return (
    <button className="btn danger sm" disabled={pending} onClick={() => confirm("Cancel this event? Everyone going is notified.") && act(() => cancelEvent(eventId), { ok: "Event cancelled" })}>
      Cancel event
    </button>
  );
}

// ---------- groups ----------

export function JoinButton({ groupId, policy, small }: { groupId: string; policy?: string; small?: boolean }) {
  const { act, pending } = useAct();
  return (
    <button className={`btn ${small ? "sm" : ""}`} disabled={pending} onClick={() => act(() => joinGroup(groupId), { ok: "You joined" })}>
      {policy === "invite" ? "Join (invite needed)" : "Join"}
    </button>
  );
}

export function LeaveButton({ groupId }: { groupId: string }) {
  const { act, pending } = useAct();
  return (
    <button className="btn danger sm" disabled={pending} onClick={() => confirm("Leave this group?") && act(() => leaveGroup(groupId), { ok: "You left the group" })}>
      Leave group
    </button>
  );
}

export function MemberAdmin({ groupId, profileId, role, canEdit }: { groupId: string; profileId: string; role: string; canEdit: boolean }) {
  const { act, pending } = useAct();
  if (!canEdit || role === "owner") return <span className="xs muted" style={{ textTransform: "capitalize" }}>{role}</span>;
  return (
    <span className="row" style={{ gap: 4 }}>
      <select
        className="field"
        style={{ height: 30, width: 108, fontSize: 13 }}
        value={role}
        disabled={pending}
        aria-label="Role"
        onChange={(e) => act(() => setMemberRole(groupId, profileId, e.target.value as "admin" | "member"), { ok: "Role updated" })}
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
      <button className="icon-btn" style={{ width: 30, height: 30 }} disabled={pending} aria-label="Remove from group" onClick={() => confirm("Remove this member?") && act(() => removeGroupMember(groupId, profileId), { ok: "Member removed" })}>
        <X size={15} />
      </button>
    </span>
  );
}

// ---------- invites ----------

type Target = { eventId: string } | { groupId: string };

export function InviteButton({ target, label = "Invite" }: { target: Target; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn line" onClick={() => setOpen(true)}><UserPlus size={14} /> {label}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <InvitePanel target={target} onDone={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

function InvitePanel({ target, onDone }: { target: Target; onDone: () => void }) {
  const { act, pending } = useAct();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PersonHit[]>([]);
  const [picked, setPicked] = useState<PersonHit[]>([]);
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState("");

  useEffect(() => {
    const t = setTimeout(() => findPeople(q).then(setHits), 200);
    return () => clearTimeout(t);
  }, [q]);

  const send = () =>
    act(() => sendInvites(target as { eventId: string }, picked.map((p) => p.id), msg), {
      ok: (n) => (n ? `${n} invite${n === 1 ? "" : "s"} sent` : "Everyone you picked is already in"),
      then: onDone,
    });
  const makeLink = () =>
    act(() => createInviteLink(target as { eventId: string }), { refresh: false, then: (t) => t && setLink(`${location.origin}/invite/${t}`) });

  return (
    <div className="form">
      <label className="fl">Find people<input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, company or interest" autoFocus /></label>
      {hits.length > 0 && (
        <div>
          {hits.map((h) => {
            const on = picked.some((p) => p.id === h.id);
            return (
              <div key={h.id} className="person">
                <Avatar p={h} size={32} />
                <div className="who"><div className="nm">{h.name} <span className="yr">{classYear(h.grad_year)}</span></div><div className="sub">{roleLine(h)}</div></div>
                <button type="button" className={`btn sm ${on ? "on" : "line"}`} onClick={() => setPicked((l) => (on ? l.filter((p) => p.id !== h.id) : [...l, h]))}>{on ? "Added" : "Add"}</button>
              </div>
            );
          })}
        </div>
      )}
      {picked.length > 0 && <p className="sm">Inviting {picked.map((p) => p.name).join(", ")}</p>}
      <label className="fl">Note<span className="hint">Optional. Shown with the invite.</span><input className="field" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={500} /></label>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="btn quiet" onClick={makeLink} disabled={pending}><Link2 size={14} /> Make a share link</button>
        <button type="button" className="btn" onClick={send} disabled={pending || !picked.length}>Send {picked.length || ""} invite{picked.length === 1 ? "" : "s"}</button>
      </div>
      {link && (
        <div className="row panel wash" style={{ padding: 10 }}>
          <input className="field" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" style={{ flex: 1 }} />
          <button type="button" className="btn line sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast("Link copied"))}><Copy size={14} /> Copy</button>
        </div>
      )}
    </div>
  );
}

export function InviteResponse({ inviteId }: { inviteId: string }) {
  const { act, pending } = useAct();
  const router = useRouter();
  const go = (r: { event_id: string | null; group_id: string | null } | undefined) => r && router.push(r.event_id ? `/events/${r.event_id}` : `/groups/${r.group_id}`);
  return (
    <span className="row" style={{ gap: 6 }}>
      <button className="btn sm" disabled={pending} onClick={() => act(() => respondInvite(inviteId, true), { ok: "Invite accepted", then: go })}>Accept</button>
      <button className="btn line sm" disabled={pending} onClick={() => act(() => respondInvite(inviteId, false), { ok: "Invite declined" })}>Decline</button>
    </span>
  );
}

export function AcceptLink({ token }: { token: string }) {
  const { act, pending } = useAct();
  const router = useRouter();
  return (
    <button className="btn" disabled={pending} onClick={() => act(() => acceptInviteLink(token), { ok: "You’re in", then: (r) => r && router.push(r.event_id ? `/events/${r.event_id}` : `/groups/${r.group_id}`) })}>
      Accept invite
    </button>
  );
}

/** A notification row; opening it marks it read so the bell count drops. */
export function NotifLink({ id, isNew, href, className, children }: { id: number; isNew: boolean; href: string; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Link href={href} className={className} onClick={() => { if (isNew) markNotificationsRead([id]).then(() => router.refresh()); }}>
      {children}
    </Link>
  );
}

export function MarkAllRead({ disabled }: { disabled: boolean }) {
  const { act, pending } = useAct();
  return (
    <button className="btn line sm" disabled={pending || disabled} onClick={() => act(() => markNotificationsRead(), { ok: "All caught up" })}>
      Mark all read
    </button>
  );
}
