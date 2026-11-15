import { describe, expect, it, vi } from "vitest";
import { addDays, ago, atLocal, formatCadence, formatClock, formatWhen, localYmd, weekdayOf, WEEKDAYS } from "@/lib/time";

describe("atLocal", () => {
  it.each([
    ["2026-11-20", "18:30", "America/New_York", "2026-11-20T23:30:00.000Z"],
    ["2026-07-01", "09:00", "America/Los_Angeles", "2026-07-01T16:00:00.000Z"],
    ["2026-01-15", "00:00", "America/Chicago", "2026-01-15T06:00:00.000Z"],
    ["2026-12-31", "23:59", "America/Denver", "2027-01-01T06:59:00.000Z"],
    ["2026-06-01", "12:00", "UTC", "2026-06-01T12:00:00.000Z"],
    ["2026-06-01", "09:00", "Asia/Kolkata", "2026-06-01T03:30:00.000Z"],
    ["2026-06-01", "09:00", "Pacific/Auckland", "2026-05-31T21:00:00.000Z"],
  ])("%s %s in %s -> %s", (ymd, hm, tz, iso) => {
    expect(atLocal(ymd, hm, tz).toISOString()).toBe(iso);
  });

  it("uses the offset on that date, not today's, on both sides of the DST switches", () => {
    expect(atLocal("2026-03-07", "09:00", "America/New_York").toISOString()).toBe("2026-03-07T14:00:00.000Z");
    expect(atLocal("2026-03-09", "09:00", "America/New_York").toISOString()).toBe("2026-03-09T13:00:00.000Z");
    expect(atLocal("2026-10-31", "09:00", "America/New_York").toISOString()).toBe("2026-10-31T13:00:00.000Z");
    expect(atLocal("2026-11-02", "09:00", "America/New_York").toISOString()).toBe("2026-11-02T14:00:00.000Z");
  });

  it("resolves the repeated fall-back hour to its first occurrence", () => {
    expect(atLocal("2026-11-01", "01:30", "America/New_York").toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("lands within an hour of a wall time that doesn't exist (spring-forward gap)", () => {
    const t = atLocal("2026-03-08", "02:30", "America/New_York");
    expect(localYmd(t, "America/New_York")).toBe("2026-03-08");
    expect(Math.abs(t.getTime() - Date.parse("2026-03-08T07:00:00Z"))).toBeLessThanOrEqual(3600e3);
  });

  it("round-trips with formatClock and localYmd for every half hour of a day in several zones", () => {
    for (const tz of ["America/New_York", "America/Los_Angeles", "America/Toronto", "America/Vancouver"]) {
      for (let k = 0; k < 48; k++) {
        const hm = `${String(Math.floor(k / 2)).padStart(2, "0")}:${k % 2 ? "30" : "00"}`;
        const t = atLocal("2026-11-20", hm, tz);
        expect(localYmd(t, tz)).toBe("2026-11-20");
        expect(formatClock(t, tz)).toBe(formatCadence(5, hm).slice(4));
      }
    }
  });
});

describe("localYmd / addDays / weekdayOf", () => {
  it("reads the date in the zone, not in UTC", () => {
    const lateFriday = new Date("2026-11-21T03:00:00Z");
    expect(localYmd(lateFriday, "America/New_York")).toBe("2026-11-20");
    expect(localYmd(lateFriday, "UTC")).toBe("2026-11-21");
    expect(localYmd(lateFriday, "Asia/Tokyo")).toBe("2026-11-21");
  });

  it.each([
    ["2026-11-20", 1, "2026-11-21"], ["2026-11-30", 1, "2026-12-01"], ["2026-12-31", 1, "2027-01-01"], ["2028-02-28", 1, "2028-02-29"],
    ["2027-02-28", 1, "2027-03-01"], ["2026-03-01", -1, "2026-02-28"], ["2026-11-20", 0, "2026-11-20"], ["2026-11-20", 56, "2027-01-15"],
    ["2026-03-07", 1, "2026-03-08"],
  ])("addDays(%s, %i) = %s", (ymd, n, out) => {
    expect(addDays(ymd, n)).toBe(out);
  });

  it.each([["2026-11-15", 0], ["2026-11-20", 5], ["2026-11-21", 6], ["2027-01-01", 5], ["2028-02-29", 2]])("weekdayOf(%s) = %i", (ymd, d) => {
    expect(weekdayOf(ymd)).toBe(d);
  });

  it("WEEKDAYS starts on Sunday", () => {
    expect(WEEKDAYS).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  });
});

describe("formatting", () => {
  it("formatWhen shows the event's local day and time", () => {
    expect(formatWhen("2026-11-20T23:30:00Z", "America/New_York")).toBe("Fri Nov 20 · 6:30 PM");
    expect(formatWhen("2026-11-20T23:30:00Z", "America/Los_Angeles")).toBe("Fri Nov 20 · 3:30 PM");
    expect(formatWhen("2026-11-21T13:00:00Z", "America/New_York")).toBe("Sat Nov 21 · 8 AM");
  });

  it("formatWhen defaults to Atlanta time", () => {
    expect(formatWhen("2026-11-21T03:00:00Z")).toBe("Fri Nov 20 · 10 PM");
  });

  it("formatClock drops :00 only for on-the-hour times", () => {
    const at = (iso: string) => formatClock(new Date(iso), "UTC");
    expect(at("2026-11-20T10:00:00Z")).toBe("10 AM");
    expect(at("2026-11-20T10:05:00Z")).toBe("10:05 AM");
    expect(at("2026-11-20T00:00:00Z")).toBe("12 AM");
    expect(at("2026-11-20T12:00:00Z")).toBe("12 PM");
  });

  it.each([
    [6, "08:00", "Sat 8 AM"], [2, "18:30", "Tue 6:30 PM"], [0, "12:00", "Sun 12 PM"], [3, "00:15", "Wed 12:15 AM"],
    [1, "12:30", "Mon 12:30 PM"], [4, "23:05", "Thu 11:05 PM"], [5, "00:00", "Fri 12 AM"], [6, "08:00:00", "Sat 8 AM"],
  ])("formatCadence(%i, %s) = %s", (wd, hm, out) => {
    expect(formatCadence(wd, hm)).toBe(out);
  });
});

describe("ago", () => {
  const NOW = Date.parse("2026-11-15T12:00:00Z");
  const before = (ms: number) => new Date(NOW - ms).toISOString();

  it.each([
    [0, "1m"], [10e3, "1m"], [-120e3, "1m"], [90e3, "2m"], [59 * 60e3, "59m"], [59.6 * 60e3, "1h"], [5 * 3600e3, "5h"],
    [23.4 * 3600e3, "23h"], [23.6 * 3600e3, "1d"], [3 * 864e5, "3d"], [400 * 864e5, "400d"],
  ])("%i ms ago -> %s", (ms, out) => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    expect(ago(before(ms))).toBe(out);
  });
});
