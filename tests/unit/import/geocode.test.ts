import { describe, expect, it, vi } from "vitest";
import { geocode } from "@/lib/import/geocode";
import { FakeSupabase, ok } from "../../support/fake-supabase";
import { stubFetch } from "../../support/net";

const nominatim = (q: string) => `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
const admin = (cache: Record<string, { lat: number | null; lng: number | null }> = {}) =>
  new FakeSupabase().onTable("geocode_cache", (q) => {
    if (q.action !== "select") return undefined;
    const key = q.filters.find((f) => f.op === "eq")?.args[1] as string;
    return ok(cache[key] ?? null);
  });

/** Runs geocode with fake timers so the 1.1 s politeness delay doesn't slow the suite. */
async function run(a: FakeSupabase, query: string, budget?: { n: number }) {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const p = geocode(a as never, query, budget);
  await vi.runAllTimersAsync();
  return p;
}

describe("geocode: guards", () => {
  it.each(["", "abc", "  a   b  ", "online", "Online event", "Virtual", "Zoom link in email", "TBD", "tba - check back", "https://zoom.us/j/123", "HTTP://meet.google.com/x"])(
    "skips %j without touching the cache or the network",
    async (q) => {
      const a = admin();
      const { fn } = stubFetch({});
      expect(await run(a, q)).toBeNull();
      expect(a.log).toHaveLength(0);
      expect(fn).not.toHaveBeenCalled();
    },
  );

  it("does not treat words that merely start like a guard as one", async () => {
    const a = admin({ "tbdx brewing": { lat: 1, lng: 2 } });
    expect(await run(a, "TBDX Brewing")).toEqual({ lat: 1, lng: 2 });
  });
});

describe("geocode: cache", () => {
  it("normalizes the query (trim, collapse spaces, lowercase) for the cache key", async () => {
    const a = admin({ "ponce city market": { lat: 33.77, lng: -84.37 } });
    const { fn } = stubFetch({});
    expect(await run(a, "  Ponce   City\tMARKET ")).toEqual({ lat: 33.77, lng: -84.37 });
    expect(fn).not.toHaveBeenCalled();
  });

  it("returns a cached miss as null without a lookup", async () => {
    const a = admin({ "nowhere road": { lat: null, lng: null } });
    const { fn } = stubFetch({});
    expect(await run(a, "Nowhere Road")).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });

  it("doesn't spend budget on cache hits", async () => {
    const budget = { n: 0 };
    expect(await run(admin({ "tech square": { lat: 1, lng: 2 } }), "Tech Square", budget)).toEqual({ lat: 1, lng: 2 });
    expect(budget.n).toBe(0);
  });
});

describe("geocode: lookups", () => {
  it("looks up a miss, caches the hit and returns it", async () => {
    const a = admin();
    const { calls } = stubFetch({ [nominatim("tech square, atlanta")]: { body: JSON.stringify([{ lat: "33.7765", lon: "-84.3889" }]) } });
    expect(await run(a, "Tech Square, Atlanta")).toEqual({ lat: 33.7765, lng: -84.3889 });
    expect(a.queries("geocode_cache", "upsert")[0].payload).toEqual({ query: "tech square, atlanta", lat: 33.7765, lng: -84.3889 });
    expect((calls[0].init.headers as Record<string, string>)["user-agent"]).toBe("AlumWorks/1.0 (event import)");
  });

  it("uses GEOCODER_USER_AGENT when set", async () => {
    vi.stubEnv("GEOCODER_USER_AGENT", "AlumWorks/2 (ops@example.com)");
    const { calls } = stubFetch({ [nominatim("tech square")]: { body: "[]" } });
    await run(admin(), "Tech Square");
    expect((calls[0].init.headers as Record<string, string>)["user-agent"]).toBe("AlumWorks/2 (ops@example.com)");
  });

  it("caches an empty result as a miss", async () => {
    const a = admin();
    stubFetch({ [nominatim("middle of nowhere")]: { body: "[]" } });
    expect(await run(a, "Middle of nowhere")).toBeNull();
    expect(a.queries("geocode_cache", "upsert")[0].payload).toEqual({ query: "middle of nowhere", lat: null, lng: null });
  });

  it.each([429, 500, 503])("treats HTTP %i as transient: null, not cached", async (status) => {
    const a = admin();
    stubFetch({ [nominatim("tech square")]: { status } });
    expect(await run(a, "Tech Square")).toBeNull();
    expect(a.queries("geocode_cache", "upsert")).toHaveLength(0);
  });

  it("treats network errors and bad JSON as transient", async () => {
    const a = admin();
    stubFetch({ [nominatim("tech square")]: () => Promise.reject(new TypeError("fetch failed")), [nominatim("bad json")]: { body: "<html>" } });
    expect(await run(a, "Tech Square")).toBeNull();
    expect(await run(a, "Bad JSON")).toBeNull();
    expect(a.queries("geocode_cache", "upsert")).toHaveLength(0);
  });

  it("never returns or caches non-numeric coordinates", async () => {
    const a = admin();
    stubFetch({ [nominatim("weird place")]: { body: JSON.stringify([{ lat: "north", lon: "" }]) } });
    expect(await run(a, "Weird place")).toBeNull();
    const cached = a.queries("geocode_cache", "upsert")[0]?.payload as { lat: number | null } | undefined;
    expect(cached?.lat ?? null).toBeNull();
  });

  it("waits ~1 s after each lookup (Nominatim's rate limit)", async () => {
    stubFetch({ [nominatim("tech square")]: { body: "[]" } });
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let done = false;
    const p = geocode(admin() as never, "Tech Square").then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(done).toBe(true);
  });
});

describe("geocode: budget", () => {
  it("spends one unit per network lookup and stops at zero", async () => {
    const budget = { n: 1 };
    const { fn } = stubFetch({ [nominatim("place one")]: { body: "[]" }, [nominatim("place two")]: { body: "[]" } });
    await run(admin(), "Place one", budget);
    expect(budget.n).toBe(0);
    expect(await run(admin(), "Place two", budget)).toBeNull();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("has no cap without a budget", async () => {
    const { fn } = stubFetch({ [nominatim("place one")]: { body: "[]" }, [nominatim("place two")]: { body: "[]" } });
    await run(admin(), "Place one");
    await run(admin(), "Place two");
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
