import { describe, expect, it } from "vitest";
import { completeOnboarding, saveProfile, type ProfilePatch } from "@/app/actions/profile";
import { fail, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("saveProfile", () => {
  it("maps every editable camelCase key to its column", async () => {
    const { sb } = asPersona("student");
    const patch: Required<ProfilePatch> = {
      firstName: "a", lastName: "b", pronouns: "they/them", avatarUrl: null, headline: "h", bio: "bio", jobTitle: "jt", company: "co",
      industry: "ind", city: "ATL", college: "computing", major: "CS", degree: "BS", gradYear: 2027, interests: ["tennis"], openTo: ["coffee"],
      downFor: ["chess"], availability: ["Sat-am"], prompts: [{ q: "q", a: "a" }], hometown: "Macon", socials: { ig: "@a" }, discoverable: false,
    };
    await saveProfile(patch);
    expect(sb.queries("profiles", "update")[0].payload).toEqual({
      first_name: "a", last_name: "b", pronouns: "they/them", avatar_url: null, headline: "h", bio: "bio", job_title: "jt", company: "co",
      industry: "ind", city: "ATL", college: "computing", major: "CS", degree: "BS", grad_year: 2027, interests: ["tennis"], open_to: ["coffee"],
      down_for: ["chess"], availability: ["Sat-am"], prompts: [{ q: "q", a: "a" }], hometown: "Macon", socials: { ig: "@a" }, discoverable: false,
    });
  });

  it("drops undefined values but keeps explicit nulls (clearing a field)", async () => {
    const { sb } = asPersona("alumni");
    await saveProfile({ headline: undefined, city: null, gradYear: null });
    expect(sb.queries("profiles", "update")[0].payload).toEqual({ city: null, grad_year: null });
  });

  it("drops keys that are not editable (kind, user_id, verified_at, anything else)", async () => {
    const { sb } = asPersona("alumni");
    await saveProfile({ headline: "hi", kind: "official", user_id: "x", verified_at: "now", __proto__x: 1 } as ProfilePatch);
    expect(sb.queries("profiles", "update")[0].payload).toEqual({ headline: "hi" });
  });

  it("skips the database call for an empty patch", async () => {
    const { sb } = asPersona("alumni");
    expect(await saveProfile({})).toEqual({ ok: true, data: undefined });
    expect(sb.queries("profiles")).toHaveLength(0);
  });

  it("skips the call when only unknown keys are given", async () => {
    const { sb } = asPersona("alumni");
    await saveProfile({ kind: "official" } as ProfilePatch);
    expect(sb.queries("profiles")).toHaveLength(0);
  });

  it("only ever updates the caller's own row", async () => {
    const { sb, me } = asPersona("official");
    await saveProfile({ bio: "x" });
    expect(sb.queries("profiles", "update")[0].filters).toEqual([{ op: "eq", args: ["id", me] }]);
  });
});

describe("completeOnboarding", () => {
  it("joins nothing for an empty pick list but still marks onboarding done", async () => {
    const { sb } = asPersona("student");
    expect(await completeOnboarding([])).toEqual({ ok: true, data: 0 });
    expect(sb.rpcCalls("join_groups")).toHaveLength(0);
    expect(sb.queries("profiles", "update")[0].payload).toEqual({ onboarded_at: expect.any(String) });
  });

  it("joins first, then stamps onboarded_at", async () => {
    const { sb } = asPersona("student");
    sb.onRpc("join_groups", ok(3));
    await completeOnboarding(["a", "b", "c"]);
    expect(sb.timeline()).toEqual(["rpc:my_profile_id", "rpc:join_groups", "update:profiles"]);
  });

  it("does not mark onboarding done when joining fails", async () => {
    const { sb } = asPersona("student");
    sb.failRpc("join_groups", "boom");
    expect(await completeOnboarding(["a"])).toEqual({ ok: false, error: "boom" });
    expect(sb.queries("profiles")).toHaveLength(0);
  });

  it("reports a failure to stamp onboarded_at", async () => {
    const { sb } = asPersona("student");
    sb.onTable("profiles", fail("permission denied for table profiles"));
    expect(await completeOnboarding([])).toEqual({ ok: false, error: "permission denied for table profiles" });
  });
});
