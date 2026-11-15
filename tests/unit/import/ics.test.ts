import { describe, expect, it, vi } from "vitest";
import { parseIcs } from "@/lib/import/ics";
import { days, ics, NEW_YORK_TZ } from "../../support/ics";

const NOW = new Date("2026-11-15T12:00:00Z");
const win = { from: new Date("2026-11-15T00:00:00Z"), to: new Date("2027-02-15T00:00:00Z") };
const at = (iso: string) => new Date(iso);

describe("parseIcs: single events", () => {
  it("normalizes a full VEVENT", () => {
    const [e] = parseIcs(
      ics([{
        uid: "evt-1@lu.ma", start: at("2026-11-20T23:30:00Z"), end: at("2026-11-21T01:30:00Z"), summary: "  GT Mixer  ", description: "Come hang",
        location: " Ponce City Market, Atlanta ", url: "https://lu.ma/mixer", geo: [33.772, -84.366], attach: ["https://cdn.lu.ma/cover.png"],
      }]),
      win,
    );
    expect(e).toEqual({
      uid: "evt-1@lu.ma", title: "GT Mixer", description: "Come hang", startsAt: "2026-11-20T23:30:00.000Z", endsAt: "2026-11-21T01:30:00.000Z",
      location: "Ponce City Market, Atlanta", url: "https://lu.ma/mixer", coverUrl: "https://cdn.lu.ma/cover.png", lat: 33.772, lng: -84.366,
    });
  });

  it("fills the gaps: untitled, no URL, no coordinates, no cover", () => {
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z") }]), win);
    expect(e).toMatchObject({ title: "Untitled event", description: "", location: "", url: null, coverUrl: null, lat: null, lng: null });
  });

  it("takes the first link in the description when there's no URL property", () => {
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), description: "RSVP at https://partiful.com/e/abc, or https://other.example" }]), win);
    expect(e.url).toBe("https://partiful.com/e/abc");
  });

  it.each([
    ["(https://lu.ma/x).", "https://lu.ma/x"],
    ["Link: https://lu.ma/x!", "https://lu.ma/x"],
    ["https://example.com/path?a=1&b=2", "https://example.com/path?a=1&b=2"],
    ["https://en.wikipedia.org/wiki/Tech_(Atlanta)", "https://en.wikipedia.org/wiki/Tech_(Atlanta)"],
  ])("strips sentence punctuation from a description link: %s", (description, url) => {
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), description }]), win);
    expect(e.url).toBe(url);
  });

  it("prefers the URL property over links in the description", () => {
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), url: "https://lu.ma/x", description: "see https://other.example" }]), win);
    expect(e.url).toBe("https://lu.ma/x");
  });

  it("cuts long descriptions to 4000 characters", () => {
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), description: "a".repeat(5000) }]), win);
    expect(e.description).toHaveLength(4000);
  });

  it("only uses image attachments as the cover", () => {
    const attach = ["https://x.example/agenda.pdf", "https://x.example/cover.JPEG?w=800"];
    const [e] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), attach }]), win);
    expect(e.coverUrl).toBe("https://x.example/cover.JPEG?w=800");
    const [f] = parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), attach: ["https://x.example/agenda.pdf"] }]), win);
    expect(f.coverUrl).toBeNull();
  });

  it.each(["CANCELLED", "cancelled"])("skips STATUS:%s", (status) => {
    expect(parseIcs(ics([{ uid: "u", start: at("2026-11-20T23:30:00Z"), status }]), win)).toEqual([]);
  });

  it("keeps tentative and confirmed events", () => {
    const evs = ["TENTATIVE", "CONFIRMED"].map((status, i) => ({ uid: `u${i}`, start: at("2026-11-20T23:30:00Z"), status }));
    expect(parseIcs(ics(evs), win)).toHaveLength(2);
  });

  it("resolves TZID times through the feed's VTIMEZONE (DST aware)", () => {
    const evs = [
      { uid: "winter", start: "20261120T183000", tzid: "America/New_York" },
      { uid: "summer", start: "20260701T090000", tzid: "America/New_York" },
    ];
    const out = parseIcs(ics(evs, { timezones: [NEW_YORK_TZ] }), { from: at("2026-01-01T00:00:00Z"), to: at("2027-01-01T00:00:00Z") });
    expect(Object.fromEntries(out.map((e) => [e.uid, e.startsAt]))).toEqual({ winter: "2026-11-20T23:30:00.000Z", summer: "2026-07-01T13:00:00.000Z" });
  });

  it("returns [] for an empty calendar and throws on garbage", () => {
    expect(parseIcs(ics([]), win)).toEqual([]);
    expect(() => parseIcs("<html>not a calendar</html>", win)).toThrow();
  });
});

