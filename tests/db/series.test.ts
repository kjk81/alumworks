import { describe, expect, it } from "vitest";
import type { Actor, Row } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const makeSeries = (host: Actor, o: Row = {}) =>
  host.rpc<string>("create_event_series", { p_title: "Weekly", p_weekday: 2, p_start_time: "18:30", p_city: "ATL", ...o });

/** Occurrences in the series' own time zone, oldest first. */
const occurrences = (sid: string) =>
  w.admin.sql<{ id: string; d: string; t: string; dow: number; future: boolean; within: boolean; title: string; venue_name: string; tags: string[] }>(
    `select e.id, to_char(e.starts_at at time zone s.tz, 'YYYY-MM-DD') d, to_char(e.starts_at at time zone s.tz, 'HH24:MI') t,
            extract(dow from e.starts_at at time zone s.tz)::int dow, e.starts_at > now() future,
            (e.starts_at at time zone s.tz)::date <= ((now() + interval '8 weeks') at time zone s.tz)::date as within,
            e.title, e.venue_name, e.tags
     from events e join event_series s on s.id = e.series_id where e.series_id = $1 order by e.starts_at`,
    [sid],
  );

/** Expected count of weekly slots on a weekday at a local time, from today through min(8 weeks, until). */
const expectedWeekly = async (tz: string, weekday: number, time: string, until: string | null = null) => {
  const [r] = await w.admin.sql<{ n: number }>(
    `select count(*)::int n from generate_series((now() at time zone $1)::date, ((now() + interval '8 weeks') at time zone $1)::date, interval '1 day') g(d)
     where extract(dow from d) = $2 and (d::date + $3::time) at time zone $1 >= now() and ($4::date is null or d::date <= $4::date)`,
    [tz, weekday, time, until],
  );
  return r.n;
};

const localDate = async (tz: string, plusDays = 0) =>
  (await w.admin.sql<{ d: string }>("select to_char((now() at time zone $1)::date + $2::int, 'YYYY-MM-DD') d", [tz, plusDays]))[0].d;

