// The real env and admin modules (tests/setup/unit.ts mocks them for everything else).
import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({ kind: "admin-client" })) }));

type Env = typeof import("@/lib/supabase/env");
type Admin = typeof import("@/lib/server/admin");

/** env.ts reads process.env once at import, so each case imports a fresh copy. */
async function freshEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v as string);
  vi.resetModules();
  return vi.importActual<Env>("@/lib/supabase/env");
}

describe("supabase env", () => {
  const NONE = { NEXT_PUBLIC_SUPABASE_URL: undefined, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined };

  it("is demo mode without env vars, and supabaseEnv throws", async () => {
    const env = await freshEnv(NONE);
    expect(env.isLive()).toBe(false);
    expect(() => env.supabaseEnv()).toThrow("Supabase env vars are not set");
  });

  it("needs both the URL and a key", async () => {
    expect((await freshEnv({ ...NONE, NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).isLive()).toBe(false);
    expect((await freshEnv({ ...NONE, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" })).isLive()).toBe(false);
  });

  it("prefers the publishable key and falls back to the anon key", async () => {
    const both = await freshEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pub", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" });
    expect(both.isLive()).toBe(true);
    expect(both.supabaseEnv()).toEqual({ url: "https://x.supabase.co", key: "pub" });
    const anon = await freshEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined, NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" });
    expect(anon.supabaseEnv().key).toBe("anon");
  });
});

describe("createAdminClient", () => {
  const load = () => vi.importActual<Admin>("@/lib/server/admin");

  it("throws when no service key is configured", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined as never);
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined as never);
    const { createAdminClient } = await load();
    expect(() => createAdminClient()).toThrow("SUPABASE_SERVICE_ROLE_KEY is not set");
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    [{ SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_SECRET_KEY: "secret" }, "service"],
    [{ SUPABASE_SERVICE_ROLE_KEY: undefined, SUPABASE_SECRET_KEY: "secret" }, "secret"],
  ])("uses the service-role key, else the secret key (%j)", async (vars, key) => {
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v as string);
    const { createAdminClient } = await load();
    expect(createAdminClient()).toEqual({ kind: "admin-client" });
    expect(createClient).toHaveBeenCalledWith("https://project.supabase.test", key, { auth: { persistSession: false, autoRefreshToken: false } });
  });
});