describe("parseIcs: the window", () => {
  it("includes events starting exactly at the edges and drops ones outside", () => {
    const evs = [
      { uid: "before", start: at("2026-11-14T23:59:59Z") },
      { uid: "from", start: win.from },
      { uid: "to", start: win.to },
      { uid: "after", start: at("2027-02-15T00:00:01Z") },
    ];
    expect(parseIcs(ics(evs), win).map((e) => e.uid)).toEqual(["from", "to"]);
  });

  it("defaults to the last hour through the next 90 days", () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const now = NOW.getTime();
    const evs = [
      { uid: "2h-ago", start: new Date(now - 2 * 3600e3) },
      { uid: "30m-ago", start: new Date(now - 30 * 60e3) },
      { uid: "89d", start: days(89, now) },
      { uid: "91d", start: days(91, now) },
    ];
    expect(parseIcs(ics(evs)).map((e) => e.uid)).toEqual(["30m-ago", "89d"]);
  });
});

describe("parseIcs: recurring events", () => {
  const weekly = (o: Partial<Parameters<typeof ics>[0][number]> = {}) => ({
    uid: "run@club", start: at("2026-11-21T13:00:00Z"), end: at("2026-11-21T14:00:00Z"), summary: "Saturday run", rrule: "FREQ=WEEKLY", ...o,
  });

  it("expands occurrences inside the window with uid#start ids", () => {
    const out = parseIcs(ics([weekly({ rrule: "FREQ=WEEKLY;COUNT=3" })]), win);
    expect(out.map((e) => [e.uid, e.startsAt, e.endsAt])).toEqual([
      ["run@club#2026-11-21T13:00:00.000Z", "2026-11-21T13:00:00.000Z", "2026-11-21T14:00:00.000Z"],
      ["run@club#2026-11-28T13:00:00.000Z", "2026-11-28T13:00:00.000Z", "2026-11-28T14:00:00.000Z"],
      ["run@club#2026-12-05T13:00:00.000Z", "2026-12-05T13:00:00.000Z", "2026-12-05T14:00:00.000Z"],
    ]);
  });

  it("caps an endless series at 26 occurrences", () => {
    const out = parseIcs(ics([weekly({ rrule: "FREQ=DAILY" })]), { from: win.from, to: at("2028-01-01T00:00:00Z") });
    expect(out).toHaveLength(26);
  });

  it("skips past occurrences of a series that started long ago without spending the cap", () => {
    const out = parseIcs(ics([weekly({ start: at("2020-01-04T13:00:00Z"), end: at("2020-01-04T14:00:00Z") })]), win);
    expect(out[0].startsAt).toBe("2026-11-21T13:00:00.000Z");
    expect(out.length).toBeGreaterThan(10);
    expect(out.every((e) => e.startsAt >= win.from.toISOString() && e.startsAt <= win.to.toISOString())).toBe(true);
  });

  it("stops at UNTIL", () => {
    const out = parseIcs(ics([weekly({ rrule: "FREQ=WEEKLY;UNTIL=20261205T000000Z" })]), win);
    expect(out).toHaveLength(2);
  });

  it("honors EXDATE", () => {
    const out = parseIcs(ics([weekly({ rrule: "FREQ=WEEKLY;COUNT=3", exdate: [at("2026-11-28T13:00:00Z")] })]), win);
    expect(out.map((e) => e.startsAt)).toEqual(["2026-11-21T13:00:00.000Z", "2026-12-05T13:00:00.000Z"]);
  });

  it("applies RECURRENCE-ID overrides but keeps the occurrence's stable id", () => {
    const master = weekly({ rrule: "FREQ=WEEKLY;COUNT=3", location: "Piedmont Park" });
    const moved = {
      uid: "run@club", recurrenceId: at("2026-11-28T13:00:00Z"), start: at("2026-11-29T15:00:00Z"), end: at("2026-11-29T16:00:00Z"),
      summary: "Sunday run (moved)", location: "Beltline",
    };
    const out = parseIcs(ics([master, moved]), win);
    expect(out).toHaveLength(3);
    expect(out[1]).toMatchObject({
      uid: "run@club#2026-11-28T13:00:00.000Z", startsAt: "2026-11-29T15:00:00.000Z", endsAt: "2026-11-29T16:00:00.000Z",
      title: "Sunday run (moved)", location: "Beltline",
    });
    expect(out[0]).toMatchObject({ title: "Saturday run", location: "Piedmont Park" });
  });

  it("drops a cancelled series entirely", () => {
    expect(parseIcs(ics([weekly({ status: "CANCELLED" })]), win)).toEqual([]);
  });

  it("ignores an override whose master isn't in the feed", () => {
    const orphan = { uid: "ghost", recurrenceId: at("2026-11-28T13:00:00Z"), start: at("2026-11-29T15:00:00Z"), summary: "orphan" };
    expect(parseIcs(ics([orphan]), win)).toEqual([]);
  });
});

describe("parseIcs: hostile recurrence", () => {
  it("returns quickly for a SECONDLY rule that starts years before the window", () => {
    const text = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//t//EN", "BEGIN:VEVENT", "UID:dos", "SUMMARY:x",
      "DTSTART:20200101T000000Z", "RRULE:FREQ=SECONDLY", "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const t = Date.now();
    parseIcs(text, win);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
