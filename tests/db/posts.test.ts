import { describe, expect, it } from "vitest";
import type { Actor, Row } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const RLS = "new row violates row-level security policy";
const KINDS = ["student", "alumni", "official"] as const;
const POST_KINDS = ["discussion", "lfg", "opportunity", "announcement"] as const;
const AUDIENCES = ["all", "student", "alumni"] as const;
type Kind = (typeof KINDS)[number];

const as = (k: Kind) => (k === "student" ? w.student() : k === "alumni" ? w.alumni() : w.official());
const post = (a: Actor, o: Row = {}) =>
  a.insert("posts", { author_id: a.id, kind: "discussion", title: "Hello", ...(o.kind === "opportunity" ? { opp_type: "internship" } : {}), ...o });
const newPost = async (a: Actor, o: Row = {}) => (await post(a, o))[0].id as string;
const comment = (a: Actor, postId: string, o: Row = {}) => a.insert("post_comments", { post_id: postId, author_id: a.id, body: "Nice", ...o });
const react = (a: Actor, postId: string, kind: string) => a.insert("post_reactions", { post_id: postId, profile_id: a.id, kind });
const counters = (id: string) => w.admin.one("posts", { id }).then((r) => ({ like: r?.like_count, in: r?.in_count, interested: r?.interested_count, comments: r?.comment_count }));

describe("can_post", () => {
  const cases = KINDS.flatMap((k) =>
    POST_KINDS.flatMap((pk) =>
      AUDIENCES.map((aud) => [k, pk, aud, (aud === "all" || aud === k || k === "official") && (pk === "discussion" || pk === "lfg" || k !== "student")] as const),
    ),
  );

  it.each(cases)("%s posting %s for %s -> allowed: %s", async (kind, postKind, audience, allowed) => {
    const a = await as(kind);
    const attempt = post(a, { kind: postKind, audience });
    if (allowed) expect(await attempt).toMatchObject([{ author_id: a.id, kind: postKind, audience }]);
    else await expect(attempt).rejects.toThrow(RLS);
  });

  it.each([
    ["member", "discussion", true],
    ["member", "opportunity", true],
    ["non-member", "discussion", false],
    ["non-member", "lfg", false],
  ] as const)("a %s posting %s in a group -> allowed: %s", async (who, kind, allowed) => {
    const g = await makeGroup(await w.alumni());
    const a = await w.alumni();
    if (who === "member") await a.rpc("join_group", { p_group: g });
    const attempt = post(a, { kind, group_id: g });
    if (allowed) expect(await attempt).toHaveLength(1);
    else await expect(attempt).rejects.toThrow(RLS);
  });

  it("can't post as someone else or without a profile", async () => {
    const a = await w.alumni();
    await expect(post(a, { author_id: (await w.alumni()).id })).rejects.toThrow(RLS);
    const u = await w.user();
    await expect(u.insert("posts", { author_id: a.id, kind: "discussion", title: "x" })).rejects.toThrow(RLS);
  });

  it("opportunities need an opp_type", async () => {
    const a = await w.alumni();
    await expect(a.insert("posts", { author_id: a.id, kind: "opportunity", title: "Job" })).rejects.toThrow("violates check constraint");
    expect(await post(a, { kind: "opportunity", opp_type: "mentorship", company: "Acme" })).toHaveLength(1);
  });

  it("protects counters and ownership on update", async () => {
    const a = await w.alumni();
    const id = await newPost(a);
    for (const patch of [{ like_count: 5 }, { comment_count: 5 }, { kind: "announcement" }, { author_id: (await w.alumni()).id }, { group_id: null }]) {
      await expect(a.update("posts", patch, { id })).rejects.toThrow("permission denied");
    }
  });
});

describe("insert columns", () => {
  it.each([
    ["posts", { like_count: 500 }],
    ["posts", { comment_count: 500 }],
    ["posts", { interested_count: 500 }],
    ["posts", { created_at: "2099-01-01T00:00:00Z" }],
    ["post_comments", { created_at: "2099-01-01T00:00:00Z" }],
  ] as const)("can't forge %s %j", async (table, forged) => {
    const a = await w.alumni();
    const attempt = table === "posts" ? post(a, forged) : comment(a, await newPost(a), forged);
    await expect(attempt).rejects.toThrow("permission denied");
  });
});

