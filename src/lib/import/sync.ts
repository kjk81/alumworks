import "server-only";
import type { Admin } from "@/lib/server/admin";
import { fetchPublic } from "./fetch";
import { geocode } from "./geocode";
import { parseIcs, type ImportedEvent } from "./ics";

const GEOCODES_PER_SYNC = 10;

export const calendarSource = (url: string): "luma" | "google" | "ics" => {
  const host = new URL(url.replace(/^webcal:/i, "https:")).hostname;
  return /(^|\.)(lu\.ma|luma\.com)$/i.test(host) ? "luma" : /(^|\.)google\.com$/i.test(host) ? "google" : "ics";
};

type Placed = { lat: number | null; lng: number | null; city: string | null };

/** GEO from the source, else a (budgeted) geocode of the location text, else the fallback city's center. */
async function place(admin: Admin, e: Pick<ImportedEvent, "lat" | "lng" | "location">, fallbackCity: string | null, budget: { n: number }): Promise<Placed> {
  if (e.lat != null && e.lng != null) return { lat: e.lat, lng: e.lng, city: null };
  if (e.location) {
    const p = await geocode(admin, e.location, budget);
    if (p) return { ...p, city: null };
  }
  return { lat: null, lng: null, city: fallbackCity }; // fill_location() puts it at the city center
}

/** Columns shared by ICS and link imports. The database fills city from coordinates (or coordinates from city). */
const row = (e: ImportedEvent, p: Placed) => ({
  title: e.title.slice(0, 200),
  description: e.description,
  starts_at: e.startsAt,
  ends_at: e.endsAt && e.endsAt >= e.startsAt ? e.endsAt : null,
  venue_name: e.location.split(",")[0]?.slice(0, 200) ?? "",
  address: e.location,
  lat: p.lat,
  lng: p.lng,
  city: p.city,
  cover_url: e.coverUrl,
  external_url: e.url,
});

type Calendar = { id: string; url: string; city: string | null; group_id: string | null };

/** Pulls one ICS feed: upserts its upcoming events and cancels future ones that disappeared from the feed. */
export async function syncCalendar(admin: Admin, cal: Calendar) {
  try {
    const { text } = await fetchPublic(cal.url, { headers: { accept: "text/calendar, text/plain" } });
    const events = parseIcs(text);
    const budget = { n: GEOCODES_PER_SYNC };
    const rows = [];
    for (const e of events) {
      rows.push({
        ...row(e, await place(admin, e, cal.city, budget)),
        source: "ics",
        external_uid: e.uid,
        calendar_id: cal.id,
        group_id: cal.group_id,
        cancelled_at: null,
      });
    }
    if (rows.length) {
      const { error } = await admin.from("events").upsert(rows, { onConflict: "calendar_id,external_uid" });
      if (error) throw new Error(error.message);
    }
    const seen = new Set(events.map((e) => e.uid));
    const { data: future } = await admin.from("events").select("id,external_uid").eq("calendar_id", cal.id)
      .gt("starts_at", new Date().toISOString()).is("cancelled_at", null);
    const gone = (future ?? []).filter((r) => !seen.has(r.external_uid)).map((r) => r.id);
    if (gone.length) await admin.from("events").update({ cancelled_at: new Date().toISOString() }).in("id", gone);
    await admin.from("external_calendars").update({ last_synced_at: new Date().toISOString(), last_error: null }).eq("id", cal.id);
    return { id: cal.id, imported: rows.length, cancelled: gone.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from("external_calendars").update({ last_error: message.slice(0, 500) }).eq("id", cal.id);
    return { id: cal.id, imported: 0, cancelled: 0, error: message };
  }
}

export async function syncAllCalendars(admin: Admin) {
  const { data } = await admin.from("external_calendars").select("id,url,city,group_id").eq("active", true)
    .order("last_synced_at", { ascending: true, nullsFirst: true }).limit(25);
  const results = [];
  for (const cal of data ?? []) results.push(await syncCalendar(admin, cal));
  return results;
}

/** Upserts a single event imported from a link (by URL). Resolves to the event id. */
export async function upsertLinkEvent(admin: Admin, e: ImportedEvent, fallbackCity: string | null) {
  const p = await place(admin, e, fallbackCity, { n: 1 });
  const fields = { ...row(e, p), source: "link" as const };
  const { data: existing } = await admin.from("events").select("id").eq("external_url", e.url!).is("calendar_id", null).maybeSingle();
  if (existing) {
    const { error } = await admin.from("events").update(fields).eq("id", existing.id);
    if (error) throw new Error(error.message);
    return existing.id as string;
  }
  const { data, error } = await admin.from("events").insert(fields).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
