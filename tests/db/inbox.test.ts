import { describe, expect, it } from "vitest";
import type { Actor } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { G, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const RLS = "new row violates row-level security policy";
const start = (a: Actor, other: string, post?: string) => a.rpc<string>("start_thread", post ? { p_other: other, p_post: post } : { p_other: other });
const send = (a: Actor, thread: string, body = "Hi", o: Record<string, unknown> = {}) =>
  a.insert("messages", { thread_id: thread, sender_id: a.id, body, ...o });
const members = async (t: string) => (await w.admin.select("thread_members", { thread_id: t })).map((r) => r.profile_id).sort();

describe("start_thread", () => {
  it("finds or creates one direct thread per pair, from either side", async () => {
    const [a, b] = [await w.alumni(), await w.student()];
    const t = await start(a, b.id);
    expect(await start(a, b.id)).toBe(t);
    expect(await start(b, a.id)).toBe(t);
    expect(await w.admin.one("threads", { id: t })).toMatchObject({ kind: "direct", group_id: null, event_id: null, post_id: null });
    expect(await members(t)).toEqual([a.id, b.id].sort());
  });

  it("is separate from shared group chats and from other pairs", async () => {
    const [a, b, c] = [await w.alumni(), await w.alumni(), await w.alumni()];
    const g = await makeGroup(a);
    await b.rpc("join_group", { p_group: g });
    const ab = await start(a, b.id);
    expect(ab).not.toBe((await w.admin.one("threads", { group_id: g }))?.id);
    expect(await start(a, c.id)).not.toBe(ab);
  });

  it("can message unclaimed seed profiles", async () => {
    const a = await w.alumni();
    expect(await members(await start(a, "priya"))).toEqual([a.id, "priya"].sort());
  });

  it("notes the post it started from", async () => {
    const a = await w.student();
    const t = await start(a, "dana", "j3");
    expect((await w.admin.one("threads", { id: t }))?.post_id).toBe("j3");
  });

  it.each([
    ["yourself", (a: Actor) => [a.id], "You cannot message yourself"],
    ["an unknown profile", () => ["nobody"], "Unknown profile"],
    ["about a missing post", () => ["dana", "nope"], "Post not found"],
    ["about a post you can't see", () => ["ar", "p1"], "Post not found"],
  ] as const)("a student can't message %s", async (_, args, msg) => {
    const s = await w.student();
    const [other, post] = args(s);
    await expect(start(s, other, post)).rejects.toThrow(msg);
  });

  it("requires a profile", async () => {
    await expect(start(await w.user(), "priya")).rejects.toThrow("No profile");
  });
});

describe("messages", () => {
  it("members can send; outsiders and impersonators can't", async () => {
    const [a, b, outsider] = [await w.alumni(), await w.alumni(), await w.alumni()];
    const t = await start(a, b.id);
    expect(await send(a, t, "Hello")).toMatchObject([{ thread_id: t, sender_id: a.id, body: "Hello" }]);
    await expect(send(outsider, t)).rejects.toThrow(RLS);
    await expect(send(a, t, "Hi", { sender_id: b.id })).rejects.toThrow(RLS);
    await expect(send(a, t, "")).rejects.toThrow("violates check constraint");
    expect(await w.admin.count("messages", { thread_id: t })).toBe(1);
  });

  it("can't be backdated", async () => {
    const [a, b] = [await w.alumni(), await w.alumni()];
    const t = await start(a, b.id);
    await expect(send(a, t, "Hi", { created_at: "2000-01-01T00:00:00Z" })).rejects.toThrow("permission denied");
  });

  it("can't be edited or deleted", async () => {
    const [a, b] = [await w.alumni(), await w.alumni()];
    const t = await start(a, b.id);
    const [m] = await send(a, t);
    await expect(a.update("messages", { body: "Edited" }, { id: m.id })).rejects.toThrow("permission denied");
    await expect(a.delete("messages", { id: m.id })).rejects.toThrow("permission denied");
  });

  it("threads, members and messages are readable by members only", async () => {
    const [a, b, outsider] = [await w.alumni(), await w.alumni(), await w.alumni()];
    const t = await start(a, b.id);
    await send(a, t);
    await send(b, t);
    const reads = async (x: Actor) => [await x.count("threads", { id: t }), await x.count("thread_members", { thread_id: t }), await x.count("messages", { thread_id: t })];
    expect(await reads(a)).toEqual([1, 2, 2]);
    expect(await reads(b)).toEqual([1, 2, 2]);
    expect(await reads(outsider)).toEqual([0, 0, 0]);
    expect(await outsider.rpc("is_thread_member", { p_thread: t })).toBe(false);
    expect(await a.rpc("is_thread_member", { p_thread: t })).toBe(true);
  });

  it("denies direct thread and membership writes", async () => {
    const a = await w.alumni();
    await expect(a.insert("threads", { kind: "direct" })).rejects.toThrow("permission denied");
    await expect(a.insert("thread_members", { thread_id: "tg-i3", profile_id: a.id })).rejects.toThrow("permission denied");
  });

  it("seed group chat history is visible to claimed members and to new joiners", async () => {
    const ben = await w.claim("ben");
    expect(await ben.count("messages", { thread_id: "tg-i3" })).toBe(2);
    expect(await ben.count("thread_members", { thread_id: "tg-i3" })).toBe(4);
    expect(await send(ben, "tg-i3", "See you Sunday")).toHaveLength(1);
    const s = await w.student();
    expect(await s.count("messages", { thread_id: "tg-i3" })).toBe(0);
    await expect(send(s, "tg-i3")).rejects.toThrow(RLS);
    await s.rpc("join_group", { p_group: G.tennis });
    expect(await s.count("messages", { thread_id: "tg-i3" })).toBe(3);
    expect(await (await w.claim("s1")).count("messages", { thread_id: "tg-i3" })).toBe(0);
  });
});

describe("mark_thread_read", () => {
  it("updates only your own last_read_at", async () => {
    const [a, b, outsider] = [await w.alumni(), await w.alumni(), await w.alumni()];
    const t = await start(a, b.id);
    const state = () => w.admin.sql("select profile_id, last_read_at = now() as now, last_read_at = 'epoch' as epoch from thread_members where thread_id = $1", [t]);
    await outsider.rpc("mark_thread_read", { p_thread: t });
    expect((await state()).every((r) => r.epoch)).toBe(true);
    await a.rpc("mark_thread_read", { p_thread: t });
    const rows = Object.fromEntries((await state()).map((r) => [r.profile_id, r]));
    expect(rows[a.id]).toMatchObject({ now: true });
    expect(rows[b.id]).toMatchObject({ epoch: true });
  });
});

describe("mark_notifications_read", () => {
  async function seedNotes(a: Actor, n: number) {
    const rows = await w.admin.insert("notifications", Array.from({ length: n }, (_, i) => ({ profile_id: a.id, type: "test", title: `Note ${i}` })));
    return rows.map((r) => r.id as string);
  }
  const fresh = (a: Actor) => w.admin.select("notifications", { profile_id: a.id, is_new: true }).then((r) => r.map((x) => x.id).sort());

  it("marks only the given ids, and only yours", async () => {
    const [a, b] = [await w.alumni(), await w.alumni()];
    const [n1, n2, n3] = await seedNotes(a, 3);
    const [nb] = await seedNotes(b, 1);
    const before = await fresh(a);
    await a.rpc("mark_notifications_read", { p_ids: [n1, n3, nb] });
    expect(await fresh(a)).toEqual(before.filter((id) => id !== n1 && id !== n3));
    expect(await fresh(a)).toContain(n2);
    expect(await fresh(b)).toContain(nb);
  });

  it("without ids marks all of yours", async () => {
    const [a, b] = [await w.alumni(), await w.alumni()];
    await seedNotes(a, 2);
    const [nb] = await seedNotes(b, 1);
    await a.rpc("mark_notifications_read");
    expect(await fresh(a)).toEqual([]);
    expect(await fresh(b)).toContain(nb);
  });

  it("notifications are private and read-only", async () => {
    const [a, b] = [await w.alumni(), await w.alumni()];
    const [na] = await seedNotes(a, 1);
    expect(await b.count("notifications", { id: na })).toBe(0);
    expect(await a.count("notifications", { id: na })).toBe(1);
    await expect(a.update("notifications", { is_new: false }, { id: na })).rejects.toThrow("permission denied");
    await expect(a.insert("notifications", { profile_id: a.id, type: "x", title: "x" }, { returning: false })).rejects.toThrow("permission denied");
  });
});
