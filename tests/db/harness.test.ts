import { describe, expect, it } from "vitest";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { E, G, SEED } from "./support/fixtures";

const h = setupDb();
const w = world(h);

describe("db harness", () => {
  it("loads the seed", async () => {
    expect(await w.admin.count("profiles")).toBe(SEED.people.length);
    expect(await w.admin.count("profiles", { user_id: null })).toBe(SEED.people.length);
    expect((await w.admin.one("groups", { id: G.tennis }))?.member_count).toBe(14);
    expect(await w.admin.count("event_attendees", { event_id: E.beltline })).toBe(5);
  });

  it("actors get their own auth.uid() and profile", async () => {
    const s = await w.student({ first_name: "Harness" });
    expect(await s.rpc("my_profile_id")).toBe(s.id);
    expect(await s.rpc("my_kind")).toBe("student");
    const a = await w.alumni();
    expect(await a.rpc("my_profile_id")).toBe(a.id);
    expect(await s.rpc("my_profile_id")).toBe(s.id);
    expect(await w.anon.rpc("my_profile_id")).toBeNull();
    expect(await (await w.user()).rpc("my_profile_id")).toBeNull();
  });

  it("a failed statement doesn't abort the test transaction", async () => {
    const s = await w.student();
    await expect(s.rpc("rsvp", { p_event: "nope", p_status: "going" })).rejects.toThrow("Event not found");
    expect(await s.rpc("rsvp", { p_event: E.beltline, p_status: "going" })).toBe("going");
  });

  it("runs as authenticated (RLS and grants apply) and admin bypasses them", async () => {
    const s = await w.student();
    await expect(s.update("profiles", { kind: "alumni" }, { id: s.id })).rejects.toThrow("permission denied");
    expect(await s.update("profiles", { headline: "x" }, { id: "priya" })).toEqual([]);
    expect(await w.admin.update("profiles", { headline: "x" }, { id: "priya" })).toHaveLength(1);
  });

  it("rolls back between tests", async () => {
    expect(await w.admin.count("profiles", { headline: "x" })).toBe(0);
    expect(await w.admin.count("profiles")).toBe(SEED.people.length);
  });

  it("claims seed profiles", async () => {
    const aisha = await w.claim("aisha");
    expect(await aisha.rpc("my_profile_id")).toBe("aisha");
    expect(await aisha.rpc("my_group_role", { p_group: G.tennis })).toBe("owner");
  });

  it("rows() returns set-returning RPC output", async () => {
    const s = await w.student();
    const pins = await s.rows("map_pins", { p_min_lat: 33, p_min_lng: -85, p_max_lat: 34.5, p_max_lng: -83.5 });
    expect(pins.length).toBeGreaterThan(0);
  });
});
