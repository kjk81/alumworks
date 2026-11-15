import { MapPin, Users } from "lucide-react";
import Link from "next/link";
import { clockTz, whenParts } from "@/lib/ui";
import { unslug } from "@/lib/vocab";
import { Faces } from "./kit";

export type EventCardData = {
  id: string;
  title: string;
  starts_at: string;
  venue_name?: string | null;
  address?: string | null;
  cover_url?: string | null;
  cancelled_at?: string | null;
  tags?: string[];
  going_count: number;
  faces?: { name: string; avatar_url: string | null }[];
  host?: string | null;
};

/** One event as a card: time, title, host and venue, who's attending, tags, cover. */
export function EventCard({ e, tz, num, compact, coverLeft, sel, going, id }: { e: EventCardData; tz?: string; num?: number; compact?: boolean; coverLeft?: boolean; sel?: boolean; going?: boolean; id?: string }) {
  const w = whenParts(e.starts_at, tz);
  const tags = [going && "You’re going", ...(e.tags ?? []).slice(0, 3).map(unslug)].filter(Boolean) as string[];
  const venue = e.venue_name || e.address;
  return (
    <article id={id} className={`ecard ${compact ? "compact" : ""} ${coverLeft ? "cover-left" : ""} ${sel ? "sel" : ""} ${e.cancelled_at ? "cancelled" : ""}`}>
      <div style={{ minWidth: 0 }}>
        <div className="time num">{num != null && <span className="num-badge">{num}</span>}{clockTz(e.starts_at, tz)}{e.cancelled_at ? " · Cancelled" : ""}</div>
        <h3 className="ttl"><Link href={`/events/${e.id}`}>{e.title}</Link></h3>
        {e.host && <div className="ln"><Users size={14} aria-hidden /> {e.host}</div>}
        {venue && <div className="ln"><MapPin size={14} aria-hidden /> <span className="ell">{venue}</span></div>}
      </div>
      <div className="cover" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {e.cover_url ? <img src={e.cover_url} alt="" /> : (
          <span style={{ display: "grid", placeItems: "center", height: "100%", textAlign: "center", lineHeight: 1.1, color: "var(--text-2)", fontSize: 12 }}>
            <span>{w.mon}<b className="serif" style={{ display: "block", fontSize: compact ? 26 : 32, fontWeight: 600, color: "var(--text-1)" }}>{w.day}</b></span>
          </span>
        )}
      </div>
      <div className="att">
        <span className="lbl">
          Attending:
          {e.going_count ? <Faces faces={e.faces ?? []} total={e.going_count} me={going} max={5} /> : <span className="sm muted" style={{ fontWeight: 400 }}>No one yet</span>}
        </span>
        {tags.length > 0 && <span className="tags">{tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>}
      </div>
    </article>
  );
}
