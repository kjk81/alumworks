import { describe, expect, it } from "vitest";
import type { Actor } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { connect, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const badgesOf = async (a: Actor) => (await w.admin.select("profile_badges", { profile_id: a.id })).map((r) => r.badge);
const roleOf = (g: string, a: Actor) => w.admin.one("group_members", { group_id: g, profile_id: a.id }).then((r) => r?.role ?? null);
const memberCount = (g: string) => w.admin.one("groups", { id: g }).then((r) => r?.member_count);
const join = (a: Actor, g: string) => a.rpc<boolean>("join_group", { p_group: g });
const chatMembers = async (g: string) => {
  const rows = await w.admin.sql("select m.profile_id from thread_members m join threads t on t.id = m.thread_id where t.group_id = $1 order by 1", [g]);
  return rows.map((r) => r.profile_id);
};

describe("create_group", () => {
  it("makes the creator owner, awards founder, opens a chat and counts the member", async () => {
    const a = await w.alumni();
    const g = await makeGroup(a, { p_name: "  Chess Club  ", p_topic: "chess", p_tags: ["chess", "coffee"] });
    expect(await w.admin.one("groups", { id: g })).toMatchObject({ name: "Chess Club", topic: "chess", tags: ["chess", "coffee"], created_by: a.id, member_count: 1, audience: "all", join_policy: "open" });
    expect(await roleOf(g, a)).toBe("owner");
    expect(await badgesOf(a)).toContain("founder");
    expect(await w.admin.one("threads", { group_id: g })).toMatchObject({ kind: "group" });
    expect(await chatMembers(g)).toEqual([a.id]);
  });

  it("stores an unknown topic as null", async () => {
    const g = await makeGroup(await w.alumni(), { p_topic: "underwater-basket-weaving" });
    expect((await w.admin.one("groups", { id: g }))?.topic).toBeNull();
  });

  it.each([
    ["student", "alumni"],
    ["alumni", "student"],
  ] as const)("a %s cannot create a group for %s", async (kind, audience) => {
    const a = kind === "student" ? await w.student() : await w.alumni();
    await expect(makeGroup(a, { p_audience: audience })).rejects.toThrow("You cannot create a group for that audience");
  });

  it("an official can create a group for any audience", async () => {
    const o = await w.official();
    for (const aud of ["all", "student", "alumni"]) expect(await makeGroup(o, { p_audience: aud })).toBeTruthy();
  });
});

describe("join_group", () => {
  it("joins an open group once", async () => {
    const g = await makeGroup(await w.alumni());
    const s = await w.student();
    expect(await join(s, g)).toBe(true);
    expect(await join(s, g)).toBe(false);
    expect(await roleOf(g, s)).toBe("member");
    expect(await memberCount(g)).toBe(2);
  });

  it("invite-only groups need a pending invite, which joining accepts", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner, { p_join_policy: "invite" });
    const a = await w.alumni();
    await expect(join(a, g)).rejects.toThrow("This group is invite-only");
    expect(await owner.rpc("send_invites", { p_invitees: [a.id], p_group: g })).toBe(1);
    expect(await join(a, g)).toBe(true);
    expect(await w.admin.one("invites", { group_id: g, invitee_id: a.id })).toMatchObject({ status: "accepted" });
    expect((await w.admin.one("invites", { group_id: g, invitee_id: a.id }))?.responded_at).not.toBeNull();
  });

  it("a declined invite doesn't open an invite-only group", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner, { p_join_policy: "invite" });
    const a = await w.alumni();
    await owner.rpc("send_invites", { p_invitees: [a.id], p_group: g });
    const [inv] = await a.select("invites", { group_id: g });
    await a.rpc("respond_invite", { p_invite: inv.id, p_accept: false });
    await expect(join(a, g)).rejects.toThrow("This group is invite-only");
  });

  it("joining an open group also accepts a pending invite", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const a = await w.alumni();
    await owner.rpc("send_invites", { p_invitees: [a.id], p_group: g });
    await join(a, g);
    expect((await w.admin.one("invites", { group_id: g, invitee_id: a.id }))?.status).toBe("accepted");
  });

  it.each([
    ["student", "alumni", "This group is for alumni only"],
    ["alumni", "student", "This group is for students only"],
  ] as const)("a %s can't join a %s group", async (kind, audience, msg) => {
    const creator = audience === "student" ? await w.student() : await w.alumni();
    const g = await makeGroup(creator, { p_audience: audience });
    const a = kind === "student" ? await w.student() : await w.alumni();
    await expect(join(a, g)).rejects.toThrow(msg);
  });

  it("an official can join any audience", async () => {
    const g = await makeGroup(await w.student(), { p_audience: "student" });
    expect(await join(await w.official(), g)).toBe(true);
  });

  it("rejects unknown groups and missing profiles", async () => {
    await expect(join(await w.alumni(), "nope")).rejects.toThrow("Unknown group");
    const g = await makeGroup(await w.alumni());
    await expect(join(await w.user(), g)).rejects.toThrow("No profile");
  });
});

