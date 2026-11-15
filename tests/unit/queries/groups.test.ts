import { describe, expect, it, vi } from "vitest";
import { getGroup, myGroups, recommendGroups } from "@/lib/queries/groups";
import { groupRow } from "../../support/builders";
import { filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("recommendGroups", () => {
  it("passes the onboarding limit", async () => {
    const { sb } = asPersona("student");
    sb.onRpc("recommend_groups", ok([{ id: "i3", reasons: ["Matches Tennis"] }]));
    expect(await recommendGroups(4)).toEqual([{ id: "i3", reasons: ["Matches Tennis"] }]);
    expect(sb.rpcCalls("recommend_groups")[0].args).toEqual({ p_lim: 4 });
  });

  it("defaults to 8 picks and falls back to [] in demo mode", async () => {
    const { sb } = asPersona("student");
    await recommendGroups();
    expect(sb.rpcCalls("recommend_groups")[0].args).toEqual({ p_lim: 8 });
    asPersona("demo");
    expect(await recommendGroups()).toEqual([]);
  });
});

describe("getGroup", () => {
  it("assembles the group page: members with roles, upcoming meetups, my role, chat", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-15T12:00:00Z"), toFake: ["Date"] });
    const { sb } = asPersona("student");
    sb.onTable("groups", ok(groupRow({ id: "i3" })))
      .onTable("group_members", ok([{ role: "owner", profile: { id: "aisha", name: "Aisha Bello" } }]))
      .onTable("events", ok([{ id: "occ1", title: "Sunday doubles" }]))
      .onRpc("my_group_role", ok("member"))
      .onTable("threads", ok({ id: "tg-i3" }));
    const res = await getGroup("i3", 10);
    expect(res).toEqual({
      group: groupRow({ id: "i3" }),
      members: [{ id: "aisha", name: "Aisha Bello", role: "owner" }],
      upcoming: [{ id: "occ1", title: "Sunday doubles" }],
      myRole: "member",
      threadId: "tg-i3",
    });
    const members = sb.queries("group_members")[0];
    expect(members.modifiers).toEqual([{ op: "order", args: ["joined_at"] }, { op: "limit", args: [10] }]);
    const events = sb.queries("events")[0];
    expect(filterValue(events, "is", "cancelled_at")).toBeNull();
    expect(filterValue(events, "gte", "starts_at")).toBe("2026-11-15T12:00:00.000Z");
  });

  it("returns null for a group you can't see", async () => {
    const { sb } = asPersona("student");
    sb.onTable("groups", ok(null));
    expect(await getGroup("hidden")).toBeNull();
  });

  it("reports a null role and chat for non-members", async () => {
    const { sb } = asPersona("student");
    sb.onTable("groups", ok(groupRow()));
    expect(await getGroup("g1")).toMatchObject({ myRole: null, threadId: null, members: [], upcoming: [] });
  });
});

describe("myGroups", () => {
  it("lists your memberships with roles", async () => {
    const { sb, me } = asPersona("alumni");
    sb.onTable("group_members", ok([{ role: "admin", group: groupRow() }]));
    expect(await myGroups()).toEqual([{ role: "admin", group: groupRow() }]);
    expect(filterValue(sb.queries("group_members")[0], "eq", "profile_id")).toBe(me);
  });

  it("is empty without a profile", async () => {
    asPersona("noProfile");
    expect(await myGroups()).toEqual([]);
  });
});
