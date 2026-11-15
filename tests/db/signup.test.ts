import { describe, expect, it } from "vitest";
import { Caller, type Row, world } from "./support/actors";
import { setupDb } from "./support/db";

const h = setupDb();
const w = world(h);

const thisYear = new Date().getFullYear();
const gtEmail = () => `new${Math.random().toString(36).slice(2, 10)}@gatech.edu`;
const alumniArgs = (o: Row = {}) => ({ p_kind: "alumni", p_first_name: "Ada", p_last_name: "Lovelace", p_grad_year: 2010, p_student_id: "903123456", ...o });
const studentArgs = (o: Row = {}) => ({ p_kind: "student", p_first_name: "Bea", p_last_name: "Buzz", p_grad_year: 2028, ...o });
const badgesOf = async (id: string) =>
  (await w.admin.select("profile_badges", { profile_id: id }, { columns: "badge", order: "badge" })).map((r) => r.badge as string);

async function addClaimedProfiles(n: number) {
  if (n <= 0) return;
  await w.admin.sql(
    `with u as (insert into auth.users (id, email)
       select gen_random_uuid(), 'filler' || g || '-' || gen_random_uuid() || '@example.test' from generate_series(1, $1::int) g returning id)
     insert into public.profiles (user_id, kind, first_name) select id, 'alumni', 'Filler' from u`,
    [n],
  );
}
const claimedCount = async () => (await w.admin.sql<{ n: number }>("select count(*)::int as n from public.profiles where user_id is not null"))[0].n;

