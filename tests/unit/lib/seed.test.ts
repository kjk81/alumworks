// The seed feeds demo mode and supabase/seed.sql, so its references must hold together.
import { describe, expect, it, vi } from "vitest";
import {
  ATTENDEES, CITIES, COLLEGES, DEMO_ME_PROFILE, demoSnapshot, eventStart, EVENTS, GROUP_MEMBERS, GROUP_MESSAGES, GROUPS, INTERESTS, PEOPLE, POSTS,
  SERIES, seriesOccurrences,
} from "@/lib/seed";
import { formatClock, localYmd, weekdayOf } from "@/lib/time";
import { OPEN_TO, OPP_TYPES, POST_KINDS, PROFILE_KINDS, slugify } from "@/lib/vocab";

const ids = <T extends { id: string }>(xs: T[]) => new Set(xs.map((x) => x.id));
const people = ids(PEOPLE);
const groups = ids(GROUPS);
const events = ids(EVENTS);
const cities = new Set(CITIES.map((c) => c.code));
const interests = new Set(INTERESTS.map((i) => i.slug));
const tzOf = (code: string) => CITIES.find((c) => c.code === code)!.tz;

describe("seed integrity", () => {
  it("ids are unique, and groups and events share one id space", () => {
    for (const xs of [PEOPLE, GROUPS, EVENTS, POSTS, SERIES]) expect(ids(xs as { id: string }[]).size).toBe(xs.length);
    expect([...groups].filter((g) => events.has(g))).toEqual([]);
  });

  it("vocabulary is valid", () => {
    expect(new Set(CITIES.map((c) => c.code)).size).toBe(CITIES.length);
    for (const c of CITIES) expect(() => new Intl.DateTimeFormat("en", { timeZone: c.tz })).not.toThrow();
    for (const i of INTERESTS) expect(slugify(i.label)).toBe(i.slug);
  });

  it("profiles reference real cities, colleges and interests and use known open_to slugs", () => {
    const colleges = new Set(COLLEGES.map((c) => c.code));
    for (const p of [...PEOPLE, DEMO_ME_PROFILE]) {
      expect(PROFILE_KINDS).toContain(p.kind);
      if (p.city) expect(cities).toContain(p.city);
      if (p.college) expect(colleges).toContain(p.college);
      for (const s of [...p.interests, ...p.down_for]) expect(interests).toContain(s);
      for (const s of p.open_to) expect(Object.keys(OPEN_TO)).toContain(s);
      expect(p.prompts.length).toBeLessThanOrEqual(3);
    }
  });

  it("students graduate in the future and alumni in the past", () => {
    for (const p of PEOPLE.filter((x) => x.kind === "student")) expect(p.grad_year).toBeGreaterThanOrEqual(2026);
    for (const p of PEOPLE.filter((x) => x.kind === "alumni")) expect(p.grad_year).toBeLessThan(2026);
  });

  it("group members, attendees and messages reference real rows, without duplicating owners or hosts", () => {
    for (const [g, p] of GROUP_MEMBERS) {
      expect(groups).toContain(g);
      expect(people).toContain(p);
      expect(GROUPS.find((x) => x.id === g)!.created_by).not.toBe(p);
    }
    for (const [e, p] of ATTENDEES) {
      expect(events).toContain(e);
      expect(people).toContain(p);
    }
    const members = (g: string) => [GROUPS.find((x) => x.id === g)!.created_by, ...GROUP_MEMBERS.filter(([x]) => x === g).map(([, p]) => p)];
    for (const [g, p] of GROUP_MESSAGES) expect(members(g)).toContain(p);
  });

  it("every series belongs to a group its host is in", () => {
    for (const s of SERIES) {
      const g = GROUPS.find((x) => x.id === s.group_id);
      expect(g, s.id).toBeDefined();
      const inGroup = g!.created_by === s.host_id || GROUP_MEMBERS.some(([gid, p]) => gid === g!.id && p === s.host_id);
      expect(inGroup, s.id).toBe(true);
      expect(s.weekday).toBeGreaterThanOrEqual(0);
      expect(s.weekday).toBeLessThanOrEqual(6);
      expect(s.start_time).toMatch(/^\d{2}:\d{2}$/);
    }
  });

  it("posts reference real authors, cities, events and vocab; opportunities have a type", () => {
    for (const p of POSTS) {
      expect(people).toContain(p.author_id);
      expect(POST_KINDS).toContain(p.kind);
      if (p.city) expect(cities).toContain(p.city);
      if (p.event_id) expect(events).toContain(p.event_id);
      if (p.group_id) expect(groups).toContain(p.group_id);
      if (p.kind === "opportunity") expect(OPP_TYPES).toContain(p.opp_type);
      if (p.activity) expect(interests).toContain(p.activity);
    }
  });

  it("only the official account posts announcements to everyone", () => {
    for (const p of POSTS.filter((x) => x.kind === "announcement")) expect(p.author_id === "ar" || p.city !== null || p.audience !== "all").toBe(true);
  });

  it("pins sit near their city", () => {
    for (const x of [...GROUPS, ...EVENTS]) {
      const c = CITIES.find((k) => k.code === x.city)!;
      expect(Math.abs(x.lat - c.lat)).toBeLessThanOrEqual(0.22001);
      expect(Math.abs(x.lng - c.lon)).toBeLessThanOrEqual(0.32001);
    }
  });
});

