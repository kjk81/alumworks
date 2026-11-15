import "server-only";
import ICAL from "ical.js";

/** Normalized external event, shared by the ICS and event-link importers. */
export type ImportedEvent = {
  uid: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  location: string;
  url: string | null;
  coverUrl: string | null;
  lat: number | null;
  lng: number | null;
};

const MAX_OCCURRENCES = 26;
const MAX_SCAN = 20_000;
const URL_RE = /https?:\/\/[^\s<>"']+/;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** Drops sentence punctuation that URL_RE swallows ("see https://lu.ma/x."), keeping balanced parentheses. */
function trimUrl(u: string): string {
  for (;;) {
    const last = u.at(-1) ?? "";
    if (".,;:!?".includes(last) || (last === ")" && count(u, "(") < count(u, ")")) || (last === "]" && count(u, "[") < count(u, "]"))) u = u.slice(0, -1);
    else return u;
  }
}

/**
 * Parses an iCal feed (Luma, Google Calendar, Meetup, ...) into events inside [from, to].
 * Recurring events expand into one row per occurrence (uid#start), with RECURRENCE-ID overrides applied.
 */
export function parseIcs(text: string, window: { from?: Date; to?: Date } = {}): ImportedEvent[] {
  const from = window.from ?? new Date(Date.now() - 3600e3);
  const to = window.to ?? new Date(Date.now() + 90 * 864e5);
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);

  const vevents = root.getAllSubcomponents("vevent");
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Component[] = [];
  for (const c of vevents) {
    if (c.hasProperty("recurrence-id")) exceptions.push(c);
    else masters.set(str(c.getFirstPropertyValue("uid")), new ICAL.Event(c));
  }
  for (const c of exceptions) masters.get(str(c.getFirstPropertyValue("uid")))?.relateException(c);

  const out: ImportedEvent[] = [];
  for (const ev of masters.values()) {
    if (str(ev.component.getFirstPropertyValue("status")).toUpperCase() === "CANCELLED") continue;
    const base = describe(ev);
    if (!ev.isRecurring()) {
      const start = ev.startDate?.toJSDate();
      if (start && start >= from && start <= to) {
        out.push({ ...base, uid: ev.uid, startsAt: start.toISOString(), endsAt: ev.endDate?.toJSDate().toISOString() ?? null });
      }
      continue;
    }
    const it = ev.iterator();
    // Bound total iterations too: a hostile RRULE (FREQ=SECONDLY from an old DTSTART) would otherwise spin through
    // millions of past occurrences synchronously and block the whole sync.
    for (let n = 0, scanned = 0, t = it.next(); t && n < MAX_OCCURRENCES && scanned < MAX_SCAN; t = it.next(), scanned++) {
      const start = t.toJSDate();
      if (start > to) break;
      if (start < from) continue;
      const occ = ev.getOccurrenceDetails(t);
      out.push({
        ...base,
        ...describe(occ.item),
        uid: `${ev.uid}#${start.toISOString()}`,
        startsAt: occ.startDate.toJSDate().toISOString(),
        endsAt: occ.endDate?.toJSDate().toISOString() ?? null,
      });
      n++;
    }
  }
  return out;
}

function describe(ev: ICAL.Event) {
  const c = ev.component;
  const geo = c.getFirstPropertyValue("geo") as unknown;
  const [lat, lng] = Array.isArray(geo) ? geo.map(Number) : [NaN, NaN];
  const description = str(ev.description);
  const found = description.match(URL_RE)?.[0];
  const url = str(c.getFirstPropertyValue("url")) || (found && trimUrl(found)) || null;
  const attach = c.getAllProperties("attach").map((p) => str(p.getFirstValue())).find((u) => /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u));
  return {
    title: str(ev.summary) || "Untitled event",
    description: description.slice(0, 4000),
    location: str(ev.location),
    url,
    coverUrl: attach ?? null,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}
