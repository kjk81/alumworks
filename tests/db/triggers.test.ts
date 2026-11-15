import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/vocab";
import { type Row, world } from "./support/actors";
import { setupDb } from "./support/db";
import { E, G, inDays, makeEvent, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const counts = async (table: string, id: string, cols: string[]) => {
  const row = await w.admin.one(table, { id });
  return Object.fromEntries(cols.map((c) => [c, row?.[c]]));
};

describe("maintain_count", () => {
  it("groups.member_count follows joins, leaves and removals, not role changes", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [a, b] = [await w.alumni(), await w.student()];
    const n = async () => (await counts("groups", g, ["member_count"])).member_count;
    expect(await n()).toBe(1);
    await a.rpc("join_group", { p_group: g });
    await b.rpc("join_group", { p_group: g });
    expect(await n()).toBe(3);
    await owner.rpc("set_member_role", { p_group: g, p_profile: a.id, p_role: "admin" });
    expect(await n()).toBe(3);
    await b.rpc("leave_group", { p_group: g });
    expect(await n()).toBe(2);
    await owner.rpc("remove_group_member", { p_group: g, p_profile: a.id });
    expect(await n()).toBe(1);
  });

  it("events.going_count / maybe_count move between statuses", async () => {
    const ev = await makeEvent(await w.alumni());
    const a = await w.alumni();
    const c = () => counts("events", ev, ["going_count", "maybe_count"]);
    expect(await c()).toEqual({ going_count: 1, maybe_count: 0 });
    const steps: [string, Row][] = [
      ["going", { going_count: 2, maybe_count: 0 }],
      ["maybe", { going_count: 1, maybe_count: 1 }],
      ["maybe", { going_count: 1, maybe_count: 1 }],
      ["going", { going_count: 2, maybe_count: 0 }],
      ["none", { going_count: 1, maybe_count: 0 }],
      ["maybe", { going_count: 1, maybe_count: 1 }],
      ["none", { going_count: 1, maybe_count: 0 }],
    ];
    for (const [status, want] of steps) {
      await a.rpc("rsvp", { p_event: ev, p_status: status });
      expect(await c(), status).toEqual(want);
    }
  });

  it("deleting an attendee row decrements going_count", async () => {
    const ev = await makeEvent(await w.alumni());
    const a = await w.alumni();
    await a.rpc("rsvp", { p_event: ev, p_status: "going" });
    await w.admin.delete("event_attendees", { event_id: ev, profile_id: a.id });
    expect(await counts("events", ev, ["going_count"])).toEqual({ going_count: 1 });
  });

  it.each([
    ["events", "going_count"],
    ["events", "maybe_count"],
    ["groups", "member_count"],
  ])("%s.%s never goes below 0", async (table, col) => {
    const owner = await w.alumni();
    const a = await w.alumni();
    if (table === "groups") {
      const g = await makeGroup(owner);
      await a.rpc("join_group", { p_group: g });
      await w.admin.update("groups", { member_count: 0 }, { id: g });
      await a.rpc("leave_group", { p_group: g });
      expect(await counts("groups", g, [col])).toEqual({ [col]: 0 });
    } else {
      const ev = await makeEvent(owner);
      await a.rpc("rsvp", { p_event: ev, p_status: col === "going_count" ? "going" : "maybe" });
      await w.admin.update("events", { [col]: 0 }, { id: ev });
      await a.rpc("rsvp", { p_event: ev, p_status: "none" });
      expect(await counts("events", ev, [col])).toEqual({ [col]: 0 });
    }
  });

  it("posts.comment_count counts comments and replies; deleting a parent drops its replies too", async () => {
    const author = await w.alumni();
    const [p] = await author.insert("posts", { author_id: author.id, kind: "discussion", title: "Count me" });
    const b = await w.alumni();
    const add = async (parent: string | null = null) =>
      (await b.insert("post_comments", { post_id: p.id, author_id: b.id, body: "c", parent_id: parent }))[0].id as string;
    const n = async () => (await counts("posts", p.id, ["comment_count"])).comment_count;
    const top = await add();
    const reply = await add(top);
    await add(top);
    const other = await add();
    expect(await n()).toBe(4);
    await b.delete("post_comments", { id: reply });
    expect(await n()).toBe(3);
    await b.delete("post_comments", { id: top });
    expect(await n()).toBe(1);
    await b.delete("post_comments", { id: other });
    expect(await n()).toBe(0);
  });

  it("posts.comment_count never goes below 0", async () => {
    const author = await w.alumni();
    const [p] = await author.insert("posts", { author_id: author.id, kind: "discussion", title: "Floor" });
    const [c] = await author.insert("post_comments", { post_id: p.id, author_id: author.id, body: "c" });
    await w.admin.update("posts", { comment_count: 0 }, { id: p.id });
    await author.delete("post_comments", { id: c.id });
    expect(await counts("posts", p.id, ["comment_count"])).toEqual({ comment_count: 0 });
  });

  it("post reactions keep like/in/interested counts separately", async () => {
    const author = await w.alumni();
    const [p] = await author.insert("posts", { author_id: author.id, kind: "lfg", title: "Who's in", activity: "running" });
    const cols = ["like_count", "in_count", "interested_count"];
    const [a, b] = [await w.alumni(), await w.student()];
    await a.insert("post_reactions", [{ post_id: p.id, profile_id: a.id, kind: "like" }, { post_id: p.id, profile_id: a.id, kind: "in" }]);
    await b.insert("post_reactions", [{ post_id: p.id, profile_id: b.id, kind: "like" }, { post_id: p.id, profile_id: b.id, kind: "interested" }]);
    expect(await counts("posts", p.id, cols)).toEqual({ like_count: 2, in_count: 1, interested_count: 1 });
    await a.delete("post_reactions", { post_id: p.id, profile_id: a.id, kind: "like" });
    await b.delete("post_reactions", { post_id: p.id, profile_id: b.id, kind: "interested" });
    expect(await counts("posts", p.id, cols)).toEqual({ like_count: 1, in_count: 1, interested_count: 0 });
    await w.admin.update("posts", { in_count: 0 }, { id: p.id });
    await a.delete("post_reactions", { post_id: p.id, profile_id: a.id, kind: "in" });
    expect(await counts("posts", p.id, cols)).toEqual({ like_count: 1, in_count: 0, interested_count: 0 });
  });
});

