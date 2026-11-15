// Time-zone helpers built on Intl (no dependencies). Used by the seed and the UI adapter.

const fmtCache = new Map<string, Intl.DateTimeFormat>();
const fmt = (tz: string, opts: Intl.DateTimeFormatOptions) => {
  const k = tz + JSON.stringify(opts);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts }));
  return fmtCache.get(k)!;
};

const partsOf = (d: Date, tz: string) => {
  const o: Record<string, string> = {};
  for (const p of fmt(tz, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d)) {
    o[p.type] = p.value;
  }
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, s: +o.second };
};

/** Minutes the zone is ahead of UTC at `d`. */
const offsetMin = (d: Date, tz: string) => {
  const p = partsOf(d, tz);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - d.getTime()) / 60000);
};

/** Wall-clock date + time in a zone -> instant. atLocal("2026-11-20", "18:30", "America/New_York"). */
export function atLocal(ymd: string, hm: string, tz: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - offsetMin(new Date(guess), tz) * 60000;
  t = guess - offsetMin(new Date(t), tz) * 60000;
  return new Date(t);
}

/** YYYY-MM-DD of `d` in a zone. */
export function localYmd(d: Date, tz: string): string {
  const p = partsOf(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Sunday, for a YYYY-MM-DD. */
export const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();

/** "Fri Nov 20 · 6:30 PM" in the event's zone. */
export function formatWhen(iso: string, tz = "America/New_York"): string {
  const d = new Date(iso);
  const day = fmt(tz, { weekday: "short", month: "short", day: "numeric" }).format(d).replace(",", "");
  return `${day} · ${formatClock(d, tz)}`;
}

/** "6:30 PM" / "8 AM". */
export function formatClock(d: Date, tz = "America/New_York"): string {
  return fmt(tz, { hour: "numeric", minute: "2-digit" }).format(d).replace(":00", "");
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sat 8 AM" for a weekday + "HH:MM". */
export function formatCadence(weekday: number, hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  const hr = h % 12 || 12;
  return `${WEEKDAYS[weekday]} ${hr}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

export function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}
