"use server";

import { fetchEventLink } from "@/lib/import/event-link";
import { calendarSource, syncCalendar, upsertLinkEvent } from "@/lib/import/sync";
import { check, run } from "@/lib/server/action";
import { createAdminClient } from "@/lib/server/admin";
import { isHttps } from "@/lib/url";

/**
 * Subscribes to an external calendar feed (a Luma calendar's iCal link, Google Calendar's public .ics, ...)
 * and imports its upcoming events right away. The hourly/daily cron keeps it in sync after that.
 */
export async function addCalendar(url: string, opts: { name?: string; city?: string; groupId?: string } = {}) {
  return run(async (sb, me) => {
    const clean = url.trim().replace(/^webcal:/i, "https:");
    const admin = createAdminClient();
    // URLs are unique across everyone, and RLS hides other people's calendars, so look the URL up as admin.
    const { data: existing } = await admin.from("external_calendars").select("id,url,city,group_id,added_by").eq("url", clean).maybeSingle();
    if (existing) {
      if (existing.added_by !== me) throw new Error("That calendar is already synced on AlumWorks, so its events are already here.");
      const res = await syncCalendar(admin, existing);
      if (res.error) throw new Error(`The sync failed: ${res.error}`);
      return res;
    }
    const cal = check(
      await sb
        .from("external_calendars")
        .insert({ url: clean, name: opts.name ?? "", source: calendarSource(clean), city: opts.city ?? null, group_id: opts.groupId ?? null, added_by: me })
        .select("id,url,city,group_id")
        .single(),
    ) as { id: string; url: string; city: string | null; group_id: string | null };
    const res = await syncCalendar(admin, cal);
    if (res.error) throw new Error(`Saved, but the first sync failed: ${res.error}`);
    return res;
  });
}

/**
 * Imports one public event page (Luma, Eventbrite, Partiful, ...) and marks you going, so other
 * Yellow Jackets see who's headed there. Pass startsAt/title when the page doesn't expose them; they only
 * apply when this link hasn't been imported yet.
 */
export async function importEventLink(url: string, overrides: { startsAt?: string; title?: string; city?: string } = {}) {
  return run(async (sb, me) => {
    if (!isHttps(url.trim())) throw new Error("Use an https:// link.");
    const page = await fetchEventLink(url);
    if (!isHttps(page.url)) throw new Error("Use an https:// link.");
    const startsAt = overrides.startsAt ?? page.startsAt;
    const title = overrides.title ?? page.title;
    if (!startsAt) throw new Error("That page doesn't say when the event starts. Add a start time.");
    if (!title) throw new Error("That page doesn't have a title. Add one.");
    const myCity = (check(await sb.from("profiles").select("city").eq("id", me).single()) as { city: string | null }).city;
    const id = await upsertLinkEvent(
      createAdminClient(),
      {
        uid: page.url, title, startsAt, endsAt: page.endsAt ?? null, description: page.description ?? "", location: page.location ?? "",
        url: page.url, coverUrl: page.coverUrl ?? null, lat: page.lat ?? null, lng: page.lng ?? null,
      },
      overrides.city ?? myCity,
      page,
    );
    check(await sb.rpc("rsvp", { p_event: id, p_status: "going" }));
    return id;
  });
}
