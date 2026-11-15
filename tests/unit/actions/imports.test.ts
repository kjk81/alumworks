import { describe, expect, it } from "vitest";
import { addCalendar, importEventLink } from "@/app/actions/imports";
import { filterValue, ok, type Query } from "../../support/fake-supabase";
import { page, ldEvent } from "../../support/html";
import { days, ics } from "../../support/ics";
import { stubFetch } from "../../support/net";
import { asPersona } from "../../support/personas";

const calendarRow = (q: Query) => {
  const p = q.payload as { url: string; city: string | null; group_id: string | null };
  return q.action === "insert" ? ok({ id: "cal1", url: p.url, city: p.city, group_id: p.group_id }) : undefined;
};

describe("addCalendar", () => {
  it("rewrites webcal: to https:, trims, detects the source and passes options", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("external_calendars", calendarRow);
    const url = "https://calendar.google.com/calendar/ical/x/public/basic.ics";
    stubFetch({ [url]: { body: ics([]) } });
    const res = await addCalendar(`  webcal://calendar.google.com/calendar/ical/x/public/basic.ics `, { name: "GT ATL", city: "ATL", groupId: "i3" });
    expect(res.ok).toBe(true);
    expect(sb.queries("external_calendars", "insert")[0].payload).toMatchObject({ url, source: "google", name: "GT ATL", city: "ATL", group_id: "i3" });
  });

  it("syncs right away with the service-role client and reports counts", async () => {
    const { sb, admin } = asPersona("alumni");
    sb.onTable("external_calendars", calendarRow);
    const url = "https://example.com/cal.ics";
    stubFetch({ [url]: { body: ics([{ uid: "a", start: days(2), summary: "Meetup", geo: [33.7, -84.4] }]) } });
    expect(await addCalendar(url)).toEqual({ ok: true, data: { id: "cal1", imported: 1, cancelled: 0 } });
    expect(admin.queries("events", "upsert")).toHaveLength(1);
    expect(sb.queries("events")).toHaveLength(0);
  });

  it("keeps the calendar but reports a failed first sync", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("external_calendars", calendarRow);
    stubFetch({ "https://example.com/cal.ics": { status: 500 } });
    expect(await addCalendar("https://example.com/cal.ics")).toEqual({ ok: false, error: "Saved, but the first sync failed: Could not open that link (500)" });
  });

  it("rejects a malformed URL before saving anything", async () => {
    const { sb } = asPersona("alumni");
    const res = await addCalendar("not a url");
    expect(res.ok).toBe(false);
    expect(sb.queries("external_calendars")).toHaveLength(0);
  });
});

