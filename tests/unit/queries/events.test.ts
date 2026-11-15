import { describe, expect, it, vi } from "vitest";
import { eventProof, getEvent, myEvents, recommendEvents, upcomingEvents } from "@/lib/queries/events";
import { eventRow } from "../../support/builders";
import { filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("upcomingEvents", () => {
  it("defaults to your city (no point), 80 km, and lets the database pick the time window", async () => {
    const { sb } = asPersona("student");
    await upcomingEvents();
    const args = sb.rpcCalls("upcoming_events")[0].args!;
    expect(args).toEqual({ p_lat: null, p_lng: null, p_radius_km: 80, p_city: null, p_tags: null, p_group: null, p_q: null, p_lim: 30, p_off: 0 });
    expect(args).not.toHaveProperty("p_from");
    expect(args).not.toHaveProperty("p_to");
  });

  it("maps a point, window, tags, group and text", async () => {
    const { sb } = asPersona("student");
    await upcomingEvents({
      near: { lat: 37.7, lng: -122.3 }, radiusKm: 10, city: "SFO", from: "2026-11-15T00:00:00Z", to: "2026-11-22T00:00:00Z", tags: ["running"],
      groupId: "i10", q: "brunch", limit: 5, offset: 5,
    });
    expect(sb.rpcCalls("upcoming_events")[0].args).toEqual({
      p_lat: 37.7, p_lng: -122.3, p_radius_km: 10, p_city: "SFO", p_from: "2026-11-15T00:00:00Z", p_to: "2026-11-22T00:00:00Z",
      p_tags: ["running"], p_group: "i10", p_q: "brunch", p_lim: 5, p_off: 5,
    });
  });
});

describe("recommendEvents / eventProof", () => {
  it("passes the limit and returns rows", async () => {
    const { sb } = asPersona("student");
    sb.onRpc("recommend_events", ok([{ id: "i0" }]));
    expect(await recommendEvents(3)).toEqual([{ id: "i0" }]);
    expect(sb.rpcCalls("recommend_events")[0].args).toEqual({ p_lim: 3 });
  });

  it("returns the proof, or null when the event is hidden", async () => {
    const { sb } = asPersona("student");
    sb.onRpc("event_proof", (a) => ok(a?.p_event === "i0" ? { going: 10 } : null));
    expect(await eventProof("i0")).toEqual({ going: 10 });
    expect(await eventProof("hidden")).toBeNull();
  });

  it("falls back in demo mode", async () => {
    asPersona("demo");
    expect(await recommendEvents()).toEqual([]);
    expect(await eventProof("i0")).toBeNull();
  });
});

describe("getEvent", () => {
  it("splits the joined group off the event and attaches proof and chat", async () => {
    const { sb } = asPersona("student");
    const group = { id: "i3", name: "GT Tennis", member_count: 14 };
    sb.onTable("events", ok({ ...eventRow({ id: "i0", group_id: "i3" }), group }))
      .onRpc("event_proof", ok({ going: 3 }))
      .onTable("threads", ok({ id: "te-i0" }));
    const res = await getEvent("i0");
    expect(res).toEqual({ event: eventRow({ id: "i0", group_id: "i3" }), group, proof: { going: 3 }, threadId: "te-i0" });
    expect(res?.event).not.toHaveProperty("group");
  });

  it("returns null for an event you can't see", async () => {
    const { sb } = asPersona("student");
    sb.onTable("events", ok(null));
    expect(await getEvent("private")).toBeNull();
  });

  it("returns a null chat when you're not in it (RLS hides the thread)", async () => {
    const { sb } = asPersona("student");
    sb.onTable("events", ok({ ...eventRow(), group: null }));
    expect(await getEvent("e1")).toMatchObject({ group: null, threadId: null, proof: null });
  });
});

describe("myEvents", () => {
  it("lists your RSVPs from 3 hours ago onward, soonest first", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
    const { sb, me } = asPersona("student");
    sb.onTable("event_attendees", ok([
      { status: "maybe", event: eventRow({ id: "b", starts_at: "2026-11-20T00:00:00Z" }) },
      { status: "going", event: eventRow({ id: "a", starts_at: "2026-11-16T00:00:00Z" }) },
    ]));
    expect((await myEvents()).map((r) => [r.status, r.event.id])).toEqual([["going", "a"], ["maybe", "b"]]);
    const q = sb.queries("event_attendees")[0];
    expect(filterValue(q, "eq", "profile_id")).toBe(me);
    expect(filterValue(q, "gte", "event.starts_at")).toBe("2026-11-15T09:00:00.000Z");
  });

  it("is empty without a profile", async () => {
    const { sb } = asPersona("noProfile");
    expect(await myEvents()).toEqual([]);
    expect(sb.queries()).toHaveLength(0);
  });
});