describe("join_groups", () => {
  it("joins what it can, counts only new joins, and reports why the rest failed", async () => {
    const owner = await w.alumni();
    const [open1, open2, already, inviteOnly, alumniOnly] = [
      await makeGroup(owner), await makeGroup(owner), await makeGroup(owner),
      await makeGroup(owner, { p_join_policy: "invite" }), await makeGroup(owner, { p_audience: "alumni" }),
    ];
    const s = await w.student();
    await join(s, already);
    expect(await s.rpc("join_groups", { p_groups: [open1, open2, already, inviteOnly, alumniOnly, "nope"] })).toEqual({
      joined: 2,
      failed: [
        { group_id: inviteOnly, error: "This group is invite-only" },
        { group_id: alumniOnly, error: "This group is for alumni only" },
        { group_id: "nope", error: "Unknown group" },
      ],
    });
    const mine = (await w.admin.select("group_members", { profile_id: s.id })).map((r) => r.group_id).sort();
    expect(mine).toEqual([open1, open2, already].sort());
  });

  it("returns nothing joined for an empty or null list", async () => {
    const s = await w.student();
    expect(await s.rpc("join_groups", { p_groups: [] })).toEqual({ joined: 0, failed: [] });
    expect(await s.rpc("join_groups", { p_groups: null })).toEqual({ joined: 0, failed: [] });
  });

  it("raises No profile instead of reporting it per group", async () => {
    const g = await makeGroup(await w.alumni());
    await expect((await w.user()).rpc("join_groups", { p_groups: [g] })).rejects.toThrow("No profile");
  });
});

describe("leave_group", () => {
  async function setJoined(g: string, a: Actor, iso: string) {
    await w.admin.update("group_members", { joined_at: iso }, { group_id: g, profile_id: a.id });
  }

  it("a member leaves and the count drops", async () => {
    const g = await makeGroup(await w.alumni());
    const a = await w.alumni();
    await join(a, g);
    await a.rpc("leave_group", { p_group: g });
    expect(await roleOf(g, a)).toBeNull();
    expect(await memberCount(g)).toBe(1);
  });

  it("an owner leaving hands ownership to the oldest admin, even over older members", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [oldMember, newAdmin, oldAdmin] = [await w.alumni(), await w.alumni(), await w.alumni()];
    for (const a of [oldMember, newAdmin, oldAdmin]) await join(a, g);
    await setJoined(g, oldMember, "2020-01-01T00:00:00Z");
    await setJoined(g, oldAdmin, "2022-01-01T00:00:00Z");
    await setJoined(g, newAdmin, "2024-01-01T00:00:00Z");
    for (const a of [newAdmin, oldAdmin]) await owner.rpc("set_member_role", { p_group: g, p_profile: a.id, p_role: "admin" });
    await owner.rpc("leave_group", { p_group: g });
    expect([await roleOf(g, oldAdmin), await roleOf(g, newAdmin), await roleOf(g, oldMember), await roleOf(g, owner)]).toEqual(["owner", "admin", "member", null]);
  });

  it("without admins, the oldest member becomes owner", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [newer, older] = [await w.alumni(), await w.alumni()];
    await join(newer, g);
    await join(older, g);
    await setJoined(g, older, "2020-01-01T00:00:00Z");
    await setJoined(g, newer, "2021-01-01T00:00:00Z");
    await owner.rpc("leave_group", { p_group: g });
    expect([await roleOf(g, older), await roleOf(g, newer)]).toEqual(["owner", "member"]);
  });

  it("the last owner leaving empties the group", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    await owner.rpc("leave_group", { p_group: g });
    expect(await w.admin.count("group_members", { group_id: g })).toBe(0);
    expect(await memberCount(g)).toBe(0);
  });

  it("requires a profile", async () => {
    const g = await makeGroup(await w.alumni());
    await expect((await w.user()).rpc("leave_group", { p_group: g })).rejects.toThrow("No profile");
  });
});

