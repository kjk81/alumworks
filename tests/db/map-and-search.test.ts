import { describe, expect, it } from "vitest";
import { type Actor, type Caller, type Row, world } from "./support/actors";
import { setupDb } from "./support/db";
import { connect, inDays, makeEvent, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const ids = (rows: Row[]) => rows.map((r) => r.id as string).sort();
const MIA = { lat: 25.77, lng: -80.19 };

/** A patch of open ocean: no city within 150 km and no seed rows. */
const BOX = { p_min_lat: 10, p_min_lng: -31, p_max_lat: 11, p_max_lng: -30 };
const AT = { p_lat: 10.5, p_lng: -30.5, p_city: null };
const MIA_BOX = { p_min_lat: MIA.lat - 0.05, p_min_lng: MIA.lng - 0.05, p_max_lat: MIA.lat + 0.05, p_max_lng: MIA.lng + 0.05 };
const pins = (a: Caller, o: Row = {}) => a.rows("map_pins", { ...BOX, ...o });

async function post(author: Actor, o: Row) {
  const [row] = await author.insert("posts", { author_id: author.id, kind: "discussion", title: "Hello", body: "", ...o });
  return row.id as string;
}

async function series(host: Actor, o: Row = {}) {
  const sid = await host.rpc<string>("create_event_series", { p_title: "Weekly", p_weekday: 3, p_start_time: "19:00", ...o });
  const occ = await w.admin.select("events", { series_id: sid }, { order: "starts_at" });
  return { sid, occ: occ.map((e) => e.id as string), first: occ[0] };
}

describe("map_pins", () => {
  it("filters by bounding box and returns pin fields", async () => {
    const a = await w.alumni();
    const inside = await makeEvent(a, { ...AT, p_title: "Buoy Party", p_tags: ["surf"] });
    await makeEvent(a, { ...AT, p_lat: 11.5 });
    await makeEvent(a, { ...AT, p_lng: -29.5 });
    const rows = await pins(a);
    expect(ids(rows)).toEqual([inside]);
    expect(rows[0]).toMatchObject({ kind: "event", title: "Buoy Party", lat: 10.5, lng: -30.5, city: null, count: 1, tags: ["surf"], source: "swarm" });
  });

  it("p_kinds picks event, group or opportunity; default, null and [] all mean event + group", async () => {
    const a = await w.alumni();
    const e = await makeEvent(a, AT);
    const g = await makeGroup(a, AT);
    for (const kinds of [undefined, null, []]) {
      expect(ids(await pins(a, kinds === undefined ? {} : { p_kinds: kinds }))).toEqual([e, g].sort());
    }
    expect(ids(await pins(a, { p_kinds: ["event"] }))).toEqual([e]);
    expect(ids(await pins(a, { p_kinds: ["group"] }))).toEqual([g]);
    expect(await pins(a, { p_kinds: ["opportunity"] })).toEqual([]);
  });

  it("shows one pin per series: the next occurrence in the window", async () => {
    const a = await w.alumni();
    const { occ, first } = await series(a, AT);
    expect(occ.length).toBeGreaterThan(2);
    const events = (await pins(a, { p_kinds: ["event"] })).filter((p) => occ.includes(p.id));
    expect(ids(events)).toEqual([first.id]);
    const later = await pins(a, { p_kinds: ["event"], p_from: new Date(first.starts_at.getTime() + 60e3).toISOString() });
    expect(ids(later)).toEqual([occ[1]]);
  });

  it("p_from / p_to bound the date window (default now .. now + 30 days)", async () => {
    const a = await w.alumni();
    const past = await makeEvent(a, { ...AT, p_starts_at: inDays(-1) });
    const soon = await makeEvent(a, { ...AT, p_starts_at: inDays(3) });
    const later = await makeEvent(a, { ...AT, p_starts_at: inDays(40) });
    expect(ids(await pins(a))).toEqual([soon]);
    expect(ids(await pins(a, { p_to: inDays(60) }))).toEqual([soon, later].sort());
    expect(ids(await pins(a, { p_from: inDays(10), p_to: inDays(60) }))).toEqual([later]);
    expect(ids(await pins(a, { p_from: inDays(-2) }))).toEqual([past, soon].sort());
  });

  it("p_tags matches event tags and group tags or topic", async () => {
    const a = await w.alumni();
    const surfEvent = await makeEvent(a, { ...AT, p_tags: ["surf", "food"] });
    await makeEvent(a, { ...AT, p_tags: ["chess"] });
    const topicGroup = await makeGroup(a, { ...AT, p_topic: "surf" });
    const tagGroup = await makeGroup(a, { ...AT, p_tags: ["surf"] });
    await makeGroup(a, { ...AT, p_topic: "chess" });
    expect(ids(await pins(a, { p_tags: ["surf"] }))).toEqual([surfEvent, topicGroup, tagGroup].sort());
  });

  it("p_q full-text filters events and groups; blank means no filter", async () => {
    const a = await w.alumni();
    const e = await makeEvent(a, { ...AT, p_title: "Zeppelin Watch Party" });
    const other = await makeEvent(a, { ...AT, p_title: "Sunset Swim" });
    const g = await makeGroup(a, { ...AT, p_name: "Zeppelin Fans" });
    expect(ids(await pins(a, { p_q: "zeppelin" }))).toEqual([e, g].sort());
    expect(ids(await pins(a, { p_q: "   " }))).toEqual([e, other, g].sort());
  });

  it("hides cancelled events", async () => {
    const a = await w.alumni();
    const e = await makeEvent(a, AT);
    await a.update("events", { cancelled_at: new Date().toISOString() }, { id: e });
    expect(await pins(a)).toEqual([]);
  });

  it("places opportunities at their city center and hides expired ones", async () => {
    const a = await w.alumni();
    const open = await post(a, { kind: "opportunity", opp_type: "internship", title: "Reef Intern", city: "MIA" });
    const dated = await post(a, { kind: "opportunity", opp_type: "co-op", city: "MIA", expires_at: inDays(5) });
    await post(a, { kind: "opportunity", opp_type: "co-op", city: "MIA", expires_at: inDays(-1) });
    await post(a, { kind: "discussion", city: "MIA" });
    const fan = await w.student();
    await fan.insert("post_reactions", { post_id: open, profile_id: fan.id, kind: "interested" });
    const rows = await a.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"] });
    expect(ids(rows)).toEqual([open, dated].sort());
    expect(rows.find((r) => r.id === open)).toMatchObject({ kind: "opportunity", title: "Reef Intern", lat: MIA.lat, lng: MIA.lng, city: "MIA", starts_at: null, count: 1, tags: ["internship"] });
    expect(ids(await a.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"], p_q: "reef" }))).toEqual([open]);
  });

  it("p_tags filters opportunity pins by their tag (opp_type)", async () => {
    const a = await w.alumni();
    const intern = await post(a, { kind: "opportunity", opp_type: "internship", city: "MIA" });
    await post(a, { kind: "opportunity", opp_type: "co-op", city: "MIA" });
    expect(ids(await a.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"], p_tags: ["internship"] }))).toEqual([intern]);
  });

  it("respects RLS for events, groups and posts", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner, { ...AT, p_name: "Hidden Club" });
    const groupOnly = await makeEvent(owner, { ...AT, p_group_id: g, p_visibility: "group" });
    const stu = await w.student();
    const studentEvent = await makeEvent(stu, { ...AT, p_audience: "student" });
    const studentGroup = await makeGroup(stu, { ...AT, p_audience: "student" });
    const official = await w.official();
    const studentOpp = await post(official, { kind: "opportunity", opp_type: "internship", audience: "student", city: "MIA" });
    const groupOpp = await post(owner, { kind: "opportunity", opp_type: "internship", group_id: g, city: "MIA" });

    const alum = await w.alumni();
    expect(ids(await pins(alum))).toEqual([g]);
    expect(await alum.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"] })).toEqual([]);
    await alum.rpc("join_group", { p_group: g });
    expect(ids(await pins(alum))).toEqual([g, groupOnly].sort());
    expect(ids(await alum.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"] }))).toEqual([groupOpp]);

    const stu2 = await w.student();
    expect(ids(await pins(stu2))).toEqual([g, studentEvent, studentGroup].sort());
    expect(ids(await stu2.rows("map_pins", { ...MIA_BOX, p_kinds: ["opportunity"] }))).toEqual([studentOpp]);
  });

  it("caps p_lim at 2000 (default 500)", async () => {
    await w.admin.sql(
      "insert into public.events (title, starts_at, lat, lng) select 'Bulk ' || g, now() + interval '1 day', 20 + g * 0.0001, -40 from generate_series(1, 2100) g",
    );
    const a = await w.alumni();
    const box = { p_min_lat: 19, p_min_lng: -41, p_max_lat: 21, p_max_lng: -39, p_kinds: ["event"] };
    expect(await a.rows("map_pins", { ...box, p_lim: 5000 })).toHaveLength(2000);
    expect(await a.rows("map_pins", box)).toHaveLength(500);
    expect(await a.rows("map_pins", { ...box, p_lim: 3 })).toHaveLength(3);
  });

  it("keeps the busiest pins when capped", async () => {
    const a = await w.alumni();
    const made = [];
    for (const going of [3, 9, 1, 6]) {
      const e = await makeEvent(a, AT);
      await w.admin.update("events", { going_count: going }, { id: e });
      made.push(e);
    }
    const rows = await pins(a, { p_kinds: ["event"], p_lim: 2 });
    expect(rows.map((r) => r.id)).toEqual([made[1], made[3]]);
  });
});

describe("search_all", () => {
  const search = (a: Caller, q: string | null, o: Row = {}) => a.rows("search_all", { p_q: q, ...o });

  it.each(["", "   ", null])("returns nothing for the query %j", async (q) => {
    const a = await w.alumni();
    expect(await search(a, q)).toEqual([]);
  });

  it("finds discoverable non-official people, including typos", async () => {
    const a = await w.alumni();
    const zeb = await w.alumni({ first_name: "Zebulon", last_name: "Quixote", job_title: "Navigator", company: "Acme", grad_year: 2015 });
    await w.alumni({ first_name: "Zebulon", last_name: "Quixote", discoverable: false });
    await w.official({ first_name: "Zebulon", last_name: "Quixote" });
    const rows = await search(a, "Zebulon Quixote");
    expect(ids(rows)).toEqual([zeb.id]);
    expect(rows[0]).toMatchObject({ type: "person", title: "Zebulon Quixote", subtitle: "Navigator · Acme · '15", city: "ATL" });
    expect(ids(await search(a, "Zebulun Quixote"))).toEqual([zeb.id]);
  });

  it("finds groups", async () => {
    const a = await w.alumni();
    const g = await makeGroup(a, { p_name: "Quokka Appreciation Society" });
    const rows = await search(a, "quokka");
    expect(rows).toEqual([expect.objectContaining({ type: "group", id: g, title: "Quokka Appreciation Society", subtitle: "1 members", city: "ATL" })]);
  });

  it("finds upcoming events only, one per series, without cancelled ones", async () => {
    const a = await w.alumni();
    const upcoming = await makeEvent(a, { p_title: "Xylophone Jam", p_venue_name: "Hall" });
    await makeEvent(a, { p_title: "Xylophone Past", p_starts_at: inDays(-1) });
    const cancelled = await makeEvent(a, { p_title: "Xylophone Cancelled" });
    await a.update("events", { cancelled_at: new Date().toISOString() }, { id: cancelled });
    const { first } = await series(a, { p_title: "Xylophone Weekly", p_city: "ATL" });
    const rows = await search(a, "xylophone");
    expect(ids(rows)).toEqual([upcoming, first.id].sort());
    expect(rows.find((r) => r.id === upcoming)).toMatchObject({ type: "event", subtitle: "Hall", city: "ATL" });
  });

  it("respects RLS for posts and events", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const open = await post(owner, { title: "Narwhal sighting downtown" });
    const inGroup = await post(owner, { title: "Narwhal sighting members", group_id: g });
    const official = await w.official();
    const studentsOnly = await post(official, { title: "Narwhal sighting students", audience: "student" });
    const groupEvent = await makeEvent(owner, { p_title: "Narwhal watch", p_group_id: g, p_visibility: "group" });

    const alum = await w.alumni();
    expect(ids(await search(alum, "narwhal"))).toEqual([open]);
    await alum.rpc("join_group", { p_group: g });
    expect(ids(await search(alum, "narwhal"))).toEqual([open, inGroup, groupEvent].sort());
    const stu = await w.student();
    expect(ids(await search(stu, "narwhal"))).toEqual([open, studentsOnly].sort());
    expect((await search(stu, "narwhal")).find((r) => r.id === open)).toMatchObject({ type: "post", subtitle: "discussion" });
  });

  it("hides expired opportunities, like the map does", async () => {
    const a = await w.alumni();
    const live = await post(a, { kind: "opportunity", opp_type: "internship", title: "Walrus intern", expires_at: inDays(3) });
    await post(a, { kind: "opportunity", opp_type: "internship", title: "Walrus intern closed", expires_at: inDays(-1) });
    expect(ids(await search(a, "walrus"))).toEqual([live]);
  });

  it("p_types filters result types", async () => {
    const a = await w.alumni();
    const g = await makeGroup(a, { p_name: "Quokka Club" });
    const e = await makeEvent(a, { p_title: "Quokka Meetup" });
    const p = await post(a, { title: "Quokka facts" });
    expect(ids(await search(a, "quokka"))).toEqual([g, e, p].sort());
    expect(ids(await search(a, "quokka", { p_types: ["group"] }))).toEqual([g]);
    expect(ids(await search(a, "quokka", { p_types: ["event", "post"] }))).toEqual([e, p].sort());
  });

  it("orders by rank and applies p_lim", async () => {
    const a = await w.alumni();
    for (const n of ["Quokka One", "Quokka Two", "Quokka Three"]) await makeGroup(a, { p_name: n });
    const all = await search(a, "quokka");
    expect(all).toHaveLength(3);
    const ranks = all.map((r) => r.rank as number);
    expect(ranks).toEqual([...ranks].sort((x, y) => y - x));
    expect(await search(a, "quokka", { p_lim: 2 })).toHaveLength(2);
  });
});

describe("upcoming_events", () => {
  const upcoming = (a: Caller, o: Row = {}) => a.rows("upcoming_events", { p_lim: 100, ...o });

  async function scene() {
    const host = await w.alumni({ city: "MIA" });
    const me = await w.alumni({ city: "MIA" });
    const mia = await makeEvent(host, { p_city: "MIA", p_title: "Mangrove Kayak", p_tags: ["surf"] });
    const mia2 = await makeEvent(host, { p_city: "MIA", p_starts_at: inDays(2) });
    const near100 = await makeEvent(host, { p_city: null, p_lat: MIA.lat + 0.9, p_lng: MIA.lng });
    const atl = await makeEvent(host, { p_city: "ATL" });
    const late = await makeEvent(host, { p_city: "MIA", p_starts_at: inDays(20) });
    return { host, me, mia, mia2, near100, atl, late };
  }

  it("defaults to the caller's city within 80 km and the next 14 days", async () => {
    const { me, mia, mia2, near100, atl, late } = await scene();
    const rows = await upcoming(me);
    const got = ids(rows);
    expect(got).toEqual(expect.arrayContaining([mia, mia2]));
    for (const id of [near100, atl, late]) expect(got).not.toContain(id);
    expect(rows.find((r) => r.id === mia)?.distance_km).toBeCloseTo(0, 3);
    expect(rows.every((r) => r.distance_km <= 80)).toBe(true);
  });

  it("p_radius_km widens the radius", async () => {
    const { me, near100 } = await scene();
    const row = (await upcoming(me, { p_radius_km: 150 })).find((r) => r.id === near100);
    expect(row?.distance_km).toBeGreaterThan(80);
    expect(row?.distance_km).toBeLessThan(150);
  });

  it("p_city and p_lat/p_lng override the caller's city", async () => {
    const { host, me, mia, atl } = await scene();
    const atlIds = ids(await upcoming(me, { p_city: "ATL" }));
    expect(atlIds).toContain(atl);
    expect(atlIds).not.toContain(mia);
    const ocean = await makeEvent(host, AT);
    expect(ids(await upcoming(me, AT))).toEqual([ocean]);
  });

  it("p_group lists the group's events regardless of distance", async () => {
    const { host, me, mia } = await scene();
    const g = await makeGroup(host, { p_city: "DEN" });
    const den = await makeEvent(host, { p_city: "DEN", p_group_id: g });
    expect(ids(await upcoming(me, { p_group: g }))).toEqual([den]);
    expect(ids(await upcoming(me))).toContain(mia);
  });

  it("p_from / p_to set the window", async () => {
    const { me, mia, mia2, late } = await scene();
    expect(ids(await upcoming(me, { p_to: inDays(30) }))).toEqual(expect.arrayContaining([mia, mia2, late]));
    const fromTen = ids(await upcoming(me, { p_from: inDays(10), p_to: inDays(30) }));
    expect(fromTen).toContain(late);
    expect(fromTen).not.toContain(mia);
  });

  it("p_tags and p_q filter", async () => {
    const { me, mia } = await scene();
    expect(ids(await upcoming(me, { p_tags: ["surf"] }))).toEqual([mia]);
    expect(ids(await upcoming(me, { p_q: "mangrove" }))).toEqual([mia]);
  });

  it("orders by starts_at and lists every series occurrence", async () => {
    const { host, me } = await scene();
    const { occ } = await series(host, { p_city: "MIA", p_weekday: 1 });
    const inWindow = (await w.admin.sql("select id from public.events where series_id = (select series_id from public.events where id = $1) and starts_at < now() + interval '14 days'", [occ[0]])).map((r) => r.id);
    expect(inWindow.length).toBeGreaterThanOrEqual(2);
    const rows = await upcoming(me);
    expect(ids(rows.filter((r) => occ.includes(r.id)))).toEqual([...inWindow].sort());
    const times = rows.map((r) => r.starts_at.getTime());
    expect(times).toEqual([...times].sort((x, y) => x - y));
  });

  it("attaches social proof for the caller", async () => {
    const { me, mia } = await scene();
    await me.rpc("rsvp", { p_event: mia, p_status: "maybe" });
    const row = (await upcoming(me)).find((r) => r.id === mia);
    expect(row?.proof).toMatchObject({ going: 1, maybe: 1, me: "maybe" });
    expect(row?.going_count).toBe(1);
  });
});

describe("event_proof", () => {
  async function scene() {
    const me = await w.student();
    const host = await w.alumni();
    const ev = await makeEvent(host);
    const friend = await w.alumni({ first_name: "Fay", last_name: "Friend" });
    await connect(me, friend);
    const g = await makeGroup(me);
    const mate = await w.student();
    await mate.rpc("join_group", { p_group: g });
    const stranger = await w.alumni();
    const maybe = await w.student();
    for (const a of [friend, mate, stranger, me]) await a.rpc("rsvp", { p_event: ev, p_status: "going" });
    await maybe.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    const ago = (hours: number) => new Date(Date.now() - hours * 36e5).toISOString();
    for (const [a, hrs] of [[stranger, 3], [host, 2], [mate, 1]] as const) {
      await w.admin.update("event_attendees", { created_at: ago(hrs) }, { event_id: ev, profile_id: a.id });
    }
    return { me, host, ev, friend, mate, stranger };
  }

  it("counts going/maybe by kind, connections and group mates", async () => {
    const { me, ev } = await scene();
    expect(await me.rpc("event_proof", { p_event: ev })).toMatchObject({
      going: 5, maybe: 1, alumni_going: 3, students_going: 2, connections_going: 1, group_mates_going: 1, me: "going",
    });
  });

  it("previews connections first, then group mates, then earliest RSVP, excluding the caller", async () => {
    const { me, host, ev, friend, mate, stranger } = await scene();
    const proof = await me.rpc<Row>("event_proof", { p_event: ev });
    expect(proof.preview.map((p: Row) => p.id)).toEqual([friend.id, mate.id, stranger.id, host.id]);
    expect(proof.preview[0]).toEqual({ id: friend.id, name: "Fay Friend", avatar_url: null, kind: "alumni", connection: true });
    expect(proof.preview.slice(1).every((p: Row) => p.connection === false)).toBe(true);
    const short = await me.rpc<Row>("event_proof", { p_event: ev, p_preview: 2 });
    expect(short.preview.map((p: Row) => p.id)).toEqual([friend.id, mate.id]);
  });

  it("a negative p_preview gives an empty preview instead of an error", async () => {
    const { me, ev } = await scene();
    expect(await me.rpc("event_proof", { p_event: ev, p_preview: -1 })).toMatchObject({ going: 5, preview: [] });
  });

  it("me is null and preview includes everyone for a non-attendee", async () => {
    const { ev } = await scene();
    const other = await w.alumni();
    const proof = await other.rpc<Row>("event_proof", { p_event: ev });
    expect(proof).toMatchObject({ me: null, connections_going: 0, group_mates_going: 0 });
    expect(proof.preview).toHaveLength(5);
  });

  it("is null for events the caller can't see", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const ev = await makeEvent(owner, { p_group_id: g, p_visibility: "group" });
    expect(await (await w.alumni()).rpc("event_proof", { p_event: ev })).toBeNull();
    expect(await owner.rpc("event_proof", { p_event: ev })).not.toBeNull();
    expect(await (await w.student()).rpc("event_proof", { p_event: "nope" })).toBeNull();
  });

  it("is null for anon and for a signed-in user without a profile", async () => {
    const { ev } = await scene();
    expect(await w.anon.rpc("event_proof", { p_event: ev })).toBeNull();
    expect(await (await w.user()).rpc("event_proof", { p_event: ev })).toBeNull();
  });
});

describe("recommend_events", () => {
  const recs = (a: Caller, o: Row = {}) => a.rows("recommend_events", { p_lim: 50, ...o });

  async function scene() {
    const me = await w.alumni({ city: "DEN", interests: ["food"], down_for: ["photography"] });
    const host = await w.alumni({ city: "CHI" });
    const f1 = await w.alumni();
    const f2 = await w.alumni();
    for (const f of [f1, f2]) await connect(me, f);
    const twoFriends = await makeEvent(host, { p_city: "CHI" });
    const oneFriend = await makeEvent(host, { p_city: "CHI" });
    await f1.rpc("rsvp", { p_event: twoFriends, p_status: "going" });
    await f2.rpc("rsvp", { p_event: twoFriends, p_status: "going" });
    await f1.rpc("rsvp", { p_event: oneFriend, p_status: "going" });
    const g = await makeGroup(host, { p_city: "CHI" });
    await me.rpc("join_group", { p_group: g });
    const fromGroup = await makeEvent(host, { p_city: "CHI", p_group_id: g });
    const match = await makeEvent(host, { p_city: "CHI", p_tags: ["photography", "food", "chess"] });
    const near = await makeEvent(host, { p_city: "DEN" });
    return { me, host, twoFriends, oneFriend, fromGroup, match, near };
  }

  it("explains why with reasons", async () => {
    const { me, twoFriends, oneFriend, fromGroup, match, near } = await scene();
    const rows = await recs(me);
    const reasons = (id: string) => rows.find((r) => r.id === id)?.reasons;
    expect(reasons(twoFriends)).toEqual(["2 connections are going"]);
    expect(reasons(oneFriend)).toEqual(["1 connection is going"]);
    expect(reasons(fromGroup)).toEqual(["From your group"]);
    expect(reasons(match)).toEqual(["Matches Food, Photography"]);
    expect(reasons(near)).toEqual(["Near you"]);
  });

  it("orders by score and attaches proof", async () => {
    const { me, twoFriends, match, near } = await scene();
    const rows = await recs(me);
    const scores = rows.map((r) => r.score as number);
    expect(scores).toEqual([...scores].sort((x, y) => y - x));
    const at = (id: string) => rows.findIndex((r) => r.id === id);
    expect(at(match)).toBeLessThan(at(near));
    expect(rows.find((r) => r.id === twoFriends)?.proof).toMatchObject({ going: 3, connections_going: 2 });
  });

  it("excludes events you RSVP'd to and events you can't see", async () => {
    const { me, host, near } = await scene();
    await me.rpc("rsvp", { p_event: near, p_status: "maybe" });
    const g = await makeGroup(host);
    const groupOnly = await makeEvent(host, { p_group_id: g, p_visibility: "group" });
    const studentsOnly = await makeEvent(await w.student(), { p_audience: "student" });
    const cancelled = await makeEvent(host, { p_city: "DEN" });
    await host.update("events", { cancelled_at: new Date().toISOString() }, { id: cancelled });
    const got = ids(await recs(me));
    for (const id of [near, groupOnly, studentsOnly, cancelled]) expect(got).not.toContain(id);
  });

  it("recommends one occurrence per series (the next one)", async () => {
    const { me, host } = await scene();
    const { occ, first } = await series(host, { p_city: "DEN" });
    expect((await recs(me)).filter((r) => occ.includes(r.id)).map((r) => r.id)).toEqual([first.id]);
  });

  it("p_days sets the window", async () => {
    const { me, host } = await scene();
    const far = await makeEvent(host, { p_city: "DEN", p_starts_at: inDays(40) });
    const past = await makeEvent(host, { p_city: "DEN", p_starts_at: inDays(-1) });
    expect(ids(await recs(me))).not.toContain(far);
    const wide = ids(await recs(me, { p_days: 60 }));
    expect(wide).toContain(far);
    expect(wide).not.toContain(past);
  });
});

describe("city_stats", () => {
  it("counts discoverable alumni and students, upcoming events and groups", async () => {
    const viewer = await w.alumni({ city: "ATL" });
    const stats = async () => (await viewer.select("city_stats", { code: "MIA" }))[0];
    const before = await stats();
    expect(before).toMatchObject({ code: "MIA", name: "Miami", lat: MIA.lat, lon: MIA.lng, tz: "America/New_York" });

    const host = await w.alumni({ city: "MIA" });
    await w.alumni({ city: "MIA", discoverable: false });
    await w.student({ city: "MIA" });
    await w.student({ city: "MIA", discoverable: false });
    await makeEvent(host, { p_city: "MIA" });
    await makeEvent(host, { p_city: "MIA", p_starts_at: inDays(-1) });
    const cancelled = await makeEvent(host, { p_city: "MIA" });
    await host.update("events", { cancelled_at: new Date().toISOString() }, { id: cancelled });
    await makeGroup(host, { p_city: "MIA" });

    const after = await stats();
    expect({
      alumni: after.alumni - before.alumni,
      students: after.students - before.students,
      upcoming_events: after.upcoming_events - before.upcoming_events,
      groups: after.groups - before.groups,
    }).toEqual({ alumni: 1, students: 1, upcoming_events: 1, groups: 1 });
  });
});

describe("negative limits and offsets", () => {
  const ATL_BOX = { p_min_lat: 33, p_min_lng: -85, p_max_lat: 34.5, p_max_lng: -83.5 };

  it.each([
    ["map_pins", ATL_BOX],
    ["search_all", { p_q: "Atlanta" }],
    ["upcoming_events", { p_city: "ATL", p_to: inDays(30) }],
    ["recommend_events", {}],
  ])("%s returns 0 rows for a negative p_lim", async (fn, args) => {
    const a = await w.alumni({ interests: ["social", "career", "founders"] });
    expect((await a.rows(fn, args)).length).toBeGreaterThan(0);
    expect(await a.rows(fn, { ...args, p_lim: -1 })).toEqual([]);
  });

  it("upcoming_events treats a negative p_off as 0", async () => {
    const a = await w.alumni();
    const args = { p_city: "ATL", p_to: inDays(30) };
    const base = await a.rows("upcoming_events", { ...args, p_off: 0 });
    expect(base.length).toBeGreaterThan(0);
    expect(ids(await a.rows("upcoming_events", { ...args, p_off: -5 }))).toEqual(ids(base));
  });
});
