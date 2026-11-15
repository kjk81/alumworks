// Display helpers shared by server and client components.
import type { NotificationRow } from "./models";
import { formatClock } from "./time";
import type { OppType, PostKind, ProfileKind } from "./vocab";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** ’18 */
export const classYear = (y: number | null | undefined) => (y ? `’${String(y).slice(-2)}` : "");

export const KIND_LABEL: Record<ProfileKind, string> = { student: "Student", alumni: "Alum", official: "Official" };

export const POST_KIND_LABEL: Record<PostKind, string> = {
  opportunity: "Opportunity",
  discussion: "Discussion",
  lfg: "Looking for people",
  announcement: "Announcement",
};

export const OPP_LABEL: Record<OppType, string> = {
  "full-time": "Full-time",
  internship: "Internship",
  "co-op": "Co-op",
  "part-time": "Part-time",
  contract: "Contract",
  mentorship: "Mentorship",
  referral: "Referral",
  volunteer: "Volunteer",
  other: "Other",
};

export const AUDIENCE_LABEL = { all: "Everyone", alumni: "Alumni only", student: "Students only" } as const;

const REGION: Record<string, string> = { ATL: "GA", SFO: "CA", NYC: "NY", SEA: "WA", LAX: "CA", AUS: "TX", CHI: "IL", BOS: "MA", CLT: "NC", DEN: "CO", TOR: "ON", MIA: "FL", VAN: "BC" };

/** "Atlanta, GA" from a city row. */
export const placeName = (c: { code: string; name: string }) => (REGION[c.code] && !c.name.includes(",") ? `${c.name}, ${REGION[c.code]}` : c.name);

/** "05/12/2025" */
export const slashDate = (iso: string, tz = "America/New_York") =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "2-digit", day: "2-digit", year: "numeric" }).format(new Date(iso));

const TZ_SHORT: Record<string, string> = { "America/New_York": "ET", "America/Toronto": "ET", "America/Chicago": "CT", "America/Denver": "MT", "America/Los_Angeles": "PT", "America/Vancouver": "PT" };

/** "4:00 PM ET" */
export const clockTz = (iso: string, tz = "America/New_York") =>
  `${new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso))} ${TZ_SHORT[tz] ?? ""}`.trim();

const TZ = "America/New_York";

/** "TUE" / "NOV 17" / "6:30 PM" parts for the time column. */
export function whenParts(iso: string, tz = TZ) {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).format(d);
  return { dow: f({ weekday: "short" }).toUpperCase(), date: f({ month: "short", day: "numeric" }).toUpperCase(), day: f({ day: "numeric" }), mon: f({ month: "short" }).toUpperCase(), time: formatClock(d, tz) };
}

export function whenLine(iso: string, tz = TZ) {
  const p = whenParts(iso, tz);
  return `${p.dow.charAt(0)}${p.dow.slice(1).toLowerCase()} ${p.mon.charAt(0)}${p.mon.slice(1).toLowerCase()} ${p.day} · ${p.time}`;
}

/** Keeps only the next occurrence of each recurring series (lists are sorted soonest first). */
export function nextOfSeries<T extends { series_id?: string | null }>(list: T[]) {
  const seen = new Set<string>();
  return list.filter((e) => !e.series_id || (!seen.has(e.series_id) && !!seen.add(e.series_id)));
}

/** ISO timestamp n days from now. */
export const daysFromNow = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
/** True once `iso` is more than `graceHours` in the past. */
export const isPast = (iso: string, graceHours = 0) => new Date(iso).getTime() < Date.now() - graceHours * 3600e3;

export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Where a notification should take you. */
const LEGACY_LINKS: Record<string, string> = { "/profile": "/me", "/directory": "/people" };

export function notifHref(n: Pick<NotificationRow, "type" | "link" | "event_id" | "group_id" | "post_id" | "thread_id" | "actor_id" | "invite_id">) {
  if (n.type === "connection_request") return "/inbox?tab=requests";
  if (n.type === "connection_accepted" && n.actor_id) return `/people/${n.actor_id}`;
  if (n.type === "badge") return "/me";
  if (n.thread_id) return `/inbox/${n.thread_id}`;
  if (n.invite_id) return "/inbox?tab=invites";
  if (n.event_id) return `/events/${n.event_id}`;
  if (n.group_id) return `/groups/${n.group_id}`;
  if (n.post_id) return `/posts/${n.post_id}`;
  if (n.link && n.link.startsWith("/")) return LEGACY_LINKS[n.link] ?? n.link;
  if (n.actor_id) return `/people/${n.actor_id}`;
  return "/inbox?tab=notifications";
}

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
export const many = (v: string | string[] | undefined) => (v === undefined ? undefined : (Array.isArray(v) ? v : [v]).filter(Boolean));
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Friendlier wording for errors the UI sees often. */
export function humanError(msg: string) {
  if (msg === "No profile") return "Finish setting up your profile first.";
  return msg;
}
