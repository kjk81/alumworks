// Minimal iCalendar builder for import tests.

export type VEvent = {
  uid: string;
  start: Date | string; // Date -> UTC; string is used verbatim (e.g. "20261120T183000" with tzid)
  end?: Date | string;
  tzid?: string;
  summary?: string;
  description?: string;
  location?: string;
  url?: string;
  status?: string;
  geo?: [number, number];
  attach?: string[];
  rrule?: string;
  exdate?: (Date | string)[];
  recurrenceId?: Date | string;
};

export const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

function dt(name: string, v: Date | string, tzid?: string) {
  if (v instanceof Date) return `${name}:${icsDate(v)}`;
  return tzid ? `${name};TZID=${tzid}:${v}` : `${name}:${v}`;
}

export const NEW_YORK_TZ = [
  "BEGIN:VTIMEZONE",
  "TZID:America/New_York",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "TZNAME:EDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "TZNAME:EST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
].join("\r\n");

export function vevent(e: VEvent): string {
  const lines = ["BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:20260101T000000Z`, dt("DTSTART", e.start, e.tzid)];
  if (e.end) lines.push(dt("DTEND", e.end, e.tzid));
  if (e.recurrenceId) lines.push(dt("RECURRENCE-ID", e.recurrenceId, e.tzid));
  if (e.summary !== undefined) lines.push(`SUMMARY:${escape(e.summary)}`);
  if (e.description !== undefined) lines.push(`DESCRIPTION:${escape(e.description)}`);
  if (e.location !== undefined) lines.push(`LOCATION:${escape(e.location)}`);
  if (e.url) lines.push(`URL:${e.url}`);
  if (e.status) lines.push(`STATUS:${e.status}`);
  if (e.geo) lines.push(`GEO:${e.geo[0]};${e.geo[1]}`);
  for (const a of e.attach ?? []) lines.push(`ATTACH:${a}`);
  if (e.rrule) lines.push(`RRULE:${e.rrule}`);
  for (const x of e.exdate ?? []) lines.push(dt("EXDATE", x, e.tzid));
  lines.push("END:VEVENT");
  return lines.join("\r\n");
}

export function ics(events: VEvent[], { timezones = [] as string[] } = {}): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//swarm tests//EN", ...timezones, ...events.map(vevent), "END:VCALENDAR"].join("\r\n");
}

/** `n` days from `from`, rounded down to the second (ICS has no milliseconds). */
export const days = (n: number, from = Date.now()) => new Date(Math.floor((from + n * 864e5) / 1000) * 1000);
