// Simulated clients. asPersona() wires the mocked env / server client / admin client / @supabase/ssr
// (see tests/setup/unit.ts) so the code under test sees that caller.
import { vi } from "vitest";
import { createServerClient } from "@supabase/ssr";
import { createAdminClient } from "@/lib/server/admin";
import { isLive } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { FakeSupabase, ok } from "./fake-supabase";

export type PersonaName = "demo" | "signedOut" | "noProfile" | "student" | "alumni" | "official";

type PersonaDef = { live: boolean; user: { id: string; email: string } | null; profileId: string | null };

export const PERSONAS: Record<PersonaName, PersonaDef> = {
  demo: { live: false, user: null, profileId: null },
  signedOut: { live: true, user: null, profileId: null },
  noProfile: { live: true, user: { id: "u-new", email: "new@example.com" }, profileId: null },
  student: { live: true, user: { id: "u-stu", email: "buzz@gatech.edu" }, profileId: "p-stu" },
  alumni: { live: true, user: { id: "u-alum", email: "alum@example.com" }, profileId: "p-alum" },
  official: { live: true, user: { id: "u-ar", email: "ar@gatech.edu" }, profileId: "p-ar" },
};

export type World = { sb: FakeSupabase; admin: FakeSupabase; me: string | null; persona: PersonaDef };

/** Makes the app see `name` as the caller. Returns the user client and the service-role client to script and inspect. */
export function asPersona(name: PersonaName): World {
  const persona = PERSONAS[name];
  const sb = new FakeSupabase();
  const admin = new FakeSupabase();
  sb.user = persona.user;
  sb.onRpc("my_profile_id", ok(persona.profileId));
  vi.mocked(isLive).mockReturnValue(persona.live);
  vi.mocked(createClient).mockResolvedValue(sb as never);
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  vi.mocked(createServerClient).mockReturnValue(sb as never);
  return { sb, admin, me: persona.profileId, persona };
}

export const LIVE_PERSONAS = ["student", "alumni", "official"] as const satisfies PersonaName[];
