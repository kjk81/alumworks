import { describe, expect, it } from "vitest";
import { json, world } from "./support/actors";
import { setupDb } from "./support/db";

const h = setupDb();
const w = world(h);

describe("profiles RLS", () => {
  it.each([
    ["first_name", "Zed", "Zed"],
    ["last_name", "Quill", "Quill"],
    ["pronouns", "they/them", "they/them"],
    ["avatar_url", "https://x.test/a.png", "https://x.test/a.png"],
    ["headline", "Building things", "Building things"],
    ["bio", "Hello", "Hello"],
    ["job_title", "Engineer", "Engineer"],
    ["company", "Acme", "Acme"],
    ["industry", "Software", "Software"],
    ["city", "SEA", "SEA"],
    ["college", "design", "design"],
    ["major", "Industrial Design", "Industrial Design"],
    ["degree", "BS", "BS"],
    ["grad_year", 2012, 2012],
    ["interests", ["chess", "surf"], ["chess", "surf"]],
    ["open_to", ["mentoring"], ["mentoring"]],
    ["down_for", ["climbing"], ["climbing"]],
    ["availability", ["Sat-am"], ["Sat-am"]],
    ["prompts", json([{ q: "Ask me about", a: "Robots" }]), [{ q: "Ask me about", a: "Robots" }]],
    ["hometown", "Macon", "Macon"],
    ["socials", json({ linkedin: "https://linkedin.com/in/ada" }), { linkedin: "https://linkedin.com/in/ada" }],
    ["discoverable", false, false],
  ])("lets you edit your own %s", async (col, value, stored) => {
    const a = await w.alumni();
    const rows = await a.update("profiles", { [col]: value }, { id: a.id });
    expect(rows).toHaveLength(1);
    expect(rows[0][col]).toEqual(stored);
  });

  it.each([
    ["avatar_url", "http://x.test/a.png", "profiles_avatar_url_https"],
    ["avatar_url", "javascript:alert(1)", "profiles_avatar_url_https"],
    ["avatar_url", "https://", "profiles_avatar_url_https"],
    ["socials", json({ linkedin: "ada" }), "profiles_socials_https"],
    ["socials", json({ x: "javascript:alert(1)" }), "profiles_socials_https"],
    ["socials", json({ x: 1 }), "profiles_socials_https"],
  ])("rejects a non-https %s (%s)", async (col, value, constraint) => {
    const a = await w.alumni();
    await expect(a.update("profiles", { [col]: value }, { id: a.id })).rejects.toThrow(constraint);
  });

  it("lets you set onboarded_at", async () => {
    const a = await w.alumni();
    const [row] = await a.update("profiles", { onboarded_at: "2026-01-01T00:00:00Z" }, { id: a.id });
    expect(new Date(row.onboarded_at).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it.each([
    ["kind", "official"],
    ["user_id", "00000000-0000-0000-0000-000000000000"],
    ["verified_at", "2026-01-01T00:00:00Z"],
    ["id", "someone-else"],
    ["created_at", "2020-01-01T00:00:00Z"],
  ])("denies editing %s", async (col, value) => {
    const a = await w.alumni();
    await expect(a.update("profiles", { [col]: value }, { id: a.id })).rejects.toThrow("permission denied");
    expect((await w.admin.one("profiles", { id: a.id }))?.[col]).not.toEqual(value);
  });

  it.each(["name", "search"])("rejects writes to the generated %s column", async (col) => {
    const a = await w.alumni();
    await expect(a.update("profiles", { [col]: null }, { id: a.id })).rejects.toThrow(`column "${col}" can only be updated to DEFAULT`);
  });

  it("updates 0 rows of someone else's profile", async () => {
    const a = await w.alumni();
    const b = await w.student({ headline: "mine" });
    expect(await a.update("profiles", { headline: "hacked" }, { id: b.id })).toEqual([]);
    expect(await a.update("profiles", { headline: "hacked" }, { id: "priya" })).toEqual([]);
    expect((await w.admin.one("profiles", { id: b.id }))?.headline).toBe("mine");
  });

  it("lets every signed-in user read every profile, including non-discoverable ones", async () => {
    const hidden = await w.alumni({ discoverable: false });
    const s = await w.student();
    expect(await s.count("profiles")).toBe(await w.admin.count("profiles"));
    expect(await s.one("profiles", { id: hidden.id })).toMatchObject({ id: hidden.id, discoverable: false });
    expect(await s.one("profiles", { id: "ar" })).toMatchObject({ kind: "official" });
  });

  it("shows anon nothing", async () => {
    expect(await w.anon.count("profiles")).toBe(0);
    expect(await w.anon.count("profile_badges")).toBe(0);
    expect(await w.anon.count("profile_private")).toBe(0);
  });

  it("denies direct inserts and deletes", async () => {
    const u = await w.user();
    await expect(u.insert("profiles", { user_id: u.userId, kind: "alumni", first_name: "Sneaky" })).rejects.toThrow("permission denied");
    const a = await w.alumni();
    await expect(a.delete("profiles", { id: a.id })).rejects.toThrow("permission denied");
    expect(await w.admin.count("profiles", { id: a.id })).toBe(1);
  });

  it("regenerates name and search when names change", async () => {
    const a = await w.alumni({ first_name: "Old", last_name: "Name" });
    await a.update("profiles", { first_name: " Zebulon", last_name: "Quixote" }, { id: a.id });
    const [row] = await a.sql(
      "select name, search @@ to_tsquery('simple', 'zebulon') as new_hit, search @@ to_tsquery('simple', 'old') as old_hit from public.profiles where id = $1",
      [a.id],
    );
    expect(row).toEqual({ name: "Zebulon Quixote", new_hit: true, old_hit: false });
  });

  it("indexes job, company and interests in search", async () => {
    const a = await w.alumni();
    await a.update("profiles", { job_title: "Volcanologist", company: "Magmaworks", interests: ["surf"] }, { id: a.id });
    const [row] = await a.sql(
      "select search @@ websearch_to_tsquery('english', 'magmaworks') as company, search @@ websearch_to_tsquery('english', 'volcanologist') as job, search @@ websearch_to_tsquery('english', 'surf') as interest from public.profiles where id = $1",
      [a.id],
    );
    expect(row).toEqual({ company: true, job: true, interest: true });
  });
});

describe("profile_private RLS", () => {
  it("is visible only to its owner", async () => {
    const a = await w.alumni({ student_id: "903111222" });
    const b = await w.alumni();
    expect(await a.select("profile_private")).toEqual([expect.objectContaining({ profile_id: a.id, student_id: "903111222" })]);
    expect(await b.one("profile_private", { profile_id: a.id })).toBeUndefined();
    expect(await b.count("profile_private")).toBe(1);
  });

  it("lets the owner edit student_id while unverified", async () => {
    const a = await w.alumni();
    expect(await a.update("profile_private", { student_id: "903999888" }, { profile_id: a.id })).toHaveLength(1);
    expect((await w.admin.one("profile_private", { profile_id: a.id }))?.student_id).toBe("903999888");
  });

  it("freezes student_id once verified", async () => {
    const a = await w.alumni({ student_id: "903111333" });
    await w.admin.update("profile_private", { verified_at: new Date().toISOString() }, { profile_id: a.id });
    expect(await a.update("profile_private", { student_id: "903999888" }, { profile_id: a.id })).toEqual([]);
    expect((await w.admin.one("profile_private", { profile_id: a.id }))?.student_id).toBe("903111333");
  });

  it("updates 0 rows of someone else's private row", async () => {
    const a = await w.alumni();
    const b = await w.alumni({ student_id: "903444555" });
    expect(await a.update("profile_private", { student_id: "903000001" }, { profile_id: b.id })).toEqual([]);
    expect((await w.admin.one("profile_private", { profile_id: b.id }))?.student_id).toBe("903444555");
  });

  it.each([
    ["verified_at", "2026-01-01T00:00:00Z"],
    ["profile_id", "priya"],
  ])("denies editing %s", async (col, value) => {
    const a = await w.alumni();
    await expect(a.update("profile_private", { [col]: value }, { profile_id: a.id })).rejects.toThrow("permission denied");
  });

  it("denies direct inserts and deletes", async () => {
    const a = await w.alumni();
    await expect(a.insert("profile_private", { profile_id: a.id, student_id: "12345" })).rejects.toThrow("permission denied");
    await expect(a.delete("profile_private", { profile_id: a.id })).rejects.toThrow("permission denied");
  });

  it("enforces the student ID format on edits", async () => {
    const a = await w.alumni();
    await expect(a.update("profile_private", { student_id: "12ab" }, { profile_id: a.id })).rejects.toThrow();
  });
});

describe("profile_badges RLS", () => {
  it("is readable by every signed-in user", async () => {
    const a = await w.alumni();
    const s = await w.student();
    expect((await s.select("profile_badges", { profile_id: a.id })).map((r) => r.badge)).toContain("alum");
  });

  it("can't be self-awarded, edited or removed", async () => {
    const a = await w.alumni();
    await expect(a.insert("profile_badges", { profile_id: a.id, badge: "connector" })).rejects.toThrow("row-level security");
    expect(await a.update("profile_badges", { badge: "verified" }, { profile_id: a.id })).toEqual([]);
    expect(await a.delete("profile_badges", { profile_id: a.id })).toEqual([]);
    expect((await w.admin.select("profile_badges", { profile_id: a.id })).map((r) => r.badge).sort()).toEqual(["alum", "og"]);
  });
});
