import { describe, expect, it } from "vitest";
import { getPost, listPosts, myReactions } from "@/lib/queries/posts";
import { postRow } from "../../support/builders";
import { filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("listPosts", () => {
  it("builds the main feed: newest first, 30 per page, no group posts", async () => {
    const { sb } = asPersona("student");
    await listPosts();
    const q = sb.queries("posts")[0];
    expect(q.modifiers).toEqual([{ op: "order", args: ["created_at", { ascending: false }] }, { op: "limit", args: [30] }]);
    expect(q.filters).toEqual([{ op: "is", args: ["group_id", null] }, { op: "or", args: [expect.stringMatching(/^expires_at\.is\.null,expires_at\.gt\./)] }]);
  });

  it("shows a group's board instead of excluding group posts", async () => {
    const { sb } = asPersona("student");
    await listPosts({ groupId: "i3" });
    expect(sb.queries("posts")[0].filters).toEqual([{ op: "eq", args: ["group_id", "i3"] }, { op: "or", args: [expect.stringMatching(/^expires_at\.is\.null,expires_at\.gt\./)] }]);
  });

  it("composes the opportunities board filters and a cursor", async () => {
    const { sb } = asPersona("student");
    await listPosts({ kinds: ["opportunity"], oppTypes: ["internship", "co-op"], city: "ATL", q: "backend intern", before: "2026-11-10T00:00:00Z", limit: 10 });
    const q = sb.queries("posts")[0];
    expect(filterValue(q, "in", "kind")).toEqual(["opportunity"]);
    expect(filterValue(q, "in", "opp_type")).toEqual(["internship", "co-op"]);
    expect(filterValue(q, "eq", "city")).toBe("ATL");
    expect(filterValue(q, "lt", "created_at")).toBe("2026-11-10T00:00:00Z");
    expect(q.filters).toContainEqual({ op: "textSearch", args: ["search", "backend intern", { type: "websearch", config: "english" }] });
    expect(q.modifiers).toContainEqual({ op: "limit", args: [10] });
  });

  it("ignores empty kind and type lists rather than matching nothing", async () => {
    const { sb } = asPersona("student");
    await listPosts({ kinds: [], oppTypes: [], q: "", city: "" });
    expect(sb.queries("posts")[0].filters).toEqual([{ op: "is", args: ["group_id", null] }, { op: "or", args: [expect.stringMatching(/^expires_at\.is\.null,expires_at\.gt\./)] }]);
  });

  it("returns [] in demo mode", async () => {
    asPersona("demo");
    expect(await listPosts()).toEqual([]);
  });
});

describe("getPost", () => {
  it("returns the post with comments in order and my reactions", async () => {
    const { sb, me } = asPersona("student");
    sb.onTable("posts", ok(postRow({ id: "p4" })))
      .onTable("post_comments", ok([{ id: 1 }, { id: 2 }]))
      .onTable("post_reactions", ok([{ post_id: "p4", kind: "like" }]));
    expect(await getPost("p4")).toEqual({ post: postRow({ id: "p4" }), comments: [{ id: 1 }, { id: 2 }], mine: [{ post_id: "p4", kind: "like" }] });
    expect(filterValue(sb.queries("post_reactions")[0], "eq", "profile_id")).toBe(me);
    expect(sb.queries("post_comments")[0].modifiers).toEqual([{ op: "order", args: ["created_at"] }]);
  });

  it("matches no reactions when the viewer has no profile", async () => {
    const { sb } = asPersona("signedOut");
    sb.onTable("posts", ok(postRow()));
    await getPost("p4");
    expect(filterValue(sb.queries("post_reactions")[0], "eq", "profile_id")).toBe("");
  });

  it("is null for a post you can't see", async () => {
    const { sb } = asPersona("student");
    sb.onTable("posts", ok(null));
    expect(await getPost("hidden")).toBeNull();
  });
});

describe("myReactions", () => {
  it("fetches the caller's reactions for the given posts", async () => {
    const { sb, me } = asPersona("student");
    sb.onTable("post_reactions", ok([{ post_id: "p1", kind: "in" }]));
    expect(await myReactions(["p1", "p2"])).toEqual([{ post_id: "p1", kind: "in" }]);
    const q = sb.queries("post_reactions")[0];
    expect(filterValue(q, "eq", "profile_id")).toBe(me);
    expect(filterValue(q, "in", "post_id")).toEqual(["p1", "p2"]);
  });

  it("skips the query for an empty list or a missing profile", async () => {
    const a = asPersona("student");
    expect(await myReactions([])).toEqual([]);
    expect(a.sb.queries()).toHaveLength(0);
    const b = asPersona("noProfile");
    expect(await myReactions(["p1"])).toEqual([]);
    expect(b.sb.queries()).toHaveLength(0);
  });
});