describe("posts RLS", () => {
  it.each([
    ["alumni", { student: 0, alumni: 1, official: 1 }],
    ["student", { student: 1, alumni: 0, official: 1 }],
    ["all", { student: 1, alumni: 1, official: 1 }],
  ] as const)("%s-audience posts are visible to %j", async (audience, expected) => {
    const author = audience === "student" ? await w.student() : await w.alumni();
    const id = await newPost(author, { audience });
    const seen: Record<string, number> = {};
    for (const k of KINDS) seen[k] = await (await as(k)).count("posts", { id });
    expect(seen).toEqual(expected);
  });

  it("group posts are visible to members only, and always to their author", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [author, member] = [await w.alumni(), await w.student()];
    await author.rpc("join_group", { p_group: g });
    await member.rpc("join_group", { p_group: g });
    const id = await newPost(author, { group_id: g });
    expect([await owner.count("posts", { id }), await member.count("posts", { id })]).toEqual([1, 1]);
    expect([await (await w.alumni()).count("posts", { id }), await (await w.official()).count("posts", { id })]).toEqual([0, 0]);
    await author.rpc("leave_group", { p_group: g });
    expect(await author.count("posts", { id })).toBe(1);
  });

  it("only the author can update, and only to values they could post", async () => {
    const a = await w.alumni();
    const id = await newPost(a, { kind: "opportunity" });
    expect(await (await w.alumni()).update("posts", { title: "Hijacked" }, { id })).toEqual([]);
    expect(await a.update("posts", { title: "Edited", opp_type: "co-op" }, { id })).toMatchObject([{ title: "Edited", opp_type: "co-op" }]);
    await expect(a.update("posts", { audience: "student" }, { id })).rejects.toThrow(RLS);
    await expect(a.update("posts", { opp_type: null }, { id })).rejects.toThrow("violates check constraint");
    const s = await w.student();
    const sid = await newPost(s, { audience: "student" });
    await expect(s.update("posts", { audience: "alumni" }, { id: sid })).rejects.toThrow(RLS);
    expect(await s.update("posts", { audience: "all" }, { id: sid })).toHaveLength(1);
  });

  it("an author who left the group can no longer edit its post", async () => {
    const g = await makeGroup(await w.alumni());
    const a = await w.alumni();
    await a.rpc("join_group", { p_group: g });
    const id = await newPost(a, { group_id: g });
    await a.rpc("leave_group", { p_group: g });
    await expect(a.update("posts", { title: "Edit" }, { id })).rejects.toThrow(RLS);
  });

  it("only the author can delete", async () => {
    const a = await w.alumni();
    const id = await newPost(a);
    expect(await (await w.alumni()).delete("posts", { id })).toEqual([]);
    expect(await a.delete("posts", { id })).toHaveLength(1);
    expect(await w.admin.count("posts", { id })).toBe(0);
  });
});

describe("comments", () => {
  it("threads one level deep and keeps comment_count in sync", async () => {
    const a = await w.alumni();
    const id = await newPost(a);
    const s = await w.student();
    const [top] = await comment(s, id);
    const [reply] = await comment(a, id, { parent_id: top.id });
    const [nested] = await comment(s, id, { parent_id: reply.id });
    expect([reply.parent_id, nested.parent_id]).toEqual([top.id, top.id]);
    expect((await counters(id)).comments).toBe(3);
    expect(await a.delete("post_comments", { id: nested.id })).toEqual([]);
    expect(await a.delete("post_comments", { id: reply.id })).toHaveLength(1);
    expect((await counters(id)).comments).toBe(2);
    expect(await s.delete("post_comments", { id: top.id })).toHaveLength(1);
    expect(await w.admin.count("post_comments", { post_id: id })).toBe(0);
    expect((await counters(id)).comments).toBe(0);
  });

  it("rejects a reply to another post's comment", async () => {
    const a = await w.alumni();
    const [p1, p2] = [await newPost(a), await newPost(a)];
    const [c] = await comment(a, p1);
    await expect(comment(a, p2, { parent_id: c.id })).rejects.toThrow("Reply must be on the same post");
    await expect(comment(a, p2, { parent_id: "999999999" })).rejects.toThrow("Reply must be on the same post");
  });

  it("you can only comment as yourself on posts you can see", async () => {
    const a = await w.alumni();
    const id = await newPost(a, { audience: "alumni" });
    const s = await w.student();
    await expect(comment(s, id)).rejects.toThrow(RLS);
    await expect(comment(a, id, { author_id: (await w.alumni()).id })).rejects.toThrow(RLS);
    await comment(a, id);
    expect(await s.count("post_comments", { post_id: id })).toBe(0);
    expect(await (await w.alumni()).count("post_comments", { post_id: id })).toBe(1);
  });
});

describe("reactions", () => {
  it("like, in and interested counters go up and down", async () => {
    const a = await w.alumni();
    const id = await newPost(a, { kind: "lfg", activity: "tennis" });
    const s = await w.student();
    await react(s, id, "like");
    await react(a, id, "like");
    await react(s, id, "in");
    await react(s, id, "interested");
    expect(await counters(id)).toMatchObject({ like: 2, in: 1, interested: 1 });
    await expect(react(s, id, "like")).rejects.toThrow("duplicate key");
    expect(await s.delete("post_reactions", { post_id: id, profile_id: s.id, kind: ["like", "in"] })).toHaveLength(2);
    expect(await counters(id)).toMatchObject({ like: 1, in: 0, interested: 1 });
    await expect(react(s, id, "love")).rejects.toThrow("violates check constraint");
  });

  it("you can only react as yourself to posts you can see, and only remove your own", async () => {
    const a = await w.alumni();
    const hidden = await newPost(a, { audience: "alumni" });
    const s = await w.student();
    await expect(react(s, hidden, "like")).rejects.toThrow(RLS);
    const id = await newPost(a);
    await expect(s.insert("post_reactions", { post_id: id, profile_id: a.id, kind: "like" })).rejects.toThrow(RLS);
    await react(s, id, "like");
    expect(await a.delete("post_reactions", { post_id: id, profile_id: s.id })).toEqual([]);
    expect((await counters(id)).like).toBe(1);
    expect(await (await w.student()).count("post_reactions", { post_id: hidden })).toBe(0);
  });
});
