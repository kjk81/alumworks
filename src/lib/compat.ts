// Maps database rows (models.ts) onto the current UI view model (types.ts).
// Live data (db.ts) and demo data (seed.ts) both go through here, so they can't drift apart.
import type { CityRow, EventRow, GroupRow, NotificationRow, PostRow, ProfileRow } from "./models";
import type { Item, Notif, Person, Post } from "./types";
import { ago, formatCadence, formatWhen } from "./time";
import { OPEN_TO, unslug, type Audience } from "./vocab";

/** interest slug -> label */
export type Labels = ReadonlyMap<string, string>;
export type Cities = ReadonlyMap<string, Pick<CityRow, "name" | "lat" | "lon" | "tz">>;

const label = (labels: Labels, slug: string) => labels.get(slug) ?? unslug(slug);
const tagOf = (labels: Labels, slug: string | null | undefined) => (slug ? label(labels, slug).toLowerCase() : "");
export const oppLabel = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type PersonSrc = Pick<
  ProfileRow,
  "id" | "kind" | "first_name" | "last_name" | "headline" | "job_title" | "company" | "city" | "grad_year" | "major" | "interests" | "open_to" | "prompts"
> &
  Partial<Pick<ProfileRow, "name" | "availability">>;

export function toPerson(r: PersonSrc, labels: Labels): Person {
  const stu = r.kind === "student";
  return {
    id: r.id,
    name: r.name ?? `${r.first_name} ${r.last_name}`.trim(),
    role: r.job_title || r.headline || (stu ? "Student" : r.kind === "official" ? "Official account" : ""),
    co: r.company || (stu ? "Georgia Tech" : ""),
    city: r.city ?? "",
    yr: r.grad_year,
    maj: r.major,
    int: r.interests.map((s) => label(labels, s)),
    open: r.open_to.map((s) => OPEN_TO[s] ?? unslug(s)),
    q: r.prompts[0]?.q ?? "",
    a: r.prompts[0]?.a ?? "",
    stu,
    official: r.kind === "official",
    avail: r.availability ?? [],
  };
}

export type EventSrc = Pick<EventRow, "id" | "title" | "starts_at" | "city" | "lat" | "lng" | "tags" | "going_count" | "host_id">;

export function toEventItem(e: EventSrc, cities: Cities, labels: Labels): Item | null {
  const c = e.city ? cities.get(e.city) : undefined;
  const lat = e.lat ?? c?.lat;
  const lng = e.lng ?? c?.lon;
  if (lat == null || lng == null) return null;
  return {
    id: e.id, city: e.city ?? "", kind: "event", title: e.title, when: formatWhen(e.starts_at, c?.tz), n: e.going_count,
    tag: tagOf(labels, e.tags[0]), by: e.host_id ?? undefined, lat, lng,
  };
}

export type GroupSrc = Pick<GroupRow, "id" | "name" | "topic" | "tags" | "city" | "lat" | "lng" | "member_count" | "created_by">;
export type Cadence = { weekday: number; start_time: string };

export function toGroupItem(g: GroupSrc, cities: Cities, labels: Labels, cadence?: Cadence): Item | null {
  const c = g.city ? cities.get(g.city) : undefined;
  const lat = g.lat ?? c?.lat;
  const lng = g.lng ?? c?.lon;
  if (lat == null || lng == null) return null;
  const meets = cadence ? ` · ${formatCadence(cadence.weekday, cadence.start_time.slice(0, 5))}` : "";
  return {
    id: g.id, city: g.city ?? "", kind: "group", title: g.name, when: `${g.member_count} members${meets}`, n: g.member_count,
    tag: tagOf(labels, g.topic ?? g.tags[0]), by: g.created_by ?? undefined, lat, lng,
  };
}

export type PostSrc = Pick<
  PostRow,
  | "id" | "author_id" | "kind" | "title" | "body" | "audience" | "city" | "group_id" | "event_id" | "opp_type" | "company" | "location_text"
  | "like_count" | "comment_count" | "interested_count" | "created_at"
>;

const oppTitle = (p: PostSrc) => (p.company && !p.title.includes(p.company) ? `${p.title} · ${p.company}` : p.title);

/** Opportunities with a city show up as map pins (the UI's "job" items), scattered a little around the city center. */
export function toJobItem(p: PostSrc, cities: Cities): Item | null {
  const c = p.kind === "opportunity" && p.city ? cities.get(p.city) : undefined;
  if (!c) return null;
  const a = [...p.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 360;
  return {
    id: p.id, city: p.city!, kind: "job", title: oppTitle(p), when: [p.opp_type && oppLabel(p.opp_type), p.location_text].filter(Boolean).join(" · "),
    n: p.interested_count, tag: p.opp_type ?? "", by: p.author_id,
    lat: +(c.lat + Math.sin(a) * 0.12).toFixed(4), lng: +(c.lon + Math.cos(a) * 0.16).toFixed(4),
  };
}

const POST_KIND = { announcement: "announce", opportunity: "job", discussion: "talk", lfg: "group" } as const;

export function audienceLabel(aud: Audience, cityName?: string) {
  const who = aud === "alumni" ? "Alumni" : aud === "student" ? "Students" : "Everyone";
  if (cityName) return `${who} in ${cityName}`;
  return aud === "all" ? "Everyone" : `${who} only`;
}

/** Inverse of audienceLabel. */
export function parseAudience(lbl: string, cities: { code: string; name: string }[]): { audience: Audience; city: string | null } {
  const [who, cityName] = lbl.split(" in ");
  const audience: Audience = who.startsWith("Alumni") ? "alumni" : who.startsWith("Students") ? "student" : "all";
  return { audience, city: cityName ? (cities.find((c) => c.name === cityName)?.code ?? null) : null };
}

export function toPost(p: PostSrc, cities: Cities): Post {
  const cityName = p.city ? cities.get(p.city)?.name : undefined;
  const opp = p.kind === "opportunity";
  return {
    id: p.id, by: p.author_id, kind: POST_KIND[p.kind], title: opp ? oppTitle(p) : p.title, body: p.body,
    aud: audienceLabel(p.audience, cityName), time: ago(p.created_at), likes: p.like_count, replies: p.comment_count || undefined,
    loc: opp ? (p.location_text ?? cityName) : undefined, co: p.company ?? undefined, jt: p.opp_type ? oppLabel(p.opp_type) : undefined,
    item: p.event_id ?? p.group_id ?? undefined,
  };
}

export const toNotif = (n: Pick<NotificationRow, "id" | "title" | "body" | "is_new" | "icon" | "thread_id" | "event_id" | "group_id" | "link">): Notif => ({
  id: String(n.id), t: n.title, s: n.body, new: n.is_new, ic: n.icon,
  th: n.thread_id ?? undefined, ref: n.event_id ?? n.group_id ?? undefined, go: n.link ?? undefined,
});
