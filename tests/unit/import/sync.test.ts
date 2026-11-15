import { describe, expect, it, vi } from "vitest";
import type { ImportedEvent } from "@/lib/import/ics";
import { calendarSource, syncAllCalendars, syncCalendar, upsertLinkEvent } from "@/lib/import/sync";
import { FakeSupabase, fail, filterValue, ok } from "../../support/fake-supabase";
import { days, ics, type VEvent } from "../../support/ics";
import { stubFetch } from "../../support/net";

const FEED = "https://api.lu.ma/ics/get?entity=calendar&id=cal-1";
const CAL = { id: "cal-1", url: FEED, city: "ATL", group_id: "i3" };

type Row = Record<string, unknown>;
const upserted = (a: FakeSupabase) => (a.queries("events", "upsert")[0]?.payload ?? []) as Row[];

/** Service-role client whose events table reports `future` as the calendar's still-active future events. */
function adminWith(future: { id: string; external_uid: string }[] = []) {
  return new FakeSupabase().onTable("events", (q) => (q.action === "select" ? ok(future) : undefined));
}

async function sync(a: FakeSupabase, events: VEvent[], cal = CAL) {
  stubFetch({ [cal.url]: { body: ics(events) } });
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const p = syncCalendar(a as never, cal);
  await vi.runAllTimersAsync();
  return p;
}

describe("calendarSource", () => {
  it.each([
    ["https://lu.ma/gt-atl", "luma"], ["https://api.lu.ma/ics/get?id=1", "luma"], ["https://luma.com/x", "luma"], ["https://www.luma.com/x", "luma"],
    ["https://LU.MA/x", "luma"], ["webcal://api.lu.ma/ics", "luma"], ["https://calendar.google.com/calendar/ical/x/basic.ics", "google"],
    ["https://google.com/cal.ics", "google"], ["https://notluma.com/x", "ics"], ["https://lu.ma.evil.example/x", "ics"],
    ["https://google.com.evil.example/x", "ics"], ["https://meetup.com/gt/events/ical", "ics"],
  ])("%s -> %s", (url, source) => {
    expect(calendarSource(url)).toBe(source);
  });

  it("throws on a malformed URL", () => {
    expect(() => calendarSource("not a url")).toThrow();
  });
});

describe("syncCalendar: rows", () => {
  it("upserts one row per occurrence, keyed by (calendar_id, external_uid)", async () => {
    const a = adminWith();
    const start = days(3);
    const res = await sync(a, [{ uid: "e1", start, end: new Date(start.getTime() + 7200e3), summary: "Mixer", location: "Ponce City Market, Atlanta, GA", geo: [33.77, -84.37], url: "https://lu.ma/m" }]);
    expect(res).toEqual({ id: "cal-1", imported: 1, cancelled: 0 });
    expect(a.queries("events", "upsert")[0].options).toEqual({ onConflict: "calendar_id,external_uid" });
    expect(upserted(a)[0]).toEqual({
      title: "Mixer", description: "", starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 7200e3).toISOString(),
      venue_name: "Ponce City Market", address: "Ponce City Market, Atlanta, GA", lat: 33.77, lng: -84.37, city: null, cover_url: null,
      external_url: "https://lu.ma/m", source: "ics", external_uid: "e1", calendar_id: "cal-1", group_id: "i3",
    });
  });

  it("re-activates events it cancelled itself when they come back, and never a host's cancellation", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3) }]);
    expect(upserted(a)[0]).not.toHaveProperty("cancelled_at");
    const revive = a.queries("events", "update")[0];
    expect(revive.payload).toEqual({ cancelled_at: null, sync_cancelled: false });
    expect(filterValue(revive, "eq", "calendar_id")).toBe("cal-1");
    expect(filterValue(revive, "eq", "sync_cancelled")).toBe(true);
    expect(filterValue(revive, "in", "external_uid")).toEqual(["e1"]);
  });

  it("drops an end time that is before the start", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3), end: days(2) }]);
    expect(upserted(a)[0]).toMatchObject({ ends_at: null });
  });

  it("truncates titles and venue names to 200 characters", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3), summary: "t".repeat(300), location: "v".repeat(300) }]);
    expect((upserted(a)[0].title as string).length).toBe(200);
    expect((upserted(a)[0].venue_name as string).length).toBe(200);
  });

  it("leaves an event without a location at the calendar's city (the database fills in coordinates)", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3) }]);
    expect(upserted(a)[0]).toMatchObject({ lat: null, lng: null, city: "ATL", venue_name: "", address: "" });
  });

  it("geocodes a location without GEO, and uses the cache first", async () => {
    const a = adminWith().onTable("geocode_cache", (q) => (q.action === "select" ? ok({ lat: 40.7, lng: -74 }) : undefined));
    await sync(a, [{ uid: "e1", start: days(3), location: "Bryant Park, New York" }]);
    expect(upserted(a)[0]).toMatchObject({ lat: 40.7, lng: -74, city: null });
  });

  it("caps network geocodes at 10 per sync and falls back to the city for the rest", async () => {
    const a = adminWith();
    const evs = Array.from({ length: 12 }, (_, i) => ({ uid: `e${i}`, start: days(3 + i), location: `Venue number ${i}, Atlanta` }));
    stubFetch({});
    const geocoder = vi.fn(async () => new Response(JSON.stringify([{ lat: "33.7", lon: "-84.4" }])));
    const feed = ics(evs);
    vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => (u.toString() === FEED ? new Response(feed) : geocoder())));
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const p = syncCalendar(a as never, CAL);
    await vi.runAllTimersAsync();
    expect((await p).imported).toBe(12);
    expect(geocoder).toHaveBeenCalledTimes(10);
    const rows = upserted(a);
    expect(rows.filter((r) => r.lat === 33.7)).toHaveLength(10);
    expect(rows.filter((r) => r.lat === null && r.city === "ATL")).toHaveLength(2);
  });

  it("drops non-https cover and event links instead of storing them", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3), url: "http://example.com/e1" }]);
    expect(upserted(a)[0]).toMatchObject({ external_url: null, cover_url: null });
  });

  it("skips the upsert for an empty feed", async () => {
    const a = adminWith();
    expect(await sync(a, [])).toEqual({ id: "cal-1", imported: 0, cancelled: 0 });
    expect(a.queries("events", "upsert")).toHaveLength(0);
  });
});

