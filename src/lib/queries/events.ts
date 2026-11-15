import "server-only";
import { check, read } from "@/lib/server/action";
import type { EventProof, EventRec, EventRow, GroupRow, UpcomingEvent } from "@/lib/models";
import type { ProfileKind } from "@/lib/vocab";

export type UpcomingFilters = {
  near?: { lat: number; lng: number }; // defaults to your city
  radiusKm?: number;
  city?: string;
  from?: string;
  to?: string;
  tags?: string[];
  groupId?: string;
  q?: string;
  limit?: number;
  offset?: number;
};

/** Meetups coming up near you, each with "N alumni are going" social proof. */
export function upcomingEvents(f: UpcomingFilters = {}) {
  return read(
    async (sb) =>
      check(
        await sb.rpc("upcoming_events", {
          p_lat: f.near?.lat ?? null, p_lng: f.near?.lng ?? null, p_radius_km: f.radiusKm ?? 80, p_city: f.city ?? null,
          ...(f.from && { p_from: f.from }), ...(f.to && { p_to: f.to }), p_tags: f.tags ?? null, p_group: f.groupId ?? null,
          p_q: f.q ?? null, p_lim: f.limit ?? 30, p_off: f.offset ?? 0,
        }),
      ) as UpcomingEvent[],
    [] as UpcomingEvent[],
  );
}

export function recommendEvents(limit = 10) {
  return read(async (sb) => check(await sb.rpc("recommend_events", { p_lim: limit })) as EventRec[], [] as EventRec[]);
}

export function eventProof(eventId: string) {
  return read(async (sb) => check(await sb.rpc("event_proof", { p_event: eventId })) as EventProof | null, null as EventProof | null);
}

export type Face = { id: string; name: string; avatar_url: string | null; kind: ProfileKind };

/** A few attendee faces per event (viewer excluded), for lists that don't carry proof. */
export function eventFaces(ids: string[], preview = 5) {
  return read(async (sb) => {
    if (!ids.length) return {};
    return (check(await sb.rpc("event_faces", { p_events: ids, p_preview: preview })) as Record<string, Face[]> | null) ?? {};
  }, {} as Record<string, Face[]>);
}

export type Attendance = { going: number; alumni: number; students: number; me: boolean; preview: Face[] };

/** Everyone going to any of these events, counted once, with the alumni/student split and faces from the same rows. */
export function eventsAttendance(ids: string[], preview = 7) {
  const none: Attendance = { going: 0, alumni: 0, students: 0, me: false, preview: [] };
  return read(async (sb) => {
    if (!ids.length) return none;
    return (check(await sb.rpc("events_attendance", { p_events: ids, p_preview: preview })) as Attendance | null) ?? none;
  }, none);
}

export type EventDetail = {
  event: EventRow;
  group: Pick<GroupRow, "id" | "name" | "member_count"> | null;
  proof: EventProof | null;
  threadId: string | null;
};

export function getEvent(id: string) {
  return read(async (sb) => {
    const [e, proof, thread] = await Promise.all([
      sb.from("events").select("*, group:groups(id,name,member_count)").eq("id", id).maybeSingle(),
      sb.rpc("event_proof", { p_event: id }),
      sb.from("threads").select("id").eq("event_id", id).maybeSingle(),
    ]);
    const row = check(e) as (EventRow & { group: EventDetail["group"] }) | null;
    if (!row) return null;
    const { group, ...event } = row;
    return { event, group, proof: check(proof) as EventProof | null, threadId: (thread.data as { id: string } | null)?.id ?? null };
  }, null as EventDetail | null);
}

/** Upcoming events someone is going to that you can see, soonest first. */
export function eventsAttending(profileId: string, limit = 12) {
  return read(async (sb) => {
    const rows = check(
      await sb.from("event_attendees").select("status, event:events!inner(*)").eq("profile_id", profileId).eq("status", "going")
        .gte("event.starts_at", new Date(Date.now() - 3 * 3600e3).toISOString()).limit(limit),
    ) as unknown as { status: "going"; event: EventRow }[];
    return rows.map((r) => r.event).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }, [] as EventRow[]);
}

/** Group names by id, for "hosted by" lines. */
export function groupNames(ids: (string | null)[]) {
  return read(async (sb) => {
    const uniq = [...new Set(ids.filter(Boolean))] as string[];
    if (!uniq.length) return {} as Record<string, string>;
    const rows = check(await sb.from("groups").select("id,name").in("id", uniq)) as { id: string; name: string }[];
    return Object.fromEntries(rows.map((g) => [g.id, g.name]));
  }, {} as Record<string, string>);
}

/** Events you're going to / maybe going to, soonest first. */
export function myEvents() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return [];
    const rows = check(
      await sb.from("event_attendees").select("status, event:events!inner(*)").eq("profile_id", me)
        .gte("event.starts_at", new Date(Date.now() - 3 * 3600e3).toISOString()),
    ) as unknown as { status: "going" | "maybe"; event: EventRow }[];
    return rows.sort((a, b) => a.event.starts_at.localeCompare(b.event.starts_at));
  }, [] as { status: "going" | "maybe"; event: EventRow }[]);
}