describe("create_my_profile", () => {
  it("creates a student profile for a @gatech.edu user", async () => {
    const u = await w.user(gtEmail());
    const id = await u.rpc<string>("create_my_profile", studentArgs({ p_city: "ATL", p_college: "computing", p_major: "CS", p_interests: ["tennis"] }));
    expect(await u.rpc("my_profile_id")).toBe(id);
    expect(await u.rpc("my_kind")).toBe("student");
    const p = await w.admin.one("profiles", { id });
    expect(p).toMatchObject({ user_id: u.userId, kind: "student", name: "Bea Buzz", grad_year: 2028, city: "ATL", college: "computing", interests: ["tennis"] });
  });

  it.each(["x@GaTech.EDU", "Someone@GATECH.edu"])("accepts the gatech domain case-insensitively (%s)", async (email) => {
    const u = await w.user(email.replace("@", `${Math.random().toString(36).slice(2, 8)}@`));
    await expect(u.rpc("create_my_profile", studentArgs())).resolves.toEqual(expect.any(String));
  });

  it.each(["x@example.com", "x@notgatech.edu", "x@gatech.edu.evil.com", "x@alum.gatech.edu"])(
    "rejects a student with a non-gatech email (%s)",
    async (email) => {
      const u = await w.user(email.replace("@", `${Math.random().toString(36).slice(2, 8)}@`));
      await expect(u.rpc("create_my_profile", studentArgs())).rejects.toThrow("Student profiles need a @gatech.edu email");
      expect(await u.rpc("my_profile_id")).toBeNull();
    },
  );

  it("lets alumni sign up with any email", async () => {
    const u = await w.user("ada@example.com");
    const id = await u.rpc<string>("create_my_profile", alumniArgs());
    expect(await w.admin.one("profiles", { id })).toMatchObject({ kind: "alumni", grad_year: 2010 });
  });

  it.each([
    ["no student ID", { p_student_id: null }],
    ["a blank student ID", { p_student_id: "   " }],
    ["no last name", { p_last_name: "" }],
    ["a blank last name", { p_last_name: "  " }],
    ["no grad year", { p_grad_year: null }],
  ])("rejects alumni with %s", async (_, o) => {
    const u = await w.user();
    await expect(u.rpc("create_my_profile", alumniArgs(o))).rejects.toThrow("Alumni sign up with student ID, last name and graduation year");
  });

  it("rejects an alumni grad year in the future but allows this year", async () => {
    const u = await w.user();
    await expect(u.rpc("create_my_profile", alumniArgs({ p_grad_year: thisYear + 1 }))).rejects.toThrow("Alumni graduation year cannot be in the future");
    await expect(u.rpc("create_my_profile", alumniArgs({ p_grad_year: thisYear }))).resolves.toEqual(expect.any(String));
  });

  it("allows students a future grad year and no student ID", async () => {
    const u = await w.user(gtEmail());
    const id = await u.rpc<string>("create_my_profile", studentArgs({ p_grad_year: thisYear + 4 }));
    expect((await w.admin.one("profiles", { id }))?.grad_year).toBe(thisYear + 4);
  });

  it.each(["1234", "1234567890123", "90312345a"])("rejects a malformed student ID (%s) with a friendly error", async (sid) => {
    const u = await w.user();
    await expect(u.rpc("create_my_profile", alumniArgs({ p_student_id: sid }))).rejects.toThrow("Student ID should be 5 to 12 digits");
    expect(await u.rpc("my_profile_id")).toBeNull();
  });

  it.each(["12345", "123456789012"])("accepts a student ID at the length boundary (%s)", async (sid) => {
    const u = await w.user();
    const id = await u.rpc<string>("create_my_profile", alumniArgs({ p_student_id: sid }));
    expect((await w.admin.one("profile_private", { profile_id: id }))?.student_id).toBe(sid);
  });

  it("rejects a second profile", async () => {
    const u = await w.user();
    await u.rpc("create_my_profile", alumniArgs());
    await expect(u.rpc("create_my_profile", alumniArgs({ p_first_name: "Again" }))).rejects.toThrow("You already have a profile");
    expect(await w.admin.count("profiles", { user_id: u.userId })).toBe(1);
  });

  it.each(["", "   ", null])("rejects a blank first name (%j)", async (first) => {
    const u = await w.user();
    await expect(u.rpc("create_my_profile", alumniArgs({ p_first_name: first }))).rejects.toThrow("Add your first name");
  });

  it.each(["official", "admin", "", null])("rejects kind %j", async (kind) => {
    const u = await w.user(gtEmail());
    await expect(u.rpc("create_my_profile", alumniArgs({ p_kind: kind }))).rejects.toThrow("Pick student or alumni");
    expect(await u.rpc("my_profile_id")).toBeNull();
  });

  it("requires a signed-in user", async () => {
    await expect(w.anon.rpc("create_my_profile", alumniArgs())).rejects.toThrow("Not signed in");
    const noSub = new Caller(h, { role: "authenticated", userId: "" });
    await expect(noSub.rpc("create_my_profile", alumniArgs())).rejects.toThrow("Not signed in");
  });

  it("trims names and text fields, and turns empty city/college into null", async () => {
    const u = await w.user();
    const id = await u.rpc<string>(
      "create_my_profile",
      alumniArgs({ p_first_name: "  Ada ", p_last_name: " Lovelace  ", p_city: "  ", p_college: "", p_major: " Math ", p_headline: " Hi ", p_job_title: " Eng ", p_company: " Acme " }),
    );
    expect(await w.admin.one("profiles", { id })).toMatchObject({
      first_name: "Ada", last_name: "Lovelace", name: "Ada Lovelace", city: null, college: null, major: "Math", headline: "Hi", job_title: "Eng", company: "Acme",
    });
  });

  it("keeps alumni from moving their grad year into the future later", async () => {
    const a = await w.alumni();
    await expect(a.update("profiles", { grad_year: thisYear + 1 }, { id: a.id })).rejects.toThrow("Alumni graduation year cannot be in the future");
    expect(await a.update("profiles", { grad_year: thisYear }, { id: a.id })).toHaveLength(1);
    const s = await w.student();
    expect(await s.update("profiles", { grad_year: thisYear + 3 }, { id: s.id })).toHaveLength(1);
  });

  it("stores the trimmed alumni student ID privately", async () => {
    const u = await w.user();
    const id = await u.rpc<string>("create_my_profile", alumniArgs({ p_student_id: " 903555111 " }));
    expect(await w.admin.one("profile_private", { profile_id: id })).toMatchObject({ student_id: "903555111", verified_at: null });
    expect(await u.select("profile_private")).toEqual([expect.objectContaining({ profile_id: id, student_id: "903555111" })]);
  });

  it("always creates a profile_private row, with a null student ID for students who skip it", async () => {
    const u = await w.user(gtEmail());
    const id = await u.rpc<string>("create_my_profile", studentArgs());
    expect(await w.admin.one("profile_private", { profile_id: id })).toMatchObject({ student_id: null, verified_at: null });
  });

  it("stores a student's optional student ID", async () => {
    const u = await w.user(gtEmail());
    const id = await u.rpc<string>("create_my_profile", studentArgs({ p_student_id: "903777000" }));
    expect((await w.admin.one("profile_private", { profile_id: id }))?.student_id).toBe("903777000");
  });

  it("awards buzz to students and alum to alumni", async () => {
    const s = await w.student();
    const a = await w.alumni();
    expect(await badgesOf(s.id)).toContain("buzz");
    expect(await badgesOf(s.id)).not.toContain("alum");
    expect(await badgesOf(a.id)).toContain("alum");
    expect(await badgesOf(a.id)).not.toContain("buzz");
  });

  it.each([
    [99, true],
    [100, false],
  ])("og badge: with %i claimed profiles already, the next signup gets og = %s", async (before, og) => {
    await addClaimedProfiles(before - (await claimedCount()));
    expect(await claimedCount()).toBe(before);
    const a = await w.alumni();
    expect((await badgesOf(a.id)).includes("og")).toBe(og);
  });

  it("og counts only claimed profiles (unclaimed seed rows don't use up slots)", async () => {
    expect(await w.admin.count("profiles")).toBeGreaterThan(0);
    const a = await w.alumni();
    expect(await badgesOf(a.id)).toEqual(["alum", "og"]);
  });
});
