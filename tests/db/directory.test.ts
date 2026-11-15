import { describe, expect, it } from "vitest";
import { type Actor, type Row, world } from "./support/actors";
import { setupDb } from "./support/db";

const h = setupDb();
const w = world(h);

const ATL = { p_near_lat: 33.75, p_near_lng: -84.39 };
const ids = (rows: Row[]) => rows.map((r) => r.id as string);
const search = (a: Actor, args: Row = {}) => a.rows("search_people", { p_lim: 100, ...args });

async function addUnclaimed(n: number, o: Row) {
  await w.admin.sql(
    `insert into public.profiles (kind, first_name, last_name, company)
     select 'alumni', 'Bulk', lpad(g::text, 4, '0'), $2 from generate_series(1, $1::int) g`,
    [n, o.company],
  );
}

describe("search_people filters", () => {
  type Case = { name: string; hit: () => Promise<Actor>; miss: () => Promise<Actor>; args: Row; every: (r: Row) => boolean };
  const cases: Case[] = [
    { name: "p_colleges (school)", hit: () => w.alumni({ college: "design" }), miss: () => w.alumni({ college: "computing" }), args: { p_colleges: ["design"] }, every: (r) => r.college === "design" },
    { name: "p_cities", hit: () => w.alumni({ city: "DEN" }), miss: () => w.alumni({ city: "BOS" }), args: { p_cities: ["DEN", "MIA"] }, every: (r) => ["DEN", "MIA"].includes(r.city) },
    {
      name: "p_companies (case-insensitive, whole name)",
      hit: () => w.alumni({ company: "Quuxly" }),
      miss: () => w.alumni({ company: "Quuxly Labs" }),
      args: { p_companies: ["QUUXLY"] },
      every: (r) => r.company.toLowerCase() === "quuxly",
    },
    {
      name: "p_majors (case-insensitive, whole name)",
      hit: () => w.alumni({ major: "Ocean Engineering" }),
      miss: () => w.alumni({ major: "Ocean Science" }),
      args: { p_majors: ["ocean engineering"] },
      every: (r) => r.major === "Ocean Engineering",
    },
    {
      name: "p_interests (any overlap)",
      hit: () => w.alumni({ interests: ["chess", "rowing"] }),
      miss: () => w.alumni({ interests: ["chess"] }),
      args: { p_interests: ["rowing", "soccer"] },
      every: (r) => r.interests.some((i: string) => ["rowing", "soccer"].includes(i)),
    },
    {
      name: "p_open_to",
      hit: () => w.alumni({ open_to: ["investing", "coffee"] }),
      miss: () => w.alumni({ open_to: ["hiring"] }),
      args: { p_open_to: ["investing"] },
      every: (r) => r.open_to.includes("investing"),
    },
    {
      name: "p_grad_year_min (inclusive)",
      hit: () => w.student({ grad_year: 2031 }),
      miss: () => w.student({ grad_year: 2030 }),
      args: { p_grad_year_min: 2031 },
      every: (r) => r.grad_year >= 2031,
    },
    {
      name: "p_grad_year_max (inclusive)",
      hit: () => w.alumni({ grad_year: 1960 }),
      miss: () => w.alumni({ grad_year: 1961 }),
      args: { p_grad_year_max: 1960 },
      every: (r) => r.grad_year <= 1960,
    },
    { name: "p_kinds student", hit: () => w.student(), miss: () => w.alumni(), args: { p_kinds: ["student"] }, every: (r) => r.kind === "student" },
    { name: "p_kinds alumni", hit: () => w.alumni(), miss: () => w.student(), args: { p_kinds: ["alumni"] }, every: (r) => r.kind === "alumni" },
    {
      name: "near + radius",
      hit: () => w.alumni({ city: "ATL" }),
      miss: () => w.alumni({ city: "CLT" }),
      args: { ...ATL, p_radius_km: 50 },
      every: (r) => r.distance_km <= 50,
    },
  ];

  it.each(cases)("$name", async ({ hit, miss, args, every }) => {
    const me = await w.alumni();
    const yes = await hit();
    const no = await miss();
    const rows = await search(me, args);
    expect(ids(rows)).toContain(yes.id);
    expect(ids(rows)).not.toContain(no.id);
    expect(rows.every(every)).toBe(true);
  });

  it("p_job matches job title or headline, not company", async () => {
    const me = await w.student();
    const byTitle = await w.alumni({ job_title: "Zookeeper Lead" });
    const byHeadline = await w.alumni({ headline: "Aspiring zookeeper" });
    const byCompany = await w.alumni({ company: "Zookeeper Inc" });
    const found = ids(await search(me, { p_job: "zookeeper" }));
    expect(found).toEqual(expect.arrayContaining([byTitle.id, byHeadline.id]));
    expect(found).not.toContain(byCompany.id);
  });

  it("combines filters with AND", async () => {
    const me = await w.alumni();
    const both = await w.alumni({ city: "DEN", company: "Andco" });
    const cityOnly = await w.alumni({ city: "DEN", company: "Otherco" });
    const companyOnly = await w.alumni({ city: "BOS", company: "Andco" });
    const found = ids(await search(me, { p_cities: ["DEN"], p_companies: ["Andco"] }));
    expect(found).toEqual([both.id]);
    expect(found).not.toContain(cityOnly.id);
    expect(found).not.toContain(companyOnly.id);
  });

  it.each([
    ["student", "student"],
    ["alumni", "alumni"],
    ["student", "alumni"],
    ["alumni", "student"],
  ] as const)("a %s finds %s", async (callerKind, targetKind) => {
    const me = await w[callerKind]();
    const target = await w[targetKind]({ company: "Pairco" });
    expect(ids(await search(me, { p_kinds: [targetKind], p_companies: ["Pairco"] }))).toEqual([target.id]);
  });

  it("returns distance_km only when a point is given", async () => {
    const me = await w.alumni();
    const atl = await w.alumni({ company: "Distco", city: "ATL" });
    const [plain] = await search(me, { p_companies: ["Distco"] });
    expect(plain.distance_km).toBeNull();
    const [near] = await search(me, { p_companies: ["Distco"], ...ATL });
    expect(near.id).toBe(atl.id);
    expect(near.distance_km).toBeCloseTo(0, 3);
  });

  it("near without a radius doesn't filter", async () => {
    const me = await w.alumni();
    const far = await w.alumni({ company: "Farco", city: "VAN" });
    const [row] = await search(me, { p_companies: ["Farco"], ...ATL });
    expect(row.id).toBe(far.id);
    expect(row.distance_km).toBeGreaterThan(3000);
  });

  it("treats empty filter arrays (a cleared multi-select) as no filter", async () => {
    const me = await w.alumni();
    const them = await w.alumni({ company: "Emptyco", city: "DEN" });
    const empty = { p_kinds: [], p_cities: [], p_colleges: [], p_majors: [], p_companies: [], p_interests: [], p_open_to: [] };
    expect(ids(await search(me, { ...empty, p_q: "Emptyco" }))).toEqual([them.id]);
  });
});