describe("syncCalendar: bookkeeping", () => {
  it("cancels future events that disappeared from the feed, and only those", async () => {
    const a = adminWith([{ id: "keep", external_uid: "e1" }, { id: "gone1", external_uid: "old1" }, { id: "gone2", external_uid: "old2" }]);
    const res = await sync(a, [{ uid: "e1", start: days(3) }]);
    expect(res.cancelled).toBe(2);
    const future = a.queries("events", "select")[0];
    expect(filterValue(future, "eq", "calendar_id")).toBe("cal-1");
    expect(future.filters.map((f) => f.op)).toEqual(["eq", "gt", "is"]);
    const cancel = a.queries("events", "update")[1];
    expect(cancel.payload).toEqual({ cancelled_at: expect.any(String), sync_cancelled: true });
    expect(filterValue(cancel, "in", "id")).toEqual(["gone1", "gone2"]);
  });

  it("marks the calendar synced and clears the last error", async () => {
    const a = adminWith();
    await sync(a, [{ uid: "e1", start: days(3) }]);
    const mark = a.queries("external_calendars", "update")[0];
    expect(mark.payload).toEqual({ last_synced_at: expect.any(String), last_attempt_at: expect.any(String), last_error: null });
    expect(filterValue(mark, "eq", "id")).toBe("cal-1");
  });

  it("asks the feed for calendar text", async () => {
    const a = adminWith();
    const { calls } = stubFetch({ [FEED]: { body: ics([]) } });
    await syncCalendar(a as never, CAL);
    expect(calls[0].init.headers).toEqual({ accept: "text/calendar, text/plain" });
  });
});

describe("syncCalendar: failures never throw", () => {
  it.each([
    ["an HTTP error", { status: 404 }, "Could not open that link (404)"],
    ["a feed that isn't iCal", { body: "<html>Sign in</html>" }, ""],
  ])("records %s as last_error and cancels nothing", async (_l, route, message) => {
    const a = adminWith([{ id: "x", external_uid: "y" }]);
    stubFetch({ [FEED]: route });
    const res = await syncCalendar(a as never, CAL);
    expect(res).toMatchObject({ id: "cal-1", imported: 0, cancelled: 0, error: expect.stringContaining(message) });
    expect(a.queries("events", "update")).toHaveLength(0);
    expect(a.queries("external_calendars", "update")[0].payload).toEqual({ last_attempt_at: expect.any(String), last_error: res.error });
  });

  it("records an upsert error", async () => {
    const a = new FakeSupabase().onTable("events", (q) => (q.action === "upsert" ? fail("violates check constraint") : ok([])));
    expect((await sync(a, [{ uid: "e1", start: days(3) }])).error).toBe("violates check constraint");
  });

  it("truncates long errors to 500 characters", async () => {
    const a = new FakeSupabase().onTable("events", (q) => (q.action === "upsert" ? fail("x".repeat(900)) : ok([])));
    const res = await sync(a, [{ uid: "e1", start: days(3) }]);
    expect(res.error).toHaveLength(900);
    expect((a.queries("external_calendars", "update")[0].payload as Row).last_error).toHaveLength(500);
  });

  it("refuses a calendar URL pointing at a private address", async () => {
    const a = adminWith();
    expect((await syncCalendar(a as never, { ...CAL, url: "http://10.0.0.1/cal.ics" })).error).toBe("That address is not allowed");
  });
});

