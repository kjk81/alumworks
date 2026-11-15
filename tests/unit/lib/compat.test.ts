import { describe, expect, it, vi } from "vitest";
import { audienceLabel, oppLabel, parseAudience, toEventItem, toGroupItem, toJobItem, toNotif, toPerson, toPost } from "@/lib/compat";
import { CITIES } from "@/lib/seed";
import { AUDIENCES, OPP_TYPES, slugify, unslug } from "@/lib/vocab";
import { ATL, cityMap, eventRow, groupRow, notificationRow, postRow, profileRow, SFO } from "../../support/builders";

const LABELS = new Map([["board-games", "Board games"], ["running", "Running"], ["mentoring", "Mentoring"]]);
const CITY = cityMap(ATL, SFO);

describe("vocab", () => {
  it.each([
    ["Board games", "board-games"], ["  C++ & Rust! ", "c-rust"], ["Game Day", "game-day"], ["co-op", "co-op"], ["---", ""], ["A1  B2", "a1-b2"],
    ["Café crawl", "caf-crawl"], ["", ""],
  ])("slugify(%j) = %j", (s, out) => {
    expect(slugify(s)).toBe(out);
  });

  it("slugify output always matches the interests.slug check (or is empty)", () => {
    for (const s of ["Board games", "  x  ", "a--b", "-a-", "Ünïcode", "123", "a_b"]) {
      const out = slugify(s);
      expect(out === "" || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(out)).toBe(true);
    }
  });

  it("unslug capitalizes the first word only", () => {
    expect(unslug("board-games")).toBe("Board games");
    expect(unslug("full-time")).toBe("Full time");
    expect(unslug("")).toBe("");
  });
});

describe("audience labels", () => {
  it("labels with and without a city", () => {
    expect(AUDIENCES.map((a) => audienceLabel(a))).toEqual(["Everyone", "Students only", "Alumni only"]);
    expect(audienceLabel("alumni", "Atlanta")).toBe("Alumni in Atlanta");
    expect(audienceLabel("all", "Atlanta")).toBe("Everyone in Atlanta");
    expect(audienceLabel("student", "Bay Area")).toBe("Students in Bay Area");
  });

  it("parseAudience inverts audienceLabel for every audience and every seed city (including names with commas)", () => {
    for (const audience of AUDIENCES) {
      expect(parseAudience(audienceLabel(audience), CITIES)).toEqual({ audience, city: null });
      for (const c of CITIES) expect(parseAudience(audienceLabel(audience, c.name), CITIES)).toEqual({ audience, city: c.code });
    }
  });

  it("an unknown city gives city null; unknown wording means everyone", () => {
    expect(parseAudience("Alumni in Atlantis", CITIES)).toEqual({ audience: "alumni", city: null });
    expect(parseAudience("whatever", CITIES)).toEqual({ audience: "all", city: null });
  });

  it("oppLabel capitalizes", () => {
    expect(OPP_TYPES.map(oppLabel)).toContain("Full-time");
    expect(oppLabel("co-op")).toBe("Co-op");
  });
});

describe("toPerson", () => {
  it("maps slugs to labels, falling back to unslug", () => {
    const p = toPerson(profileRow({ interests: ["board-games", "street-food"], open_to: ["mentoring", "co-op", "side-projects"] }), LABELS);
    expect(p.int).toEqual(["Board games", "Street food"]);
    expect(p.open).toEqual(["Mentoring", "Co-op", "Side projects"]);
  });

  it.each([
    [{ job_title: "SWE", headline: "Builder" }, "SWE"],
    [{ job_title: "", headline: "Builder" }, "Builder"],
    [{ kind: "student" as const }, "Student"],
    [{ kind: "official" as const }, "Official account"],
    [{ kind: "alumni" as const }, ""],
  ])("role fallback %j -> %j", (o, role) => {
    expect(toPerson(profileRow(o), LABELS).role).toBe(role);
  });

  it("students without a company are at Georgia Tech; alumni without one have none", () => {
    expect(toPerson(profileRow({ kind: "student" }), LABELS).co).toBe("Georgia Tech");
    expect(toPerson(profileRow({ kind: "student", company: "NASA" }), LABELS).co).toBe("NASA");
    expect(toPerson(profileRow({ kind: "alumni" }), LABELS).co).toBe("");
  });

  it("uses the generated name, else first + last; reads the first prompt; defaults availability", () => {
    expect(toPerson(profileRow({ name: "Dr. Riley Chen" }), LABELS).name).toBe("Dr. Riley Chen");
    const row = profileRow({ first_name: "Cher", last_name: "", prompts: [{ q: "Q1", a: "A1" }, { q: "Q2", a: "A2" }] });
    const p = toPerson({ ...row, name: undefined, availability: undefined }, LABELS);
    expect(p).toMatchObject({ name: "Cher", q: "Q1", a: "A1", avail: [], stu: false, official: false });
    expect(toPerson(profileRow({ city: null }), LABELS)).toMatchObject({ city: "", q: "", a: "" });
  });
});