describe("fill_location", () => {
  const DEN = { lat: 39.74, lng: -104.99 };
  const BOS = { lat: 42.36, lng: -71.06 };
  const base: Record<string, Row> = {
    groups: { name: "Loc" },
    events: { title: "Loc", starts_at: inDays(3) },
    event_series: { title: "Loc", weekday: 1, start_time: "10:00" },
  };
  const tables = Object.keys(base);
  const insert = async (table: string, loc: Row) => (await w.admin.insert(table, { ...base[table], ...loc }))[0];
  const update = async (table: string, id: string, patch: Row) => (await w.admin.update(table, patch, { id }))[0];
  const place = (r: Row) => ({ city: r.city, lat: r.lat, lng: r.lng });

  it.each(tables)("%s: a city without coordinates gets the city center", async (t) => {
    expect(place(await insert(t, { city: "DEN" }))).toEqual({ city: "DEN", ...DEN });
  });

  it.each(tables)("%s: coordinates without a city get the nearest city within 150 km", async (t) => {
    expect(place(await insert(t, { lat: 39.9, lng: -105.3 }))).toEqual({ city: "DEN", lat: 39.9, lng: -105.3 });
  });

  it.each(tables)("%s: coordinates more than 150 km from any city leave the city null", async (t) => {
    expect(place(await insert(t, { lat: 41.2, lng: -102.5 }))).toEqual({ city: null, lat: 41.2, lng: -102.5 });
  });

  it.each(tables)("%s: explicit city and coordinates are kept", async (t) => {
    expect(place(await insert(t, { city: "DEN", lat: 39.5, lng: -105.5 }))).toEqual({ city: "DEN", lat: 39.5, lng: -105.5 });
  });

  it.each(tables)("%s: changing only the city resets coordinates to the new city's center", async (t) => {
    const row = await insert(t, { city: "DEN", lat: 39.9, lng: -105.3 });
    expect(place(await update(t, row.id, { city: "BOS" }))).toEqual({ city: "BOS", ...BOS });
  });

  it.each(tables)("%s: changing the coordinates keeps them (and the city)", async (t) => {
    const row = await insert(t, { city: "DEN" });
    expect(place(await update(t, row.id, { lat: 39.6, lng: -105.1 }))).toEqual({ city: "DEN", lat: 39.6, lng: -105.1 });
  });

  it.each(tables)("%s: changing city and coordinates together keeps both", async (t) => {
    const row = await insert(t, { city: "DEN" });
    expect(place(await update(t, row.id, { city: "BOS", lat: 42.4, lng: -71.1 }))).toEqual({ city: "BOS", lat: 42.4, lng: -71.1 });
  });

  it("applies through the RPCs and user updates too", async () => {
    const a = await w.alumni();
    const g = await makeGroup(a, { p_city: "DEN" });
    expect(place((await w.admin.one("groups", { id: g }))!)).toEqual({ city: "DEN", ...DEN });
    await a.update("groups", { city: "BOS" }, { id: g });
    expect(place((await w.admin.one("groups", { id: g }))!)).toEqual({ city: "BOS", ...BOS });
    const ev = await makeEvent(a, { p_city: null, p_lat: 39.9, p_lng: -105.3 });
    expect(place((await w.admin.one("events", { id: ev }))!)).toEqual({ city: "DEN", lat: 39.9, lng: -105.3 });
  });

  it("profiles store only a city (no coordinates to fill)", async () => {
    const a = await w.alumni({ city: "DEN" });
    const p = await w.admin.one("profiles", { id: a.id });
    expect(p).toMatchObject({ city: "DEN" });
    expect(p).not.toHaveProperty("lat");
  });
});

