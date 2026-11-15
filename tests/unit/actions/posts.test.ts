import { describe, expect, it } from "vitest";
import { comment, createPost, deleteComment, deletePost, react } from "@/app/actions/posts";
import { ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("createPost", () => {
  it("maps an opportunity with every field", async () => {
    const { sb, me } = asPersona("alumni");
    sb.onTable("posts", ok({ id: "j-new" }));
    const res = await createPost({
      kind: "opportunity", title: "ML Intern", body: "b", audience: "student", city: "SEA", oppType: "internship", company: "Helio",
      locationText: "Seattle", remote: true, applyUrl: "https://apply", expiresAt: "2027-01-01T00:00:00Z",
    });
    expect(res).toEqual({ ok: true, data: "j-new" });
    const q = sb.queries("posts", "insert")[0];
    expect(q.payload).toEqual({
      author_id: me, kind: "opportunity", title: "ML Intern", body: "b", audience: "student", city: "SEA", group_id: null, event_id: null,
      opp_type: "internship", company: "Helio", location_text: "Seattle", remote: true, apply_url: "https://apply", expires_at: "2027-01-01T00:00:00Z",
      activity: null, happens_at: null,
    });
    expect(q).toMatchObject({ columns: "id", single: "single" });
  });

  it("maps a looking-for-people post tied to an event and group", async () => {
    const { sb } = asPersona("student");
    await createPost({ kind: "lfg", title: "Who's in?", activity: "tennis", happensAt: "2026-11-22T14:00:00Z", groupId: "i3", eventId: "i0" });
    expect(sb.queries("posts", "insert")[0].payload).toMatchObject({ kind: "lfg", activity: "tennis", happens_at: "2026-11-22T14:00:00Z", group_id: "i3", event_id: "i0" });
  });

  it("always writes the caller as author, whatever the input claims", async () => {
    const { sb, me } = asPersona("student");
    await createPost({ kind: "discussion", title: "t", author_id: "someone-else" } as never);
    expect(sb.queries("posts", "insert")[0].payload).toMatchObject({ author_id: me });
  });

  it("rejects a non-https apply link before inserting", async () => {
    const { sb } = asPersona("alumni");
    expect(await createPost({ kind: "opportunity", title: "t", oppType: "internship", applyUrl: "javascript:alert(1)" })).toEqual({
      ok: false, error: "Apply link must be an https:// link",
    });
    expect(sb.queries("posts")).toHaveLength(0);
  });
});

describe("deletePost / deleteComment", () => {
  it.each([
    ["deletePost", () => deletePost("p4"), "posts", "Post not found, or it isn't yours"],
    ["deleteComment", () => deleteComment(7), "post_comments", "Comment not found, or it isn't yours"],
  ] as const)("%s errors when nothing was deleted", async (_l, call, table, error) => {
    const { sb } = asPersona("student");
    sb.onTable(table, ok([]));
    expect(await call()).toEqual({ ok: false, error });
  });
});

describe("react", () => {
  it("upserts and ignores duplicates when turning a reaction on", async () => {
    const { sb } = asPersona("student");
    await react("p4", "in");
    expect(sb.queries("post_reactions", "upsert")[0].options).toEqual({ ignoreDuplicates: true });
  });

  it("deletes only the caller's reaction of that kind when turning it off", async () => {
    const { sb, me } = asPersona("student");
    await react("p4", "interested", false);
    const q = sb.queries("post_reactions", "delete")[0];
    expect(q.filters).toEqual([
      { op: "eq", args: ["post_id", "p4"] },
      { op: "eq", args: ["profile_id", me] },
      { op: "eq", args: ["kind", "interested"] },
    ]);
  });
});

describe("comment", () => {
  it("threads a reply under its parent", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("post_comments", ok({ id: 12 }));
    expect(await comment("p4", "reply", 3)).toEqual({ ok: true, data: 12 });
    expect(sb.queries("post_comments", "insert")[0].payload).toMatchObject({ parent_id: 3 });
  });

  it("keeps a parent id of 0 as a real id", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("post_comments", ok({ id: 1 }));
    await comment("p4", "reply", 0);
    expect(sb.queries("post_comments", "insert")[0].payload).toMatchObject({ parent_id: 0 });
  });
});