describe("map items", () => {
  it("events use their own coordinates, else the city center; null when neither is known", () => {
    expect(toEventItem(eventRow({ lat: 1, lng: 2 }), CITY, LABELS)).toMatchObject({ lat: 1, lng: 2, kind: "event" });
    expect(toEventItem(eventRow({ lat: null, lng: null }), CITY, LABELS)).toMatchObject({ lat: ATL.lat, lng: ATL.lon });
    expect(toEventItem(eventRow({ lat: null, lng: null, city: "XXX" }), CITY, LABELS)).toBeNull();
    expect(toEventItem(eventRow({ lat: null, lng: null, city: null }), CITY, LABELS)).toBeNull();
  });

  it("events are shown in their city's time zone", () => {
    const e = eventRow({ starts_at: "2026-11-20T23:30:00.000Z" });
    expect(toEventItem({ ...e, city: "ATL" }, CITY, LABELS)?.when).toBe("Fri Nov 20 · 6:30 PM");
    expect(toEventItem({ ...e, city: "SFO" }, CITY, LABELS)?.when).toBe("Fri Nov 20 · 3:30 PM");
  });

  it("event tag is the lowercased label of the first tag; host becomes `by`", () => {
    const it = toEventItem(eventRow({ tags: ["board-games", "running"], host_id: null, going_count: 7 }), CITY, LABELS)!;
    expect(it).toMatchObject({ tag: "board games", n: 7, by: undefined });
    expect(toEventItem(eventRow({ tags: [] }), CITY, LABELS)?.tag).toBe("");
  });

  it("groups show member count and cadence, tagged by topic then first tag", () => {
    expect(toGroupItem(groupRow({ member_count: 14 }), CITY, LABELS)?.when).toBe("14 members");
    expect(toGroupItem(groupRow({ member_count: 14 }), CITY, LABELS, { weekday: 6, start_time: "08:00:00" })?.when).toBe("14 members · Sat 8 AM");
    expect(toGroupItem(groupRow({ topic: null, tags: ["board-games"] }), CITY, LABELS)?.tag).toBe("board games");
    expect(toGroupItem(groupRow({ lat: null, lng: null, city: null }), CITY, LABELS)).toBeNull();
  });

  it("only opportunities in a known city become job pins", () => {
    expect(toJobItem(postRow({ kind: "discussion", city: "ATL" }), CITY)).toBeNull();
    expect(toJobItem(postRow({ kind: "opportunity", opp_type: "internship", city: null }), CITY)).toBeNull();
    expect(toJobItem(postRow({ kind: "opportunity", opp_type: "internship", city: "XXX" }), CITY)).toBeNull();
  });

  it("job pins jitter deterministically within ~0.16 degrees of the city", () => {
    const pins = ["j0", "j1", "j2", "abc", "a-very-long-post-id-0001"].map((id) =>
      toJobItem(postRow({ id, kind: "opportunity", opp_type: "internship", city: "ATL" }), CITY)!,
    );
    for (const p of pins) {
      expect(Math.abs(p.lat - ATL.lat)).toBeLessThanOrEqual(0.12001);
      expect(Math.abs(p.lng - ATL.lon)).toBeLessThanOrEqual(0.16001);
    }
    expect(toJobItem(postRow({ id: "j0", kind: "opportunity", opp_type: "internship", city: "ATL" }), CITY)).toEqual(pins[0]);
    expect(new Set(pins.map((p) => `${p.lat},${p.lng}`)).size).toBeGreaterThan(1);
  });

  it("job pin title, subtitle and tag", () => {
    const base = { kind: "opportunity" as const, city: "ATL", opp_type: "full-time" as const, interested_count: 9 };
    expect(toJobItem(postRow({ ...base, title: "Backend Engineer", company: "Brightloop", location_text: "Remote" }), CITY)).toMatchObject({
      title: "Backend Engineer · Brightloop", when: "Full-time · Remote", tag: "full-time", n: 9,
    });
    expect(toJobItem(postRow({ ...base, title: "Brightloop is hiring", company: "Brightloop" }), CITY)?.title).toBe("Brightloop is hiring");
    expect(toJobItem(postRow({ ...base, title: "Engineer", company: null, location_text: null }), CITY)).toMatchObject({ title: "Engineer", when: "Full-time" });
  });
});

describe("toPost / toNotif", () => {
  it.each([["announcement", "announce"], ["opportunity", "job"], ["discussion", "talk"], ["lfg", "group"]] as const)("kind %s -> %s", (kind, ui) => {
    expect(toPost(postRow({ kind, opp_type: kind === "opportunity" ? "internship" : null }), CITY).kind).toBe(ui);
  });

  it("maps audience, counts and the linked item", () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-15T14:00:00Z"), toFake: ["Date"] });
    const p = toPost(postRow({ audience: "alumni", city: "ATL", like_count: 3, comment_count: 0, event_id: "e1", group_id: "g1" }), CITY);
    expect(p).toMatchObject({ aud: "Alumni in Atlanta", likes: 3, replies: undefined, item: "e1", time: "2h", loc: undefined, co: undefined, jt: undefined });
    expect(toPost(postRow({ comment_count: 4, group_id: "g1" }), CITY)).toMatchObject({ replies: 4, item: "g1", aud: "Everyone" });
  });

  it("opportunities carry location (falling back to the city name), company and type", () => {
    const opp = { kind: "opportunity" as const, opp_type: "co-op" as const, title: "Co-op", company: "Orbital", city: "SFO" };
    expect(toPost(postRow({ ...opp, location_text: "Denver" }), CITY)).toMatchObject({ title: "Co-op · Orbital", loc: "Denver", co: "Orbital", jt: "Co-op" });
    expect(toPost(postRow({ ...opp, location_text: null }), CITY).loc).toBe("Bay Area");
  });

  it("toNotif", () => {
    expect(toNotif(notificationRow({ id: 42, title: "T", body: "B", is_new: false, icon: "cal", event_id: "e1", group_id: "g1", link: "/feed", thread_id: "t1" }))).toEqual({
      id: "42", t: "T", s: "B", new: false, ic: "cal", th: "t1", ref: "e1", go: "/feed",
    });
    expect(toNotif(notificationRow({ group_id: "g1" }))).toMatchObject({ ref: "g1", th: undefined, go: undefined });
  });
});