describe("search_people text query", () => {
  it.each(["Pryia", "pryia raman", "Priya", "raman"])("finds Priya by name (%s)", async (q) => {
    const me = await w.alumni();
    expect(ids(await search(me, { p_q: q }))).toContain("priya");
  });

  it.each(["uxwor", "UXWORKS", "quuxworks"])("matches a company substring (%s)", async (q) => {
    const me = await w.alumni();
    const hit = await w.alumni({ company: "Quuxworks" });
    expect(ids(await search(me, { p_q: q }))).toContain(hit.id);
  });

  it("matches job words with stemming and requires all words", async () => {
    const me = await w.alumni();
    const hit = await w.alumni({ job_title: "Volcano Researcher" });
    expect(ids(await search(me, { p_q: "volcano researchers" }))).toContain(hit.id);
    expect(ids(await search(me, { p_q: "volcano chef" }))).not.toContain(hit.id);
  });

  it("ranks a name match above a bio mention", async () => {
    const me = await w.alumni();
    const named = await w.alumni({ first_name: "Zanzibar" });
    const mentioned = await w.alumni({ bio: "Grew up near Zanzibar" });
    const found = ids(await search(me, { p_q: "zanzibar" }));
    expect(found.indexOf(named.id)).toBeGreaterThanOrEqual(0);
    expect(found.indexOf(named.id)).toBeLessThan(found.indexOf(mentioned.id));
  });

  it("treats a blank query as no query", async () => {
    const me = await w.alumni();
    expect((await search(me, { p_q: "   " })).length).toBe((await search(me)).length);
  });
});