const dayGaps = (ds: string[]) => ds.slice(1).map((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 864e5);

describe("create_event_series", () => {
  it("materializes weekly occurrences on the weekday at local time for 8 weeks", async () => {
    const sid = await makeSeries(await w.alumni());
    const occ = await occurrences(sid);
    expect(occ).toHaveLength(await expectedWeekly("America/New_York", 2, "18:30"));
    expect(occ.length).toBeGreaterThanOrEqual(8);
    for (const o of occ) expect(o).toMatchObject({ dow: 2, t: "18:30", future: true, within: true, title: "Weekly" });
    expect(new Set(dayGaps(occ.map((o) => o.d)))).toEqual(new Set([7]));
    expect(dayGaps([await localDate("America/New_York"), occ[0].d])[0]).toBeLessThanOrEqual(7);
  });

  it.each([
    [{ p_city: "SFO" }, "America/Los_Angeles"],
    [{ p_city: "SFO", p_tz: "Asia/Tokyo" }, "Asia/Tokyo"],
    [{ p_city: null }, "America/New_York"],
  ])("takes the time zone from p_tz, then the city (%j)", async (o, tz) => {
    const sid = await makeSeries(await w.alumni(), { p_start_time: "07:00", ...o });
    expect((await w.admin.one("event_series", { id: sid }))?.tz).toBe(tz);
    const occ = await occurrences(sid);
    expect(occ).toHaveLength(await expectedWeekly(tz, 2, "07:00"));
    for (const o of occ) expect(o).toMatchObject({ dow: 2, t: "07:00" });
  });

  it("honors interval_weeks", async () => {
    const sid = await makeSeries(await w.alumni(), { p_interval_weeks: 2, p_weekday: 5 });
    const occ = await occurrences(sid);
    expect(occ.length).toBeGreaterThanOrEqual(4);
    expect(occ.length).toBeLessThanOrEqual(5);
    expect(new Set(dayGaps(occ.map((o) => o.d)))).toEqual(new Set([14]));
    for (const o of occ) expect(o.dow).toBe(5);
  });

  it.each(["Pacific/Pago_Pago", "Pacific/Kiritimati", "America/New_York"])("starts_on defaults to today in %s", async (tz) => {
    const sid = await makeSeries(await w.alumni(), { p_tz: tz });
    const [r] = await w.admin.sql("select starts_on = (now() at time zone tz)::date ok from event_series where id = $1", [sid]);
    expect(r.ok).toBe(true);
  });

  it("stops at until", async () => {
    const until = await localDate("America/New_York", 15);
    const sid = await makeSeries(await w.alumni(), { p_until: until });
    const occ = await occurrences(sid);
    expect(occ).toHaveLength(await expectedWeekly("America/New_York", 2, "18:30", until));
    expect(occ.length).toBeGreaterThanOrEqual(2);
    for (const o of occ) expect(o.d <= until).toBe(true);
  });

  it("starts no earlier than a future starts_on", async () => {
    const startsOn = await localDate("America/New_York", 21);
    const occ = await occurrences(await makeSeries(await w.alumni(), { p_starts_on: startsOn }));
    expect(occ.length).toBeGreaterThan(0);
    expect(occ[0].d >= startsOn).toBe(true);
    expect(dayGaps([startsOn, occ[0].d])[0]).toBeLessThan(7);
  });

  it("only materializes the future when starts_on is in the past", async () => {
    const occ = await occurrences(await makeSeries(await w.alumni(), { p_starts_on: await localDate("America/New_York", -30) }));
    expect(occ).toHaveLength(await expectedWeekly("America/New_York", 2, "18:30"));
    expect(occ.every((o) => o.future)).toBe(true);
  });

  it("requires group membership and an allowed audience", async () => {
    const g = await makeGroup(await w.alumni());
    await expect(makeSeries(await w.alumni(), { p_group_id: g })).rejects.toThrow("Join the group to host its events");
    await expect(makeSeries(await w.student(), { p_audience: "alumni" })).rejects.toThrow("You cannot host an event for that audience");
    await expect(makeSeries(await w.user())).rejects.toThrow("No profile");
  });
});

describe("materialize_series", () => {
  it("is idempotent, extends with a longer horizon, and returns 0 for unknown series", async () => {
    const sid = await makeSeries(await w.alumni());
    const before = (await occurrences(sid)).length;
    expect(await w.admin.rpc("materialize_series", { p_series: sid })).toBe(0);
    expect(await occurrences(sid)).toHaveLength(before);
    const added = await w.admin.rpc<number>("materialize_series", { p_series: sid, p_horizon: "12 weeks" });
    expect(added).toBeGreaterThanOrEqual(3);
    expect(await occurrences(sid)).toHaveLength(before + added);
    expect(await w.admin.rpc("materialize_series", { p_series: sid, p_horizon: "12 weeks" })).toBe(0);
    expect(await w.admin.rpc("materialize_series", { p_series: "nope" })).toBe(0);
  });

  it("respects until even with a long horizon", async () => {
    const until = await localDate("America/New_York", 15);
    const sid = await makeSeries(await w.alumni(), { p_until: until });
    expect(await w.admin.rpc("materialize_series", { p_series: sid, p_horizon: "52 weeks" })).toBe(0);
  });

  it.each([
    ["materialize_series", { p_series: "s-tennis", p_horizon: "1000 weeks" }],
    ["materialize_all_series", {}],
  ] as const)("%s is internal", async (fn, args) => {
    await expect((await w.alumni()).rpc(fn, args)).rejects.toThrow(`permission denied for function ${fn}`);
  });
});

describe("series_propagate", () => {
  it("copies template edits to future occurrences only", async () => {
    const host = await w.alumni();
    const sid = await makeSeries(host, { p_venue_name: "Old Gym", p_tags: ["running"] });
    const [first] = await occurrences(sid);
    await w.admin.update("events", { starts_at: new Date(Date.now() - 864e5).toISOString() }, { id: first.id });
    expect(await host.update("event_series", { title: "Renamed", venue_name: "New Gym", tags: ["tennis"] }, { id: sid })).toHaveLength(1);
    const occ = await occurrences(sid);
    const past = occ.filter((o) => !o.future);
    expect(past).toMatchObject([{ id: first.id, title: "Weekly", venue_name: "Old Gym", tags: ["running"] }]);
    const future = occ.filter((o) => o.future);
    expect(future.length).toBeGreaterThanOrEqual(8);
    for (const o of future) expect(o).toMatchObject({ title: "Renamed", venue_name: "New Gym", tags: ["tennis"] });
  });

  it("copies audience and visibility", async () => {
    const host = await w.alumni();
    const g = await makeGroup(host);
    const sid = await makeSeries(host, { p_group_id: g });
    await host.update("event_series", { audience: "alumni", visibility: "group" }, { id: sid });
    const rows = await w.admin.select("events", { series_id: sid });
    expect(rows.length).toBeGreaterThan(0);
    for (const e of rows) expect(e).toMatchObject({ audience: "alumni", visibility: "group", group_id: g });
  });

  it.each([
    [{ weekday: 4 }, { dow: 4, t: "18:30" }],
    [{ start_time: "07:00" }, { dow: 2, t: "07:00" }],
  ])("a schedule change %j drops empty future occurrences, moves RSVP'd ones to the new slot and re-materializes", async (patch, next) => {
    const host = await w.alumni();
    const sid = await makeSeries(host);
    const old = await occurrences(sid);
    const [goer, maybe] = [await w.student(), await w.alumni()];
    await goer.rpc("rsvp", { p_event: old[1].id, p_status: "going" });
    await maybe.rpc("rsvp", { p_event: old[3].id, p_status: "maybe" });
    expect(await host.update("event_series", patch, { id: sid })).toHaveLength(1);
    const occ = await occurrences(sid);
    expect(occ.filter((o) => o.dow === 2 && o.t === "18:30")).toEqual([]);
    expect(occ).toHaveLength(await expectedWeekly("America/New_York", next.dow, next.t));
    for (const o of occ) expect(o).toMatchObject({ dow: next.dow, t: next.t });
    const moved = occ.filter((o) => o.id === old[1].id || o.id === old[3].id);
    expect(moved.map((o) => o.id)).toEqual([old[1].id, old[3].id]);
    // Same Sunday-start week as before.
    for (const [i, o] of [old[1], old[3]].entries()) expect(dayGaps([o.d, moved[i].d])[0]).toBe(next.dow - 2);
    expect(await w.admin.select("event_attendees", { event_id: old[1].id })).toMatchObject([{ profile_id: goer.id, status: "going" }]);
  });

  it("tells attendees of a moved occurrence where it went, but not the host", async () => {
    const host = await w.alumni();
    const sid = await makeSeries(host);
    const [, target] = await occurrences(sid);
    const goer = await w.student();
    await host.rpc("rsvp", { p_event: target.id, p_status: "going" });
    await goer.rpc("rsvp", { p_event: target.id, p_status: "maybe" });
    await host.update("event_series", { weekday: 4, start_time: "08:00" }, { id: sid });
    const [n] = await goer.notifications({ type: "event_moved" });
    expect(n).toMatchObject({ title: "Weekly moved to Thu 8:00 AM", event_id: target.id, body: "Your RSVP still stands." });
    expect(await host.notifications({ type: "event_moved" })).toHaveLength(0);
  });

  it("cancels an RSVP'd occurrence whose new slot is past the end date, and tells attendees", async () => {
    const host = await w.alumni();
    const sid = await makeSeries(host);
    const old = await occurrences(sid);
    const last = old[old.length - 1];
    const goer = await w.student();
    await goer.rpc("rsvp", { p_event: last.id, p_status: "going" });
    await host.update("event_series", { until: old[old.length - 2].d }, { id: sid });
    expect((await w.admin.one("events", { id: last.id }))?.cancelled_at).not.toBeNull();
    const [n] = await goer.notifications({ type: "event_cancelled" });
    expect(n).toMatchObject({ event_id: last.id });
    expect(n.title).toMatch(/^Weekly on Tue 6:30 PM was cancelled$/);
  });

  it("cancels an RSVP'd occurrence whose new slot has already passed", async () => {
    const host = await w.alumni();
    const sid = await makeSeries(host);
    const [first] = await occurrences(sid);
    const goer = await w.student();
    await goer.rpc("rsvp", { p_event: first.id, p_status: "going" });
    // A slot one second ago, in the first occurrence's own week.
    const [{ dow, t }] = await w.admin.sql<{ dow: number; t: string }>(
      `select extract(dow from (now() - interval '1 second') at time zone 'America/New_York')::int dow,
              to_char((now() - interval '1 second') at time zone 'America/New_York', 'HH24:MI:SS') t`,
    );
    const [{ same_week }] = await w.admin.sql<{ same_week: boolean }>(
      `select date_trunc('week', ($1::date + 1)) = date_trunc('week', ((now() at time zone 'America/New_York')::date + 1)) same_week`,
      [first.d],
    );
    if (!same_week) return; // the first occurrence is in next week; nothing in its week is in the past
    await host.update("event_series", { weekday: dow, start_time: t }, { id: sid });
    expect((await w.admin.one("events", { id: first.id }))?.cancelled_at).not.toBeNull();
    expect(await goer.notifications({ type: "event_cancelled" })).toHaveLength(1);
  });

  it("a plain edit keeps occurrences and their RSVPs", async () => {
    const host = await w.alumni();
    const sid = await makeSeries(host);
    const before = await occurrences(sid);
    await host.update("event_series", { description: "Bring water" }, { id: sid });
    expect((await occurrences(sid)).map((o) => o.id)).toEqual(before.map((o) => o.id));
  });
});

describe("event_series RLS", () => {
  async function groupSeries(o: Row = {}) {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [admin, host, member] = [await w.alumni(), await w.alumni(), await w.alumni()];
    for (const a of [admin, host, member]) await a.rpc("join_group", { p_group: g });
    await owner.rpc("set_member_role", { p_group: g, p_profile: admin.id, p_role: "admin" });
    const sid = await makeSeries(host, { p_group_id: g, ...o });
    return { g, sid, owner, admin, host, member };
  }

  it("the host or a group owner/admin can update; others can't", async () => {
    const s = await groupSeries();
    const stranger = await w.alumni();
    expect(await s.member.update("event_series", { title: "Member" }, { id: s.sid })).toEqual([]);
    expect(await stranger.update("event_series", { title: "Stranger" }, { id: s.sid })).toEqual([]);
    for (const [a, title] of [[s.host, "Host"], [s.admin, "Admin"], [s.owner, "Owner"]] as const) {
      expect(await a.update("event_series", { title }, { id: s.sid })).toHaveLength(1);
    }
    expect((await w.admin.one("event_series", { id: s.sid }))?.title).toBe("Owner");
  });

  it.each(["host", "admin", "owner"] as const)("the %s can delete the series and its occurrences", async (who) => {
    const s = await groupSeries();
    expect(await s.member.delete("event_series", { id: s.sid })).toEqual([]);
    expect(await s[who].delete("event_series", { id: s.sid })).toHaveLength(1);
    expect(await w.admin.count("events", { series_id: s.sid })).toBe(0);
  });

  it("protects ownership columns and direct inserts", async () => {
    const s = await groupSeries();
    await expect(s.host.update("event_series", { host_id: s.member.id }, { id: s.sid })).rejects.toThrow("permission denied");
    await expect(s.host.update("event_series", { group_id: null }, { id: s.sid })).rejects.toThrow("permission denied");
    await expect(s.host.insert("event_series", { title: "x", weekday: 1, start_time: "10:00" })).rejects.toThrow("permission denied");
  });

  it("a student host can't move a series to the alumni audience", async () => {
    const host = await w.student();
    const sid = await host.rpc<string>("create_event_series", { p_title: "Study hall", p_weekday: 2, p_start_time: "18:00", p_city: "ATL" });
    await expect(host.update("event_series", { audience: "alumni" }, { id: sid })).rejects.toThrow("new row violates row-level security policy");
  });

  it("group-visibility series are hidden from non-members", async () => {
    const s = await groupSeries({ p_visibility: "group" });
    const sees = (a: Actor) => a.count("event_series", { id: s.sid });
    expect([await sees(s.host), await sees(s.member), await sees(s.owner)]).toEqual([1, 1, 1]);
    expect(await sees(await w.alumni())).toBe(0);
    expect(await sees(await w.official())).toBe(0);
    expect(await (await w.alumni()).count("events", { series_id: s.sid })).toBe(0);
  });

  it("public series are visible to everyone; audience still applies", async () => {
    const pub = await makeSeries(await w.alumni());
    const alumniOnly = await makeSeries(await w.alumni(), { p_audience: "alumni" });
    const s = await w.student();
    expect(await s.count("event_series", { id: pub })).toBe(1);
    expect(await s.count("event_series", { id: alumniOnly })).toBe(0);
    expect(await (await w.official()).count("event_series", { id: alumniOnly })).toBe(1);
  });
});