describe("relative times", () => {
  const NOW = new Date("2026-11-15T17:00:00Z"); // Sunday, noon in Atlanta

  it("eventStart is `day` days from today at the local time in the event's city", () => {
    for (const e of EVENTS) {
      const t = eventStart(e, NOW);
      const tz = tzOf(e.city);
      expect(formatClock(t, tz)).toBe(formatClock(new Date(`2000-01-01T${e.time}:00Z`), "UTC"));
      const days = (Date.parse(localYmd(t, tz)) - Date.parse(localYmd(NOW, tz))) / 864e5;
      expect(days, e.id).toBe(e.day);
    }
  });

  it("seriesOccurrences returns weekly future meetups on the series weekday", () => {
    for (const s of SERIES) {
      const tz = tzOf(GROUPS.find((g) => g.id === s.group_id)!.city);
      const occ = seriesOccurrences(s, 8, NOW);
      expect(occ).toHaveLength(8);
      expect(occ[0].getTime()).toBeGreaterThanOrEqual(NOW.getTime());
      expect(occ[0].getTime() - NOW.getTime()).toBeLessThanOrEqual(7 * 864e5);
      for (const t of occ) expect(weekdayOf(localYmd(t, tz))).toBe(s.weekday);
      for (let k = 1; k < occ.length; k++) expect(localYmd(occ[k], tz)).not.toBe(localYmd(occ[k - 1], tz));
    }
  });

  it("a meetup later today is included; one earlier today rolls to next week", () => {
    const tennis = SERIES.find((s) => s.id === "s-tennis")!; // Sundays 9 AM Atlanta
    expect(seriesOccurrences(tennis, 1, new Date("2026-11-15T13:00:00Z"))[0].toISOString()).toBe("2026-11-15T14:00:00.000Z");
    expect(seriesOccurrences(tennis, 1, new Date("2026-11-15T14:00:01Z"))[0].toISOString()).toBe("2026-11-22T14:00:00.000Z");
  });

  it("keeps the local time across a DST change", () => {
    const tennis = SERIES.find((s) => s.id === "s-tennis")!;
    const occ = seriesOccurrences(tennis, 3, new Date("2026-10-20T12:00:00Z"));
    expect(occ.map((t) => formatClock(t, "America/New_York"))).toEqual(["9 AM", "9 AM", "9 AM"]);
    expect(occ.map((t) => t.toISOString().slice(0, 13))).toEqual(["2026-10-25T13", "2026-11-01T14", "2026-11-08T14"]);
  });
});

describe("demoSnapshot", () => {
  it("has the documented shape", () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-15T17:00:00Z"), toFake: ["Date"] });
    const snap = demoSnapshot();
    expect(snap.mode).toBe("demo");
    expect(snap.joined).toEqual(["i3"]);
    expect(snap.me).toMatchObject({ role_kind: "student", stu: true });
    expect(snap.people).toHaveLength(PEOPLE.length);
    expect(snap.posts).toHaveLength(POSTS.length);
    const evs = snap.items.filter((i) => i.kind === "event");
    expect(evs).toHaveLength(EVENTS.length + SERIES.length * 2);
    expect(snap.items.filter((i) => i.kind === "group")).toHaveLength(GROUPS.length);
    expect(snap.items.filter((i) => i.kind === "job")).toHaveLength(POSTS.filter((p) => p.kind === "opportunity" && p.city).length);
    for (const i of snap.items) expect(Number.isFinite(i.lat) && Number.isFinite(i.lng)).toBe(true);
    expect(snap.cities.map((c) => c.code)).toEqual(CITIES.map((c) => c.code));
  });

  it("orders posts newest first", () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-15T17:00:00Z"), toFake: ["Date"] });
    const hours = [...POSTS].sort((a, b) => a.hoursAgo - b.hoursAgo).map((p) => p.id);
    expect(demoSnapshot().posts.map((p) => p.id)).toEqual(hours);
  });

  it("fills the group chat with the seeded messages", () => {
    const t = demoSnapshot().threads.find((x) => x.id === "tg-i3")!;
    expect(t.msgs).toEqual(GROUP_MESSAGES.filter(([g]) => g === "i3").map(([, who, body]) => ({ f: "them", who: PEOPLE.find((p) => p.id === who)!.first_name, t: body })));
  });
});