describe("search_people sorting and paging", () => {
  it("sorts by name", async () => {
    const me = await w.alumni();
    const c = await w.alumni({ first_name: "Cara", company: "Sortco" });
    const a = await w.alumni({ first_name: "Abe", company: "Sortco" });
    const b = await w.student({ first_name: "Bo", company: "Sortco" });
    expect(ids(await search(me, { p_companies: ["Sortco"], p_sort: "name" }))).toEqual([a.id, b.id, c.id]);
  });

  it("sorts by grad year, newest first, nulls last", async () => {
    const me = await w.alumni();
    const none = await w.student({ grad_year: null, company: "Gradco" });
    const old = await w.alumni({ grad_year: 2010, company: "Gradco" });
    const next = await w.student({ grad_year: 2030, company: "Gradco" });
    const soon = await w.student({ grad_year: 2026, company: "Gradco" });
    const rows = await search(me, { p_companies: ["Gradco"], p_sort: "grad_year" });
    expect(ids(rows)).toEqual([next.id, soon.id, old.id, none.id]);
  });

  it("sorts by distance from the given point", async () => {
    const me = await w.alumni();
    const nyc = await w.alumni({ city: "NYC", company: "Distco" });
    const atl = await w.alumni({ city: "ATL", company: "Distco" });
    const clt = await w.alumni({ city: "CLT", company: "Distco" });
    const rows = await search(me, { p_companies: ["Distco"], p_sort: "distance", ...ATL });
    expect(ids(rows)).toEqual([atl.id, clt.id, nyc.id]);
    expect(rows.map((r) => r.distance_km)).toEqual([...rows.map((r) => r.distance_km)].sort((x, y) => x - y));
  });

  it("relevance without a query ranks by shared interests with the caller", async () => {
    const me = await w.alumni({ interests: ["rowing", "soccer"] });
    const none = await w.alumni({ interests: ["chess"], company: "Relco" });
    const two = await w.alumni({ interests: ["soccer", "rowing", "chess"], company: "Relco" });
    const one = await w.alumni({ interests: ["rowing"], company: "Relco" });
    const rows = await search(me, { p_companies: ["Relco"] });
    expect(ids(rows)).toEqual([two.id, one.id, none.id]);
    expect(rows.map((r) => r.shared_interests)).toEqual([2, 1, 0]);
    expect(rows[0].rank).toBeGreaterThan(rows[1].rank);
  });

  it("pages with p_lim and p_off", async () => {
    const me = await w.alumni();
    const people: Actor[] = [];
    for (const n of ["Ann", "Ben", "Cal", "Dee", "Eve"]) people.push(await w.alumni({ first_name: n, company: "Pageco" }));
    const page = (off: number) => me.rows("search_people", { p_companies: ["Pageco"], p_sort: "name", p_lim: 2, p_off: off }).then(ids);
    expect(await page(0)).toEqual([people[0].id, people[1].id]);
    expect(await page(2)).toEqual([people[2].id, people[3].id]);
    expect(await page(4)).toEqual([people[4].id]);
    expect(await page(6)).toEqual([]);
  });

  it("defaults to 30 rows and caps p_lim at 100", async () => {
    const me = await w.alumni();
    await addUnclaimed(105, { company: "Capco" });
    expect(await me.rows("search_people", { p_companies: ["Capco"] })).toHaveLength(30);
    expect(await me.rows("search_people", { p_companies: ["Capco"], p_lim: null })).toHaveLength(30);
    expect(await me.rows("search_people", { p_companies: ["Capco"], p_lim: 500 })).toHaveLength(100);
  });

  it("clamps negative p_lim and p_off to 0", async () => {
    const me = await w.alumni();
    await w.alumni({ company: "Negco" });
    expect(await me.rows("search_people", { p_companies: ["Negco"], p_lim: -1 })).toEqual([]);
    expect(await me.rows("search_people", { p_companies: ["Negco"], p_off: -5 })).toHaveLength(1);
  });
});