describe("set_updated_at", () => {
  it.each([
    ["profiles", "priya", { headline: "Updated" }],
    ["groups", G.tennis, { description: "Updated" }],
    ["events", E.beltline, { description: "Updated" }],
    ["posts", "p4", { body: "Updated" }],
  ])("%s.updated_at is bumped to now() on update", async (table, id, patch) => {
    const [{ now }] = await w.admin.sql<{ now: Date }>("select now()");
    const before = await w.admin.one(table, { id });
    expect(before!.updated_at.getTime()).toBeLessThan(now.getTime());
    const [after] = await w.admin.update(table, patch, { id });
    expect(after.updated_at.getTime()).toBe(now.getTime());
    expect(after.created_at.getTime()).toBe(before!.created_at.getTime());
  });
});

describe("check_comment_parent", () => {
  async function scene() {
    const a = await w.alumni();
    const [p1] = await a.insert("posts", { author_id: a.id, kind: "discussion", title: "One" });
    const [p2] = await a.insert("posts", { author_id: a.id, kind: "discussion", title: "Two" });
    const add = async (post: string, parent: string | null = null) =>
      (await a.insert("post_comments", { post_id: post, author_id: a.id, body: "c", parent_id: parent }))[0];
    return { p1: p1.id as string, p2: p2.id as string, add };
  }

  it("rejects a reply whose parent is on another post", async () => {
    const { p1, p2, add } = await scene();
    const c = await add(p1);
    await expect(add(p2, c.id)).rejects.toThrow("Reply must be on the same post");
  });

  it("flattens a reply to a reply onto the top-level comment", async () => {
    const { p1, add } = await scene();
    const top = await add(p1);
    const reply = await add(p1, top.id);
    const nested = await add(p1, reply.id);
    expect(reply.parent_id).toBe(top.id);
    expect(nested.parent_id).toBe(top.id);
  });
});

describe("slugify", () => {
  it.each([
    ["Board games", "board-games"],
    ["  C++ & Rust! ", "c-rust"],
    ["Game Day", "game-day"],
    ["AI/ML -- 2026", "ai-ml-2026"],
    ["---", ""],
    ["", ""],
  ])("slugify(%j) = %j in SQL and TS", async (input, want) => {
    expect(await w.admin.rpc("slugify", { s: input })).toBe(want);
    expect(slugify(input)).toBe(want);
  });

  it("maps null to an empty string", async () => {
    expect(await w.admin.rpc("slugify", { s: null })).toBe("");
  });
});

describe("fmt_local", () => {
  it.each([
    ["2026-11-20T23:30:00Z", "America/New_York", "Fri 6:30 PM"],
    ["2026-11-21T02:30:00Z", "America/Los_Angeles", "Fri 6:30 PM"],
    ["2026-07-01T16:00:00Z", "America/Los_Angeles", "Wed 9:00 AM"],
    ["2026-11-21T05:00:00Z", "America/New_York", "Sat 12:00 AM"],
    ["2026-11-21T17:05:00Z", "America/Chicago", "Sat 11:05 AM"],
    ["2026-11-20T23:30:00Z", null, "Fri 6:30 PM"],
  ])("fmt_local(%s, %s) = %j", async (ts, tz, want) => {
    expect(await w.admin.rpc("fmt_local", { ts, tz })).toBe(want);
  });
});
