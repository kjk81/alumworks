import { describe, expect, it } from "vitest";
import { cityStats, mapPins, searchAll, vocabulary } from "@/lib/queries/discovery";
import { invitePreview, notifications, pendingInvites } from "@/lib/queries/inbox";
import { CITIES, COLLEGES, INTERESTS } from "@/lib/seed";
import { notificationRow } from "../../support/builders";
import { fail, filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("notifications", () => {
  it("returns your notifications newest first, limited", async () => {
    const { sb } = asPersona("student");
    sb.onTable("notifications", ok([notificationRow()]));
    expect(await notifications(5)).toEqual([notificationRow()]);
    expect(sb.queries("notifications")[0].modifiers).toEqual([{ op: "order", args: ["created_at", { ascending: false }] }, { op: "limit", args: [5] }]);
  });
});

describe("pendingInvites", () => {
  it("lists pending invites to you with inviter, event and group", async () => {
    const { sb, me } = asPersona("student");
    sb.onTable("invites", ok([{ id: "inv1" }]));
    expect(await pendingInvites()).toEqual([{ id: "inv1" }]);
    const q = sb.queries("invites")[0];
    expect(q.columns).toContain("inviter:profiles!invites_inviter_id_fkey");
    expect(filterValue(q, "eq", "invitee_id")).toBe(me);
    expect(filterValue(q, "eq", "status")).toBe("pending");
  });

  it("is empty without a profile", async () => {
    asPersona("noProfile");
    expect(await pendingInvites()).toEqual([]);
  });
});

describe("invitePreview", () => {
  it("returns the first row, or null for an unknown token", async () => {
    const { sb } = asPersona("signedOut");
    sb.onRpc("invite_preview", (a) => ok(a?.p_token === "good" ? [{ title: "GT Tennis", expired: false }] : []));
    expect(await invitePreview("good")).toEqual({ title: "GT Tennis", expired: false });
    expect(await invitePreview("bad")).toBeNull();
  });
});

describe("searchAll", () => {
  it("searches every type by default", async () => {
    const { sb } = asPersona("student");
    await searchAll("tennis");
    expect(sb.rpcCalls("search_all")[0].args).toEqual({ p_q: "tennis", p_types: null, p_lim: 20 });
  });

  it("restricts types and limit", async () => {
    const { sb } = asPersona("student");
    await searchAll("tennis", ["group", "event"], 5);
    expect(sb.rpcCalls("search_all")[0].args).toEqual({ p_q: "tennis", p_types: ["group", "event"], p_lim: 5 });
  });
});

describe("mapPins", () => {
  const box = { minLat: 33, minLng: -85, maxLat: 34.5, maxLng: -84 };

  it("defaults to event and group pins and leaves the window to the database", async () => {
    const { sb } = asPersona("student");
    await mapPins(box);
    const args = sb.rpcCalls("map_pins")[0].args!;
    expect(args).toEqual({ p_min_lat: 33, p_min_lng: -85, p_max_lat: 34.5, p_max_lng: -84, p_kinds: ["event", "group"], p_tags: null, p_q: null, p_lim: 500 });
  });

  it("maps kinds, window, tags and text", async () => {
    const { sb } = asPersona("student");
    await mapPins(box, { kinds: ["opportunity"], from: "2026-11-15T00:00:00Z", to: "2026-12-15T00:00:00Z", tags: ["internship"], q: "robotics", limit: 50 });
    expect(sb.rpcCalls("map_pins")[0].args).toMatchObject({
      p_kinds: ["opportunity"], p_from: "2026-11-15T00:00:00Z", p_to: "2026-12-15T00:00:00Z", p_tags: ["internship"], p_q: "robotics", p_lim: 50,
    });
  });
});

describe("cityStats", () => {
  it("reads the city_stats view", async () => {
    const { sb } = asPersona("student");
    sb.onTable("city_stats", ok([{ code: "ATL", alumni: 2 }]));
    expect(await cityStats()).toEqual([{ code: "ATL", alumni: 2 }]);
  });
});

describe("vocabulary", () => {
  it("falls back to the seed vocabulary in demo mode", async () => {
    asPersona("demo");
    const v = await vocabulary();
    expect(v.cities).toHaveLength(CITIES.length);
    expect(v.cities[0]).toEqual({ code: "ATL", name: "Atlanta", lon: -84.39, lat: 33.75, tz: "America/New_York" });
    expect(v.cities[0]).not.toHaveProperty("alumni");
    expect(v.colleges).toBe(COLLEGES);
    expect(v.interests).toBe(INTERESTS);
    expect(v.badges).toEqual([]);
  });

  it("loads all four lookup tables in live mode, sorted", async () => {
    const { sb } = asPersona("student");
    sb.onTable("cities", ok([{ code: "ATL" }])).onTable("badges", ok(null));
    const v = await vocabulary();
    expect(v).toEqual({ cities: [{ code: "ATL" }], colleges: [], interests: [], badges: [] });
    expect(sb.queries("cities")[0].modifiers).toContainEqual({ op: "order", args: ["name"] });
    expect(sb.queries("interests")[0].modifiers).toContainEqual({ op: "order", args: ["label"] });
  });

  it("throws if a lookup table fails", async () => {
    const { sb } = asPersona("student");
    sb.onTable("colleges", fail("relation does not exist"));
    await expect(vocabulary()).rejects.toThrow("relation does not exist");
  });
});