describe("search_people exclusions", () => {
  it("excludes non-discoverable profiles, official accounts and the caller", async () => {
    const me = await w.alumni({ company: "Hideco" });
    const shown = await w.student({ company: "Hideco" });
    const hidden = await w.alumni({ company: "Hideco", discoverable: false });
    const official = await w.official({ company: "Hideco" });
    expect(ids(await search(me, { p_companies: ["Hideco"] }))).toEqual([shown.id]);
    expect(ids(await search(me, { p_q: "hideco" }))).toEqual([shown.id]);
    for (const id of [hidden.id, official.id, me.id]) expect(ids(await search(me))).not.toContain(id);
    expect(await search(me, { p_kinds: ["official"] })).toEqual([]);
    expect(ids(await search(me))).not.toContain("ar");
  });

  it("returns nothing to anon", async () => {
    expect(await w.anon.rows("search_people", {})).toEqual([]);
  });
});

describe("directory_facets", () => {
  type Facets = {
    kinds: Record<string, number>;
    cities: { code: string; n: number }[];
    colleges: { code: string; n: number }[];
    companies: { name: string; n: number }[];
    majors: { name: string; n: number }[];
    interests: { slug: string; n: number }[];
    grad_years: { min: number; max: number };
  };
  const count = (list: Row[], key: string, value: unknown): number => list.find((x) => x[key] === value)?.n ?? 0;

  it("counts discoverable students and alumni by facet", async () => {
    const me = await w.alumni({ city: "ATL" });
    const before = await me.rpc<Facets>("directory_facets");
    const shared = { city: "VAN", college: "liberal-arts", company: "Facetco", major: "Facet Studies", interests: ["rowing"] };
    await w.student({ ...shared, grad_year: 2031 });
    await w.student(shared);
    await w.alumni({ ...shared, grad_year: 1950 });
    await w.alumni({ ...shared, company: "Hiddenco", discoverable: false });
    await w.official({ city: "VAN", company: "Officialco", college: "liberal-arts", major: "Facet Studies" });
    const after = await me.rpc<Facets>("directory_facets");

    expect(after.kinds.student - before.kinds.student).toBe(2);
    expect(after.kinds.alumni - before.kinds.alumni).toBe(1);
    expect(after.kinds).not.toHaveProperty("official");
    expect(count(after.cities, "code", "VAN") - count(before.cities, "code", "VAN")).toBe(3);
    expect(count(after.colleges, "code", "liberal-arts") - count(before.colleges, "code", "liberal-arts")).toBe(3);
    expect(count(after.companies, "name", "Facetco")).toBe(3);
    expect(count(after.companies, "name", "Hiddenco")).toBe(0);
    expect(count(after.companies, "name", "Officialco")).toBe(0);
    expect(count(after.majors, "name", "Facet Studies")).toBe(3);
    expect(count(after.interests, "slug", "rowing") - count(before.interests, "slug", "rowing")).toBe(3);
    expect(after.grad_years).toEqual({ min: 1950, max: Math.max(2031, before.grad_years.max) });
  });

  it("matches what search_people can return", async () => {
    const me = await w.alumni();
    const facets = await me.rpc<Facets>("directory_facets");
    const all = await me.rows("search_people", { p_lim: 100 });
    const total = Object.values(facets.kinds).reduce((a, b) => a + b, 0);
    expect(total).toBe(all.length + 1);
    expect(facets.kinds.student).toBe(all.filter((r) => r.kind === "student").length);
  });

  it("is sorted by count, descending", async () => {
    const me = await w.alumni();
    const f = await me.rpc<Facets>("directory_facets");
    for (const list of [f.cities, f.colleges, f.companies, f.majors, f.interests]) {
      const ns = list.map((x) => x.n);
      expect(ns).toEqual([...ns].sort((a, b) => b - a));
    }
  });
});