describe("importEventLink", () => {
  const LINK = "https://lu.ma/robotics";

  function world(html: string, profileCity: string | null = "ATL") {
    const w = asPersona("student");
    stubFetch({ [LINK]: { body: html } });
    w.sb.onTable("profiles", ok({ city: profileCity })).onRpc("rsvp", ok("going"));
    w.admin.onTable("events", (q) => (q.action === "insert" ? ok({ id: "ev1" }) : ok(null)));
    return w;
  }

  it("imports the page, upserts with the service role, and RSVPs going", async () => {
    const { sb, admin } = world(page({ jsonLd: [ldEvent()] }));
    expect(await importEventLink(LINK)).toEqual({ ok: true, data: "ev1" });
    expect(admin.queries("events", "insert")[0].payload).toMatchObject({ title: "Robotics Night", starts_at: "2026-12-02T00:00:00.000Z", source: "link", external_url: LINK, city: "ATL" });
    expect(sb.rpcCalls("rsvp")[0].args).toEqual({ p_event: "ev1", p_status: "going" });
  });

  it("asks for a start time when the page has none", async () => {
    const { admin } = world(page({ og: { "og:title": "Party" } }));
    expect(await importEventLink(LINK)).toEqual({ ok: false, error: "That page doesn't say when the event starts. Add a start time." });
    expect(admin.log).toHaveLength(0);
  });

  it("asks for a title when the page has none", async () => {
    world(page({ og: { "event:start_time": "2026-12-01T19:00:00Z" } }));
    expect(await importEventLink(LINK)).toEqual({ ok: false, error: "That page doesn't have a title. Add one." });
  });

  it("lets overrides fill and beat what the page says", async () => {
    const { admin } = world(page({ og: { "og:title": "Page title" } }), null);
    await importEventLink(LINK, { startsAt: "2026-12-05T18:00:00.000Z", title: "My title", city: "SFO" });
    expect(admin.queries("events", "insert")[0].payload).toMatchObject({ title: "My title", starts_at: "2026-12-05T18:00:00.000Z", city: "SFO" });
  });

  it("falls back to the caller's city for placement", async () => {
    const { sb, admin } = world(page({ jsonLd: [ldEvent()] }), "NYC");
    await importEventLink(LINK);
    expect(filterValue(sb.queries("profiles")[0], "eq", "id")).toBe("p-stu");
    expect(admin.queries("events", "insert")[0].payload).toMatchObject({ city: "NYC", lat: null, lng: null });
  });

  it("updates the existing imported row for the same link instead of duplicating it", async () => {
    const { admin } = world(page({ jsonLd: [ldEvent()] }));
    admin.onTable("events", (q) => (q.action === "select" ? ok({ id: "ev-old" }) : undefined));
    expect(await importEventLink(LINK)).toEqual({ ok: true, data: "ev-old" });
    expect(admin.queries("events", "insert")).toHaveLength(0);
    expect(filterValue(admin.queries("events", "update")[0], "eq", "id")).toBe("ev-old");
  });

  it("never lets a later importer's overrides rename or reschedule an existing event", async () => {
    const { admin } = world(page({ jsonLd: [ldEvent()] }));
    admin.onTable("events", (q) => (q.action === "select" ? ok({ id: "ev-old" }) : undefined));
    await importEventLink(LINK, { title: "Vandalized", startsAt: "2030-01-01T00:00:00.000Z", city: "SFO" });
    const update = admin.queries("events", "update")[0].payload as Record<string, unknown>;
    expect(update).toMatchObject({ title: "Robotics Night", starts_at: "2026-12-02T00:00:00.000Z" });
    expect(update).not.toHaveProperty("city");
  });

  it("leaves an existing event alone when the page itself says nothing", async () => {
    const { admin } = world(page({}));
    admin.onTable("events", (q) => (q.action === "select" ? ok({ id: "ev-old" }) : undefined));
    expect(await importEventLink(LINK, { title: "Mine", startsAt: "2030-01-01T00:00:00.000Z" })).toEqual({ ok: true, data: "ev-old" });
    expect(admin.queries("events", "update")).toHaveLength(0);
  });

  it.each(["http://lu.ma/robotics", "javascript:alert(1)"])("refuses non-https link %s without fetching", async (url) => {
    const { admin } = asPersona("student");
    const { calls } = stubFetch({});
    expect(await importEventLink(url)).toEqual({ ok: false, error: "Use an https:// link." });
    expect(calls).toHaveLength(0);
    expect(admin.log).toHaveLength(0);
  });

  it("refuses a link that redirects to plain http", async () => {
    asPersona("student");
    stubFetch({ [LINK]: { redirect: "http://lu.ma/robotics" }, "http://lu.ma/robotics": { body: page({ jsonLd: [ldEvent()] }) } });
    expect(await importEventLink(LINK)).toEqual({ ok: false, error: "Use an https:// link." });
  });

  it("refuses private addresses", async () => {
    asPersona("student");
    expect(await importEventLink("https://127.0.0.1/admin")).toEqual({ ok: false, error: "That address is not allowed" });
  });

  it("surfaces the RSVP error (e.g. a cancelled event)", async () => {
    const { sb } = world(page({ jsonLd: [ldEvent()] }));
    sb.failRpc("rsvp", "This event was cancelled");
    expect(await importEventLink(LINK)).toEqual({ ok: false, error: "This event was cancelled" });
  });
});
