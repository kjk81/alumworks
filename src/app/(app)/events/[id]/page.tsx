import { ExternalLink, MapPin, MessagesSquare, Repeat } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelEventButton, InviteButton, RsvpControl } from "@/components/app/controls";
import { Avatar, KindTag, proofLine, Seats } from "@/components/app/kit";
import { vocabulary } from "@/lib/queries/discovery";
import { getEvent } from "@/lib/queries/events";
import { getMe, peopleByIds } from "@/lib/queries/people";
import { AUDIENCE_LABEL, isPast, whenParts } from "@/lib/ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const d = await getEvent((await params).id);
  return { title: d?.event.title ?? "Event" };
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, me, vocab] = await Promise.all([getEvent(id), getMe(), vocabulary()]);
  if (!d) notFound();
  const { event: e, group, proof, threadId } = d;
  const city = vocab.cities.find((c) => c.code === e.city);
  const w = whenParts(e.starts_at, city?.tz);
  const end = e.ends_at ? whenParts(e.ends_at, city?.tz).time : null;
  const host = e.host_id ? (await peopleByIds([e.host_id]))[e.host_id] : undefined;
  const isHost = !!me && me.id === e.host_id;
  const past = isPast(e.starts_at, 3);
  const full = e.capacity != null && e.going_count >= e.capacity && proof?.me !== "going";

  return (
    <main className="page cols-2">
      <div>
        <Link href="/events" className="sm muted">← Events</Link>
        <div className="event-head">
          <span className="when big">{w.dow}<b className="num">{w.day}</b>{w.mon}</span>
          <div>
            <h1 className="h1">{e.title}</h1>
            <p style={{ fontSize: 15.5 }}>
              {w.time}{end && `–${end}`}
              {e.series_id && <span className="muted"> · <Repeat size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> repeats</span>}
              {e.audience !== "all" && <span className="muted"> · {AUDIENCE_LABEL[e.audience]}</span>}
            </p>
            {(e.venue_name || e.address || city) && (
              <p className="sm muted"><MapPin size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> {[e.venue_name, e.address, city?.name].filter(Boolean).join(" · ")}</p>
            )}
          </div>
        </div>

        <div className="pin" />
        <section className="hop">
          <div>
            <Seats faces={proof?.preview} count={proof?.going ?? e.going_count} me={proof?.me === "going"} max={8} />
            <p className="sm" style={{ marginTop: 8 }}>{proofLine(proof, e.going_count)}{proof?.maybe ? ` · ${proof.maybe} maybe` : ""}{e.capacity ? ` · ${e.capacity} spots` : ""}</p>
          </div>
          {me && !past && (full ? <span className="alert sm">Full</span> : <RsvpControl eventId={e.id} status={proof?.me ?? null} cancelled={!!e.cancelled_at} />)}
          {past && <span className="sm muted">This happened already.</span>}
        </section>
        <div className="pin" />

        {e.cancelled_at && <p className="alert" style={{ marginTop: 16 }}>This event was cancelled.</p>}
        {e.description && <p className="prose" style={{ marginTop: 18, fontSize: 15.5 }}>{e.description}</p>}

        <div className="row" style={{ marginTop: 20 }}>
          {threadId && proof?.me && <Link href={`/inbox/${threadId}`} className="btn line"><MessagesSquare size={15} /> Event chat</Link>}
          {me && !e.cancelled_at && !past && <InviteButton target={{ eventId: e.id }} label="Invite friends" />}
          {e.external_url && <a href={e.external_url} target="_blank" rel="noreferrer" className="btn quiet"><ExternalLink size={14} /> Original page</a>}
        </div>

        {isHost && !e.cancelled_at && !past && <div className="danger-zone"><CancelEventButton eventId={e.id} /></div>}
      </div>

      <aside className="sticky">
        {host && (
          <div className="panel">
            <h2 className="label" style={{ marginBottom: 8 }}>Host</h2>
            <Link href={`/people/${host.id}`} className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
              <Avatar p={host} size={40} />
              <span><b>{host.name}</b> <KindTag kind={host.kind} /><span className="sm muted" style={{ display: "block" }}>{host.headline || host.company}</span></span>
            </Link>
          </div>
        )}
        {group && (
          <div className="panel">
            <h2 className="label" style={{ marginBottom: 6 }}>Part of</h2>
            <Link href={`/groups/${group.id}`} className="h3 u">{group.name}</Link>
            <p className="sm muted num">{group.member_count} members</p>
          </div>
        )}
        {e.source !== "swarm" && (
          <p className="sm muted" style={{ marginTop: 8 }}>Imported from {e.source === "ics" ? "a synced calendar" : "an event page"}. RSVP on the original page too if it needs a ticket.</p>
        )}
      </aside>
    </main>
  );
}
