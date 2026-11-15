import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/cron/route";
import { createAdminClient } from "@/lib/server/admin";
import { FakeSupabase, fail, ok } from "../../support/fake-supabase";
import { ics } from "../../support/ics";
import { stubFetch } from "../../support/net";

const cron = (auth?: string) => GET(new NextRequest("https://swarm.test/api/cron", { headers: auth ? { authorization: auth } : {} }));

function withAdmin() {
  const admin = new FakeSupabase();
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

describe("GET /api/cron: auth", () => {
  it.each([
    ["no CRON_SECRET configured, no header", undefined, undefined],
    ["no CRON_SECRET configured, even with a matching-looking header", undefined, "Bearer undefined"],
    ["CRON_SECRET set, no header", "s3cret", undefined],
    ["wrong secret", "s3cret", "Bearer nope"],
    ["missing Bearer prefix", "s3cret", "s3cret"],
    ["wrong case scheme", "s3cret", "bearer s3cret"],
    ["empty CRON_SECRET", "", "Bearer "],
  ])("401 for %s, without creating an admin client", async (_l, secret, header) => {
    if (secret !== undefined) vi.stubEnv("CRON_SECRET", secret);
    else vi.stubEnv("CRON_SECRET", undefined as never);
    const res = await cron(header);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron: work", () => {
  it("syncs calendars only; the database jobs run in pg_cron", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const admin = withAdmin()
      .onTable("external_calendars", (q) => (q.action === "select" ? ok([{ id: "c1", url: "https://cal.example/a.ics", city: "ATL", group_id: null }]) : undefined));
    stubFetch({ "https://cal.example/a.ics": { body: ics([]) } });
    const res = await cron("Bearer s3cret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ calendars: [{ id: "c1", imported: 0, cancelled: 0 }], errors: [] });
    expect(admin.timeline().filter((t) => t.startsWith("rpc:"))).toEqual([]);
  });

  it("reports a failed calendar query without failing the run", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    withAdmin().onTable("external_calendars", fail("timeout"));
    const res = await cron("Bearer s3cret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ calendars: [], errors: ["timeout"] });
  });

  it("passes per-calendar failures through in `calendars`", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    withAdmin().onTable("external_calendars", (q) => (q.action === "select" ? ok([{ id: "c1", url: "https://cal.example/gone.ics", city: null, group_id: null }]) : undefined));
    stubFetch({ "https://cal.example/gone.ics": { status: 410 } });
    const body = await (await cron("Bearer s3cret")).json();
    expect(body.calendars).toEqual([{ id: "c1", imported: 0, cancelled: 0, error: "Could not open that link (410)" }]);
    expect(body.errors).toEqual([]);
  });

  it("the sync step reads only active calendars", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const admin = withAdmin();
    expect((await (await cron("Bearer s3cret")).json()).calendars).toEqual([]);
    expect(admin.queries("external_calendars", "select")[0].filters).toEqual([{ op: "eq", args: ["active", true] }]);
  });
});