describe("set_member_role", () => {
  it("the owner promotes and demotes members", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const a = await w.alumni();
    await join(a, g);
    await owner.rpc("set_member_role", { p_group: g, p_profile: a.id, p_role: "admin" });
    expect(await roleOf(g, a)).toBe("admin");
    await owner.rpc("set_member_role", { p_group: g, p_profile: a.id, p_role: "member" });
    expect(await roleOf(g, a)).toBe("member");
  });

  it.each(["admin", "member", "stranger"] as const)("a %s can't change roles", async (who) => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [caller, target] = [await w.alumni(), await w.alumni()];
    await join(target, g);
    if (who !== "stranger") {
      await join(caller, g);
      await owner.rpc("set_member_role", { p_group: g, p_profile: caller.id, p_role: who });
    }
    await expect(caller.rpc("set_member_role", { p_group: g, p_profile: target.id, p_role: "admin" })).rejects.toThrow("Only the owner can change roles");
    expect(await roleOf(g, target)).toBe("member");
  });

  it.each(["owner", "moderator", null])("rejects role %s", async (role) => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const a = await w.alumni();
    await join(a, g);
    await expect(owner.rpc("set_member_role", { p_group: g, p_profile: a.id, p_role: role })).rejects.toThrow("Role must be admin or member");
    expect(await roleOf(g, a)).toBe("member");
  });

  it("can't demote the owner", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    await owner.rpc("set_member_role", { p_group: g, p_profile: owner.id, p_role: "member" });
    expect(await roleOf(g, owner)).toBe("owner");
  });
});

describe("remove_group_member", () => {
  async function setup() {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [admin, member, target] = [await w.alumni(), await w.alumni(), await w.alumni()];
    for (const a of [admin, member, target]) await join(a, g);
    await owner.rpc("set_member_role", { p_group: g, p_profile: admin.id, p_role: "admin" });
    return { g, owner, admin, member, target };
  }

  it.each(["owner", "admin"] as const)("the %s can remove a member", async (who) => {
    const s = await setup();
    await s[who].rpc("remove_group_member", { p_group: s.g, p_profile: s.target.id });
    expect(await roleOf(s.g, s.target)).toBeNull();
    expect(await memberCount(s.g)).toBe(3);
  });

  it("a plain member can't remove anyone", async () => {
    const s = await setup();
    await expect(s.member.rpc("remove_group_member", { p_group: s.g, p_profile: s.target.id })).rejects.toThrow("Only owners and admins can remove members");
    expect(await roleOf(s.g, s.target)).toBe("member");
  });

  it("a non-member can't remove anyone", async () => {
    const s = await setup();
    const stranger = await w.alumni();
    await expect(stranger.rpc("remove_group_member", { p_group: s.g, p_profile: s.target.id })).rejects.toThrow("Only owners and admins can remove members");
    expect(await roleOf(s.g, s.target)).toBe("member");
  });

  it("nobody can remove the owner", async () => {
    const s = await setup();
    await s.admin.rpc("remove_group_member", { p_group: s.g, p_profile: s.owner.id });
    await s.owner.rpc("remove_group_member", { p_group: s.g, p_profile: s.owner.id });
    expect(await roleOf(s.g, s.owner)).toBe("owner");
  });
});

describe("group chat", () => {
  it("thread membership follows join, leave and removal", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [a, b] = [await w.alumni(), await w.alumni()];
    await join(a, g);
    await join(b, g);
    expect(await chatMembers(g)).toEqual([owner.id, a.id, b.id].sort());
    await a.rpc("leave_group", { p_group: g });
    await owner.rpc("remove_group_member", { p_group: g, p_profile: b.id });
    expect(await chatMembers(g)).toEqual([owner.id]);
    expect(await w.admin.count("threads", { group_id: g })).toBe(1);
  });
});

