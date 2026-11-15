"use server";

import { check, run } from "@/lib/server/action";
import { requireHttps } from "@/lib/url";
import type { Audience, EventVisibility, RsvpStatus } from "@/lib/vocab";

type Place = { venueName?: string; address?: string; city?: string | null; lat?: number; lng?: number };
type Common = Place & { title: string; description?: string; groupId?: string; audience?: Audience; tags?: string[] };

const place = (p: Place) => ({
  p_venue_name: p.venueName ?? "", p_address: p.address ?? "", p_city: p.city ?? null, p_lat: p.lat ?? null, p_lng: p.lng ?? null,
});

export type NewEvent = Common & {
  startsAt: string; // ISO timestamp
  endsAt?: string;
  visibility?: EventVisibility;
  capacity?: number;
  coverUrl?: string;
};

/** Creates an event hosted by you (you're marked going). Resolves to the event id. */
export async function createEvent(e: NewEvent) {
  return run(async (sb) =>
    check(
      await sb.rpc("create_event", {
        p_title: e.title, p_starts_at: e.startsAt, p_ends_at: e.endsAt ?? null, p_description: e.description ?? "", ...place(e),
        p_group_id: e.groupId ?? null, p_audience: e.audience ?? "all", p_visibility: e.visibility ?? "public",
        p_capacity: e.capacity ?? null, p_tags: e.tags ?? [], p_cover_url: requireHttps(e.coverUrl, "Cover image"),
      }),
    ) as string,
  );
}

export type NewSeries = Common & {
  weekday: number; // 0 = Sunday
  startTime: string; // "08:00"
  durationMinutes?: number;
  intervalWeeks?: number;
  startsOn?: string; // YYYY-MM-DD; defaults to today in the series' time zone
  until?: string;
  tz?: string;
  visibility?: "public" | "group";
};

/** Recurring meetup ("run club, Saturdays 8 AM"). Occurrences are created 8 weeks ahead. Resolves to the series id. */
export async function createEventSeries(s: NewSeries) {
  return run(async (sb) =>
    check(
      await sb.rpc("create_event_series", {
        p_title: s.title, p_weekday: s.weekday, p_start_time: s.startTime, p_duration: `${s.durationMinutes ?? 120} minutes`,
        p_interval_weeks: s.intervalWeeks ?? 1, p_starts_on: s.startsOn ?? null,
        p_until: s.until ?? null, p_tz: s.tz ?? null, p_description: s.description ?? "", ...place(s), p_group_id: s.groupId ?? null,
        p_audience: s.audience ?? "all", p_visibility: s.visibility ?? "public", p_tags: s.tags ?? [],
      }),
    ) as string,
  );
}

export async function rsvp(eventId: string, status: RsvpStatus) {
  return run(async (sb) => check(await sb.rpc("rsvp", { p_event: eventId, p_status: status })) as RsvpStatus);
}

/** Host or group owner/admin only. RLS hides other events, so "not found" and "not allowed" look the same. */
export async function cancelEvent(eventId: string) {
  return run(async (sb) => {
    const rows = check(await sb.from("events").update({ cancelled_at: new Date().toISOString() }).eq("id", eventId).select("id")) as unknown[] | null;
    if (!rows?.length) throw new Error("Event not found, or you can't cancel it");
  });
}
