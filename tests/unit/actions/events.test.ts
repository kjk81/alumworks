import { describe, expect, it, vi } from "vitest";
import { cancelEvent, createEvent, createEventSeries } from "@/app/actions/events";
import { ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("createEvent", () => {
  it("maps every field, including place and group", async () => {
    const { sb } = asPersona("alumni");
    await createEvent({
      title: "Founders Fireside", startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-01T02:00:00Z", description: "d", venueName: "Tech Square",
      address: "75 5th St", city: "ATL", lat: 33.77, lng: -84.39, groupId: "i3", audience: "alumni", visibility: "group", capacity: 40,
      tags: ["founders"], coverUrl: "https://img",
    });
    expect(sb.rpcCalls("create_event")[0].args).toEqual({
      p_title: "Founders Fireside", p_starts_at: "2026-12-01T00:00:00Z", p_ends_at: "2026-12-01T02:00:00Z", p_description: "d",
      p_venue_name: "Tech Square", p_address: "75 5th St", p_city: "ATL", p_lat: 33.77, p_lng: -84.39, p_group_id: "i3", p_audience: "alumni",
      p_visibility: "group", p_capacity: 40, p_tags: ["founders"], p_cover_url: "https://img",
    });
  });

  it("keeps a capacity of 0 and coordinates of 0 (no falsy coercion)", async () => {
    const { sb } = asPersona("alumni");
    await createEvent({ title: "t", startsAt: "2026-12-01T00:00:00Z", capacity: 0, lat: 0, lng: 0 });
    expect(sb.rpcCalls("create_event")[0].args).toMatchObject({ p_capacity: 0, p_lat: 0, p_lng: 0 });
  });
});

describe("createEventSeries", () => {
  it("turns durationMinutes into an interval and passes the schedule", async () => {
    const { sb } = asPersona("student");
    await createEventSeries({
      title: "Run club", weekday: 6, startTime: "07:30", durationMinutes: 45, intervalWeeks: 2, startsOn: "2026-11-21", until: "2027-03-01",
      tz: "America/New_York", groupId: "i4", visibility: "group", tags: ["running"], city: "ATL",
    });
    expect(sb.rpcCalls("create_event_series")[0].args).toMatchObject({
      p_weekday: 6, p_start_time: "07:30", p_duration: "45 minutes", p_interval_weeks: 2, p_starts_on: "2026-11-21", p_until: "2027-03-01",
      p_tz: "America/New_York", p_group_id: "i4", p_visibility: "group", p_tags: ["running"], p_city: "ATL",
    });
  });

  it("leaves the start date to the database when omitted, so 'today' is today in the series' zone", async () => {
    // 9 PM Saturday in Atlanta is already Sunday in UTC; a UTC default would skip tonight's meetup.
    vi.useFakeTimers({ now: new Date("2026-11-22T02:00:00Z"), toFake: ["Date"] });
    const { sb } = asPersona("student");
    await createEventSeries({ title: "Late run", weekday: 6, startTime: "21:30", city: "ATL" });
    expect(sb.rpcCalls("create_event_series")[0].args?.p_starts_on).toBeNull();
  });
});

describe("cancelEvent", () => {
  it("stamps cancelled_at with the current time", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-15T06:00:00Z"), toFake: ["Date"] });
    const { sb } = asPersona("alumni");
    sb.onTable("events", ok([{ id: "i0" }]));
    expect(await cancelEvent("i0")).toMatchObject({ ok: true });
    expect(sb.queries("events", "update")[0].payload).toEqual({ cancelled_at: "2026-11-15T06:00:00.000Z" });
  });

  it("errors when no row was updated (not the host, or no such event)", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("events", ok([]));
    expect(await cancelEvent("i0")).toEqual({ ok: false, error: "Event not found, or you can't cancel it" });
  });
});

describe("https links", () => {
  it("rejects a non-https cover image before calling the database", async () => {
    const { sb } = asPersona("alumni");
    expect(await createEvent({ title: "t", startsAt: "2026-12-01T00:00:00Z", coverUrl: "http://img" })).toEqual({
      ok: false, error: "Cover image must be an https:// link",
    });
    expect(sb.rpcCalls("create_event")).toHaveLength(0);
  });
});