describe("groups RLS", () => {
  it("audience-hidden groups are invisible unless you're a member", async () => {
    const owner = await w.alumni();
    const alumniOnly = await makeGroup(owner, { p_audience: "alumni" });
    const narrowed = await makeGroup(owner);
    const [member, other] = [await w.student(), await w.student()];
    await join(member, narrowed);
    await owner.update("groups", { audience: "alumni" }, { id: narrowed });
    const sees = (a: Actor) => a.count("groups", { id: [alumniOnly, narrowed] });
    expect(await sees(other)).toBe(0);
    expect(await sees(member)).toBe(1);
    expect(await sees(await w.alumni())).toBe(2);
    expect(await sees(await w.official())).toBe(2);
  });

  it("only the owner or an admin can update; only the owner can delete", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [admin, member, stranger] = [await w.alumni(), await w.alumni(), await w.alumni()];
    await join(admin, g);
    await join(member, g);
    await owner.rpc("set_member_role", { p_group: g, p_profile: admin.id, p_role: "admin" });
    expect(await member.update("groups", { name: "Member" }, { id: g })).toEqual([]);
    expect(await stranger.update("groups", { name: "Stranger" }, { id: g })).toEqual([]);
    expect(await admin.update("groups", { name: "Admin" }, { id: g })).toHaveLength(1);
    expect(await owner.update("groups", { description: "Owner" }, { id: g })).toHaveLength(1);
    expect(await w.admin.one("groups", { id: g })).toMatchObject({ name: "Admin", description: "Owner" });
    expect(await admin.delete("groups", { id: g })).toEqual([]);
    expect(await member.delete("groups", { id: g })).toEqual([]);
    expect(await owner.delete("groups", { id: g })).toHaveLength(1);
    expect(await w.admin.count("groups", { id: g })).toBe(0);
  });

  it("denies direct inserts and protected columns", async () => {
    const a = await w.alumni();
    const g = await makeGroup(a);
    await expect(a.insert("groups", { name: "Sneaky" })).rejects.toThrow("permission denied");
    await expect(a.insert("group_members", { group_id: g, profile_id: (await w.alumni()).id })).rejects.toThrow("permission denied");
    await expect(a.update("group_members", { role: "member" }, { group_id: g })).rejects.toThrow("permission denied");
    await expect(a.update("groups", { member_count: 999 }, { id: g })).rejects.toThrow("permission denied");
    await expect(a.update("groups", { created_by: null }, { id: g })).rejects.toThrow("permission denied");
  });

  it("a student owner can't move their group to the alumni audience", async () => {
    const s = await w.student();
    const g = await makeGroup(s);
    await expect(s.update("groups", { audience: "alumni" }, { id: g })).rejects.toThrow("new row violates row-level security policy");
    expect(await s.update("groups", { audience: "student" }, { id: g })).toHaveLength(1);
  });
});

describe("recommend_groups", () => {
  it("explains picks and leaves out joined, audience-excluded and uninvited invite-only groups", async () => {
    const me = await w.alumni({ interests: ["tennis"], down_for: ["chess"], city: "ATL" });
    const owner = await w.alumni({ city: "SEA" });
    const [f1, f2, f3] = [await w.alumni(), await w.alumni(), await w.alumni()];
    for (const f of [f1, f2, f3]) await connect(me, f);
    const g = {
      tennis: await makeGroup(owner, { p_topic: "tennis", p_city: "NYC" }),
      chess: await makeGroup(owner, { p_tags: ["chess"], p_city: "NYC" }),
      near: await makeGroup(owner, { p_city: "ATL" }),
      oneFriend: await makeGroup(owner, { p_city: "BOS" }),
      twoFriends: await makeGroup(owner, { p_city: "BOS" }),
      invited: await makeGroup(owner, { p_city: "BOS", p_join_policy: "invite" }),
      uninvited: await makeGroup(owner, { p_city: "ATL", p_topic: "tennis", p_join_policy: "invite" }),
      joined: await makeGroup(owner, { p_city: "ATL", p_topic: "tennis" }),
      studentsOnly: await makeGroup(await w.student(), { p_city: "ATL", p_topic: "tennis", p_audience: "student" }),
    };
    await join(f1, g.oneFriend);
    await join(f2, g.twoFriends);
    await join(f3, g.twoFriends);
    await owner.rpc("send_invites", { p_invitees: [me.id], p_group: g.invited });
    await join(me, g.joined);

    const recs = await me.rows("recommend_groups", { p_lim: 50 });
    const reasons = Object.fromEntries(recs.map((r) => [r.id, r.reasons]));
    expect(reasons[g.tennis]).toEqual(["Matches Tennis"]);
    expect(reasons[g.chess]).toEqual(["Matches Chess"]);
    expect(reasons[g.near]).toEqual(["Near you"]);
    expect(reasons[g.oneFriend]).toEqual(["1 connection is a member"]);
    expect(reasons[g.twoFriends]).toEqual(["2 connections are members"]);
    expect(reasons[g.invited]).toEqual(["You were invited"]);
    expect(recs.find((r) => r.id === g.twoFriends)?.friends).toBe(2);
    for (const id of [g.uninvited, g.joined, g.studentsOnly]) expect(reasons).not.toHaveProperty(id);
  });

  it("respects the limit and sorts by score", async () => {
    const recs = await (await w.alumni({ interests: ["tennis"] })).rows("recommend_groups", { p_lim: 3 });
    expect(recs).toHaveLength(3);
    const scores = recs.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});
