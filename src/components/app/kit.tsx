// Presentational pieces with no client state: safe in server and client components.
import Link from "next/link";
import type { EventProof, ProfileRow } from "@/lib/models";
import { classYear, initials, KIND_LABEL, whenParts } from "@/lib/ui";
import type { ProfileKind } from "@/lib/vocab";

type Who = { name: string; avatar_url?: string | null; kind?: ProfileKind | string };

export function Avatar({ p, size = 36 }: { p: Who; size?: number }) {
  return (
    <span className={`av ${p.kind === "official" ? "official" : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.avatar_url ? <img src={p.avatar_url} alt="" /> : initials(p.name)}
    </span>
  );
}

export function KindTag({ kind }: { kind: ProfileKind | string }) {
  return <span className={`kind-tag ${kind}`}>{KIND_LABEL[kind as ProfileKind] ?? kind}</span>;
}

/** "Priya Raman ’18" with a link to the profile. */
export function Name({ p, link = true }: { p: Pick<ProfileRow, "id" | "name" | "grad_year">; link?: boolean }) {
  const inner = (
    <>
      {p.name} {p.grad_year ? <span className="yr">{classYear(p.grad_year)}</span> : null}
    </>
  );
  return link ? <Link href={`/people/${p.id}`} className="u" style={{ textDecorationColor: "transparent" }}>{inner}</Link> : inner;
}

export const roleLine = (p: { job_title?: string; company?: string; headline?: string; major?: string; kind?: string }) =>
  [p.job_title, p.company].filter(Boolean).join(", ") || p.headline || p.major || "";

const SHORT_MAJOR: Record<string, string> = { "Computer Science": "CS", "Computer Engineering": "CmpE", "Electrical Engineering": "EE" };

/** "CS" for Computer Science, initials for other multi-word majors. */
export const majorShort = (m?: string | null) => {
  if (!m) return "";
  if (SHORT_MAJOR[m]) return SHORT_MAJOR[m];
  const words = m.split(/\s+/).filter((w) => !/^(of|and|&|the|in)$/i.test(w));
  return words.length > 1 ? words.map((w) => w[0]!.toUpperCase()).join("") : m;
};

/** "’25 | CS" */
export const yearMajor = (p: { grad_year?: number | null; major?: string | null; company?: string | null }) =>
  [classYear(p.grad_year), majorShort(p.major) || p.company].filter(Boolean).join(" | ");

function Face({ f }: { f: Who }) {
  return (
    <span className="seat" title={f.name}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {f.avatar_url ? <img src={f.avatar_url} alt="" /> : initials(f.name)}
    </span>
  );
}

/**
 * Overlapping faces with a "+N" pill for everyone not drawn. `faces` leaves the viewer out; `me` adds a
 * "You" seat. `total` counts everyone, so You + faces + N always equals it.
 */
export function Faces({ faces, total, me = false, size = "sm", max = 4 }: { faces: Who[]; total: number; me?: boolean; size?: "sm" | "md" | "lg"; max?: number }) {
  if (!total) return null;
  const shown = faces.slice(0, Math.max(0, Math.min(max - (me ? 1 : 0), total - (me ? 1 : 0))));
  const rest = Math.max(0, total - shown.length - (me ? 1 : 0));
  return (
    <span className={`seats ${size}`} aria-label={`${total} ${total === 1 ? "person" : "people"}${me ? ", including you" : ""}`}>
      {me && <span className="seat me" title="You">You</span>}
      {shown.map((f, i) => <Face key={i} f={f} />)}
      {rest > 0 && <span className="seat more num" title={`${rest} more`}>+{rest}</span>}
    </span>
  );
}

/** Filled seats are people who hopped on; your seat lands first. */
export function Seats({ faces = [], count, me = false, max = 5 }: { faces?: Who[]; count: number; me?: boolean; max?: number }) {
  if (!count && !me) return <span className="seats"><span className="seat vacant" /><span className="seat-count muted">No one yet. Be the first.</span></span>;
  const others = Math.max(0, count - (me ? 1 : 0));
  const shown = faces.slice(0, Math.min(others, max - (me ? 1 : 0)));
  const rest = others - shown.length;
  const empties = rest > 0 ? 0 : Math.max(0, Math.min(2, max - shown.length - (me ? 1 : 0)));
  return (
    <span className="seats" aria-label={`${count} in`}>
      {me && <span className="seat me" title="You">You</span>}
      {shown.map((f, i) => <Face key={i} f={f} />)}
      {rest > 0 && <span className="seat more num" title={`${rest} more`}>+{rest}</span>}
      {Array.from({ length: empties }, (_, i) => <span key={`e${i}`} className="seat vacant" />)}
      <span className="seat-count num">{count} in</span>
    </span>
  );
}

/** "212 going · 180 alumni · 4 you know" */
export function proofLine(p: EventProof | null, going: number) {
  if (!p) return `${going} going`;
  const bits = [`${p.going} going`];
  if (p.alumni_going) bits.push(`${p.alumni_going} ${p.alumni_going === 1 ? "alum" : "alumni"}`);
  if (p.students_going) bits.push(`${p.students_going} student${p.students_going === 1 ? "" : "s"}`);
  if (p.connections_going) bits.push(`${p.connections_going} you know`);
  else if (p.group_mates_going) bits.push(`${p.group_mates_going} from your groups`);
  return bits.join(" · ");
}

type EventLike = { id: string; title: string; starts_at: string; venue_name?: string; going_count: number; series_id?: string | null; source?: string; cancelled_at?: string | null };

/** One row in an event list: date block, title and proof, optional action on the right. */
export function EventLine({ e, tz, mine, sub, children }: { e: EventLike; tz?: string; mine?: boolean; sub?: React.ReactNode; children?: React.ReactNode }) {
  const w = whenParts(e.starts_at, tz);
  return (
    <div className={`item ${mine ? "mine" : ""} ${e.cancelled_at ? "cancelled" : ""}`}>
      <span className="when">{w.dow}<b className="num">{w.day}</b>{w.mon}</span>
      <div style={{ minWidth: 0 }}>
        <Link href={`/events/${e.id}`} className="h3">{e.title}</Link>
        <div className="sm muted">
          {[w.time, e.venue_name, e.cancelled_at ? "Cancelled" : `${e.going_count} going`, e.series_id && "Repeats", e.source && e.source !== "swarm" && "Imported"].filter(Boolean).join(" · ")}
        </div>
        {sub}
      </div>
      {children ?? <span />}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <p className="h3">{title}</p>
      {children && <div className="sm">{children}</div>}
    </div>
  );
}
