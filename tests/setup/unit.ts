import { afterEach, beforeEach, vi } from "vitest";
import { RedirectSignal } from "../support/redirect";

vi.mock("@/lib/supabase/env", () => ({
  isLive: vi.fn(() => false),
  supabaseEnv: vi.fn(() => ({ url: "https://project.supabase.test", key: "publishable-key" })),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/server/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new RedirectSignal(url);
  }),
}));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) }));

beforeEach(() => {
  // Restores each vi.fn() to the implementation it was created with (demo mode, public DNS, ...).
  vi.resetAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
