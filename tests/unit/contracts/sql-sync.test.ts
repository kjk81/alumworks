// TypeScript and SQL describe the same enums and the same generated files; these catch one side changing alone.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { calendarSource } from "@/lib/import/sync";
import { ATTENDEES, CITIES, EVENTS, GROUPS, INTERESTS, PEOPLE, POSTS, SERIES } from "@/lib/seed";
import { AUDIENCES, EVENT_VISIBILITY, JOIN_POLICIES, OPP_TYPES, POST_KINDS, PROFILE_KINDS, REACTIONS, RSVP } from "@/lib/vocab";

const ROOT = join(__dirname, "../../..");
const MIGRATIONS = join(ROOT, "supabase/migrations");
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
const sql = files.map((f) => readFileSync(join(MIGRATIONS, f), "utf8")).join("\n");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** The values in `check (<column> in (...))` inside `create table public.<table>`. */
function checkList(table: string, column: string): string[] {
  const body = sql.match(new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`))?.[1];
  if (!body) throw new Error(`table ${table} not found`);
  const list = body.match(new RegExp(`check \\(${column} in \\(([^)]*)\\)\\)`))?.[1];
  if (!list) throw new Error(`no check on ${table}.${column}`);
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

describe("vocab.ts matches the check constraints", () => {
  it.each([
    ["profiles", "kind", PROFILE_KINDS],
    ["posts", "kind", POST_KINDS],
    ["posts", "opp_type", OPP_TYPES],
    ["post_reactions", "kind", REACTIONS],
    ["groups", "join_policy", JOIN_POLICIES],
    ["events", "visibility", EVENT_VISIBILITY],
    ["event_attendees", "status", RSVP.filter((s) => s !== "none")],
  ])("%s.%s", (table, column, ts) => {
    expect(checkList(table, column)).toEqual([...ts]);
  });

  it.each(["groups", "events", "event_series", "posts"])("%s.audience uses AUDIENCES", (table) => {
    expect(checkList(table, "audience")).toEqual([...AUDIENCES]);
  });

  it("series visibility is a subset of event visibility", () => {
    for (const v of checkList("event_series", "visibility")) expect(EVENT_VISIBILITY).toContain(v);
  });

  it("calendarSource only produces values external_calendars.source accepts", () => {
    const allowed = checkList("external_calendars", "source");
    for (const url of ["https://lu.ma/x", "https://calendar.google.com/x", "https://example.com/x.ics"]) expect(allowed).toContain(calendarSource(url));
  });
});

describe("generated SQL is fresh (run `npm run seed:sql` if these fail)", () => {
  const setup = read("supabase/setup.sql");
  const seed = read("supabase/seed.sql");
  const norm = (s: string) => s.replace(/\r\n/g, "\n");

  it("setup.sql is every migration in order followed by seed.sql", () => {
    let at = 0;
    for (const f of files) {
      const i = norm(setup).indexOf(norm(readFileSync(join(MIGRATIONS, f), "utf8")), at);
      expect(i, `migrations/${f} missing or out of order in setup.sql`).toBeGreaterThanOrEqual(at);
      at = i;
    }
    expect(norm(setup).endsWith(norm(seed)), "seed.sql is not the tail of setup.sql").toBe(true);
  });

  it("seed.sql contains every seed row id", () => {
    const quoted = (id: string) => seed.includes(`'${id.replace(/'/g, "''")}'`);
    for (const id of [...CITIES.map((c) => c.code), ...INTERESTS.map((i) => i.slug), ...PEOPLE.map((p) => p.id), ...GROUPS.map((g) => g.id), ...EVENTS.map((e) => e.id), ...SERIES.map((s) => s.id), ...POSTS.map((p) => p.id)]) {
      expect(quoted(id), id).toBe(true);
    }
    for (const p of POSTS) expect(seed, p.id).toContain(p.title.replace(/'/g, "''"));
    for (const [e, p] of ATTENDEES) expect(seed).toContain(`('${e}','${p}','going')`);
  });
});
