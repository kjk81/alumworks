import { describe, expect, it } from "vitest";
import { createProfile } from "@/app/onboarding/actions";
import { asPersona } from "../../support/personas";
import { RedirectSignal } from "../../support/redirect";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

const ALUM = { kind: "alumni", first_name: "Dana", last_name: "Whitfield", student_id: "903123456", grad_year: "2012" };
const STUDENT = { kind: "student", first_name: "Riley" };

const redirectOf = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(RedirectSignal);
  return (err as RedirectSignal).url;
};

describe("createProfile", () => {
  it("goes straight to the feed in demo mode", async () => {
    asPersona("demo");
    expect(await redirectOf(createProfile(undefined, form(STUDENT)))).toBe("/feed");
  });

  it("sends signed-out visitors to login", async () => {
    asPersona("signedOut");
    expect(await redirectOf(createProfile(undefined, form(STUDENT)))).toBe("/login");
  });

  it.each([
    [{ ...STUDENT, kind: "" }, "Pick student or alumni."],
    [{ ...STUDENT, kind: "official" }, "Pick student or alumni."],
    [{ ...STUDENT, first_name: "" }, "Add your first name."],
    [{ ...STUDENT, first_name: "   " }, "Add your first name."],
    [{ ...ALUM, last_name: "" }, "Alumni sign up with student ID, last name and graduation year."],
    [{ ...ALUM, student_id: "" }, "Alumni sign up with student ID, last name and graduation year."],
    [{ ...ALUM, student_id: "n/a" }, "Alumni sign up with student ID, last name and graduation year."],
    [{ ...ALUM, grad_year: " " }, "Alumni sign up with student ID, last name and graduation year."],
    [{ ...ALUM, grad_year: "soon" }, "Alumni sign up with student ID, last name and graduation year."],
  ])("validates %o before calling the database", async (fields, error) => {
    const { sb } = asPersona("noProfile");
    expect(await createProfile(undefined, form(fields as Record<string, string>))).toEqual({ error });
    expect(sb.rpcCalls("create_my_profile")).toHaveLength(0);
  });

  it("creates an alumni profile with a cleaned student ID and trimmed fields", async () => {
    const { sb } = asPersona("noProfile");
    const url = await redirectOf(
      createProfile(undefined, form({ ...ALUM, first_name: " Dana ", student_id: "903-12-3456", city: "SEA", college: "engineering", major: "IE", headline: "Talent", company: "Helio" })),
    );
    expect(url).toBe("/feed");
    expect(sb.rpcCalls("create_my_profile")[0].args).toEqual({
      p_kind: "alumni", p_first_name: "Dana", p_last_name: "Whitfield", p_grad_year: 2012, p_student_id: "903123456", p_city: "SEA",
      p_college: "engineering", p_major: "IE", p_headline: "Talent", p_company: "Helio",
    });
  });

  it("creates a student profile without alumni fields (empty selects become null)", async () => {
    const { sb } = asPersona("noProfile");
    await redirectOf(createProfile(undefined, form({ ...STUDENT, grad_year: "", city: "", college: "" })));
    expect(sb.rpcCalls("create_my_profile")[0].args).toMatchObject({ p_kind: "student", p_grad_year: null, p_student_id: null, p_city: null, p_college: null });
  });

  it("keeps a student's expected graduation year", async () => {
    const { sb } = asPersona("noProfile");
    await redirectOf(createProfile(undefined, form({ ...STUDENT, grad_year: "2028" })));
    expect(sb.rpcCalls("create_my_profile")[0].args).toMatchObject({ p_grad_year: 2028 });
  });

  it("shows the database's error (e.g. the @gatech.edu rule) instead of redirecting", async () => {
    const { sb } = asPersona("noProfile");
    sb.failRpc("create_my_profile", "Student profiles need a @gatech.edu email");
    expect(await createProfile(undefined, form(STUDENT))).toEqual({ error: "Student profiles need a @gatech.edu email" });
  });

  it("shows 'You already have a profile' for a second signup", async () => {
    const { sb } = asPersona("student");
    sb.failRpc("create_my_profile", "You already have a profile");
    expect(await createProfile({ error: "previous" }, form(STUDENT))).toEqual({ error: "You already have a profile" });
  });
});