describe("syncAllCalendars", () => {
  const cals = [{ id: "a", url: "https://a.example/c.ics", city: null, group_id: null }, { id: "b", url: "https://b.example/c.ics", city: null, group_id: null }];

  it("syncs up to 25 active calendars, least recently attempted first, one at a time", async () => {
    const a = new FakeSupabase().onTable("external_calendars", (q) => (q.action === "select" ? ok(cals) : undefined));
    stubFetch({ "https://a.example/c.ics": { body: ics([]) }, "https://b.example/c.ics": { status: 500 } });
    const res = await syncAllCalendars(a as never);
    expect(res).toEqual({
      results: [{ id: "a", imported: 0, cancelled: 0 }, { id: "b", imported: 0, cancelled: 0, error: "Could not open that link (500)" }],
      error: null,
    });
    const q = a.queries("external_calendars", "select")[0];
    expect(filterValue(q, "eq", "active")).toBe(true);
    expect(q.modifiers).toEqual([{ op: "order", args: ["last_attempt_at", { ascending: true, nullsFirst: true }] }, { op: "limit", args: [25] }]);
  });

  it("stops starting new syncs once the deadline passes", async () => {
    const a = new FakeSupabase().onTable("external_calendars", (q) => (q.action === "select" ? ok(cals) : undefined));
    const { calls } = stubFetch({
      "https://a.example/c.ics": () => {
        vi.setSystemTime(Date.now() + 60_000);
        return new Response(ics([]));
      },
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    const res = await syncAllCalendars(a as never, { deadline: Date.now() + 45_000 });
    expect(res.results.map((r) => r.id)).toEqual(["a"]);
    expect(calls.map((c) => c.url)).toEqual(["https://a.example/c.ics"]);
  });

  it("returns no results when there are no calendars, and reports a failed query", async () => {
    expect(await syncAllCalendars(new FakeSupabase() as never)).toEqual({ results: [], error: null });
    expect(await syncAllCalendars(new FakeSupabase().onTable("external_calendars", fail("boom")) as never)).toEqual({ results: [], error: "boom" });
  });
});

describe("upsertLinkEvent", () => {
  const ev: ImportedEvent = {
    uid: "https://lu.ma/x", title: "Robotics Night", description: "", startsAt: "2026-12-02T00:00:00.000Z", endsAt: null, location: "",
    url: "https://lu.ma/x", coverUrl: null, lat: 33.7, lng: -84.4,
  };

  it("inserts a new link event and returns its id", async () => {
    const a = new FakeSupabase().onTable("events", (q) => (q.action === "insert" ? ok({ id: "new" }) : ok(null)));
    expect(await upsertLinkEvent(a as never, ev, "ATL")).toBe("new");
    expect(a.queries("events", "insert")[0].payload).toMatchObject({ source: "link", external_url: "https://lu.ma/x", lat: 33.7, lng: -84.4, city: null });
    const lookup = a.queries("events", "select")[0];
    expect(filterValue(lookup, "eq", "external_url")).toBe("https://lu.ma/x");
    expect(filterValue(lookup, "is", "calendar_id")).toBeNull();
  });

  it("updates the existing link event instead of duplicating it", async () => {
    const a = new FakeSupabase().onTable("events", (q) => (q.action === "select" ? ok({ id: "old" }) : ok(null)));
    expect(await upsertLinkEvent(a as never, ev, null)).toBe("old");
    expect(a.queries("events", "insert")).toHaveLength(0);
  });

  it("throws insert and update errors", async () => {
    const ins = new FakeSupabase().onTable("events", (q) => (q.action === "insert" ? fail("dup") : ok(null)));
    await expect(upsertLinkEvent(ins as never, ev, null)).rejects.toThrow("dup");
    const upd = new FakeSupabase().onTable("events", (q) => (q.action === "select" ? ok({ id: "old" }) : fail("denied")));
    await expect(upsertLinkEvent(upd as never, ev, null)).rejects.toThrow("denied");
  });

  it("uses the fallback city when there are no coordinates and no geocodable location", async () => {
    const a = new FakeSupabase().onTable("events", (q) => (q.action === "insert" ? ok({ id: "n" }) : ok(null)));
    await upsertLinkEvent(a as never, { ...ev, lat: null, lng: null, location: "Online" }, "SFO");
    expect(a.queries("events", "insert")[0].payload).toMatchObject({ lat: null, lng: null, city: "SFO" });
  });
});
