import "server-only";
import type { Admin } from "@/lib/server/admin";
import { httpsOrNull } from "@/lib/url";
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
  cover_url: httpsOrNull(e.coverUrl),
  external_url: httpsOrNull(e.url),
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
      });
    }
    const seen = new Set(events.map((e) => e.uid));
    if (rows.length) {
      const { error } = await admin.from("events").upsert(rows, { onConflict: "calendar_id,external_uid" });
      if (error) throw new Error(error.message);
      await admin.from("events").update({ cancelled_at: null, sync_cancelled: false })
        .eq("calendar_id", cal.id).eq("sync_cancelled", true).in("external_uid", [...seen]);
    }
    const { data: future } = await admin.from("events").select("id,external_uid").eq("calendar_id", cal.id)
      .gt("starts_at", new Date().toISOString()).is("cancelled_at", null);
    const gone = (future ?? []).filter((r) => !seen.has(r.external_uid)).map((r) => r.id);
    if (gone.length) await admin.from("events").update({ cancelled_at: new Date().toISOString(), sync_cancelled: true }).in("id", gone);
    const now = new Date().toISOString();
    await admin.from("external_calendars").update({ last_synced_at: now, last_attempt_at: now, last_error: null }).eq("id", cal.id);
    return { id: cal.id, imported: rows.length, cancelled: gone.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from("external_calendars").update({ last_attempt_at: new Date().toISOString(), last_error: message.slice(0, 500) }).eq("id", cal.id);
    return { id: cal.id, imported: 0, cancelled: 0, error: message };
  }
}

/**
 * Syncs up to 25 active calendars, least recently attempted first, one at a time. Stops starting new ones once
 * `deadline` (epoch ms) passes; the rest go first next run.
 */
export async function syncAllCalendars(admin: Admin, { deadline = Infinity }: { deadline?: number } = {}) {
  const { data, error } = await admin.from("external_calendars").select("id,url,city,group_id").eq("active", true)
    .order("last_attempt_at", { ascending: true, nullsFirst: true }).limit(25);
  const results = [];
  for (const cal of data ?? []) {
    if (Date.now() >= deadline) break;
    results.push(await syncCalendar(admin, cal));
  }
  return { results, error: error?.message ?? null };
}

/** What the page itself supplied, for refreshing a link event that someone else may have imported first. */
function pageFields(page: Partial<ImportedEvent>) {
  const f: Record<string, unknown> = {};
  if (page.title) f.title = page.title.slice(0, 200);
  if (page.description) f.description = page.description;
  if (page.startsAt) {
    f.starts_at = page.startsAt;
    if (page.endsAt && page.endsAt >= page.startsAt) f.ends_at = page.endsAt;
  }
  const cover = httpsOrNull(page.coverUrl);
  if (cover) f.cover_url = cover;
  return f;
}

/**
 * Upserts a single event imported from a link (by URL). Resolves to the event id.
 * `e` (page data plus the importer's overrides) only creates a new row. An existing row is shared by everyone who
 * imported that link, so it is refreshed from `page` alone and one importer can't rename or reschedule it.
 */
export async function upsertLinkEvent(admin: Admin, e: ImportedEvent, fallbackCity: string | null, page: Partial<ImportedEvent> = e) {
  const url = httpsOrNull(e.url);
  if (!url) throw new Error("Use an https:// link.");
  const { data: existing } = await admin.from("events").select("id").eq("external_url", url).is("calendar_id", null).maybeSingle();
  if (existing) {
    const fresh = pageFields(page);
    if (Object.keys(fresh).length) {
      const { error } = await admin.from("events").update(fresh).eq("id", existing.id);
      if (error) throw new Error(error.message);
    }
    return existing.id as string;
  }
  const fields = { ...row(e, await place(admin, e, fallbackCity, { n: 1 })), source: "link" as const };
  const { data, error } = await admin.from("events").insert(fields).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
