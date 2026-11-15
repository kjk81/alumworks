import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Actor } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { inDays, makeEvent, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const badgesOf = async (a: Actor) => (await w.admin.select("profile_badges", { profile_id: a.id })).map((r) => r.badge);
const counts = (e: string) => w.admin.one("events", { id: e }).then((r) => ({ going: r?.going_count, maybe: r?.maybe_count }));
const statusOf = (e: string, a: Actor) => w.admin.one("event_attendees", { event_id: e, profile_id: a.id }).then((r) => r?.status ?? null);
const rsvp = (a: Actor, e: string, status: string) => a.rpc<string>("rsvp", { p_event: e, p_status: status });
const inChat = async (e: string, a: Actor) =>
  (await w.admin.sql("select 1 from thread_members m join threads t on t.id = m.thread_id where t.event_id = $1 and m.profile_id = $2", [e, a.id])).length > 0;
const cancel = (host: Actor, e: string) => host.update("events", { cancelled_at: new Date().toISOString() }, { id: e });

async function groupWith(roles: { admin?: Actor; members?: Actor[] } = {}) {
  const owner = await w.alumni();
  const g = await makeGroup(owner);
  for (const m of [...(roles.members ?? []), ...(roles.admin ? [roles.admin] : [])]) await m.rpc("join_group", { p_group: g });
  if (roles.admin) await owner.rpc("set_member_role", { p_group: g, p_profile: roles.admin.id, p_role: "admin" });
  return { g, owner };
}

describe("create_event", () => {
  it("RSVPs the host going and awards the host badge", async () => {
    const a = await w.alumni();
    const e = await makeEvent(a, { p_title: "  Trivia  ", p_capacity: 10 });
    expect(await w.admin.one("events", { id: e })).toMatchObject({ title: "Trivia", host_id: a.id, going_count: 1, maybe_count: 0, source: "swarm", capacity: 10 });
    expect(await statusOf(e, a)).toBe("going");
    expect(await badgesOf(a)).toContain("host");
    expect(await inChat(e, a)).toBe(true);
  });

  it("group events need the host to be a member", async () => {
    const { g } = await groupWith();
    const a = await w.alumni();
    await expect(makeEvent(a, { p_group_id: g })).rejects.toThrow("Join the group to host its events");
    await a.rpc("join_group", { p_group: g });
    expect(await makeEvent(a, { p_group_id: g, p_visibility: "group" })).toBeTruthy();
  });

  it.each([
    ["student", "alumni"],
    ["alumni", "student"],
  ] as const)("a %s can't host for %s", async (kind, audience) => {
    const a = kind === "student" ? await w.student() : await w.alumni();
    await expect(makeEvent(a, { p_audience: audience })).rejects.toThrow("You cannot host an event for that audience");
  });

  it("requires a profile", async () => {
    await expect(makeEvent(await w.user())).rejects.toThrow("No profile");
  });
});

describe("rsvp", () => {
  it("moves between going, maybe and none and keeps both counters in sync", async () => {
    const e = await makeEvent(await w.alumni());
    const s = await w.student();
    const steps: [string, string | null, number, number][] = [
      ["going", "going", 2, 0],
      ["going", "going", 2, 0],
      ["maybe", "maybe", 1, 1],
      ["maybe", "maybe", 1, 1],
      ["going", "going", 2, 0],
      ["none", null, 1, 0],
      ["none", null, 1, 0],
      ["maybe", "maybe", 1, 1],
      ["none", null, 1, 0],
    ];
    for (const [status, stored, going, maybe] of steps) {
      expect(await rsvp(s, e, status)).toBe(status);
      expect([await statusOf(e, s), await counts(e)]).toEqual([stored, { going, maybe }]);
    }
  });

  it.each(["yes", "Going", ""])("rejects status %j", async (status) => {
    const e = await makeEvent(await w.alumni());
    await expect(rsvp(await w.student(), e, status)).rejects.toThrow("Status must be going, maybe or none");
  });

  it("hides unknown and invisible events", async () => {
    const e = await makeEvent(await w.alumni(), { p_visibility: "private" });
    const s = await w.student();
    await expect(rsvp(s, "nope", "going")).rejects.toThrow("Event not found");
    await expect(rsvp(s, e, "going")).rejects.toThrow("Event not found");
    await expect(rsvp(s, e, "none")).rejects.toThrow("Event not found");
  });

  it("requires a profile", async () => {
    const e = await makeEvent(await w.alumni());
    await expect(rsvp(await w.user(), e, "going")).rejects.toThrow("No profile");
  });

  it("enforces capacity except for people already going", async () => {
    const e = await makeEvent(await w.alumni(), { p_capacity: 2 });
    const [a, b] = [await w.alumni(), await w.alumni()];
    await rsvp(a, e, "going");
    await expect(rsvp(b, e, "going")).rejects.toThrow("This event is full");
    expect(await rsvp(a, e, "going")).toBe("going");
    expect(await rsvp(b, e, "maybe")).toBe("maybe");
    await expect(rsvp(b, e, "going")).rejects.toThrow("This event is full");
    await rsvp(a, e, "none");
    expect(await rsvp(b, e, "going")).toBe("going");
    expect(await counts(e)).toEqual({ going: 2, maybe: 0 });
  });

  it("only allows backing out of a cancelled event", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const [a, b] = [await w.alumni(), await w.alumni()];
    await rsvp(a, e, "going");
    expect(await cancel(host, e)).toHaveLength(1);
    await expect(rsvp(a, e, "going")).rejects.toThrow("This event was cancelled");
    await expect(rsvp(a, e, "maybe")).rejects.toThrow("This event was cancelled");
    await expect(rsvp(b, e, "going")).rejects.toThrow("This event was cancelled");
    expect(await rsvp(a, e, "none")).toBe("none");
    expect(await statusOf(e, a)).toBeNull();
  });

  it("accepts a pending invite", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    await host.rpc("send_invites", { p_invitees: [a.id], p_event: e });
    await rsvp(a, e, "maybe");
    expect((await w.admin.one("invites", { event_id: e, invitee_id: a.id }))?.status).toBe("accepted");
  });
});

describe("event visibility", () => {
  const sees = async (e: string, viewers: Record<string, Actor>) => {
    const out: Record<string, boolean> = {};
    for (const [k, a] of Object.entries(viewers)) {
      const viaRls = (await a.count("events", { id: e })) === 1;
      expect(await a.rpc("can_see_event", { p_event: e }), k).toBe(viaRls);
      out[k] = viaRls;
    }
    return out;
  };

  it("public events are visible to everyone", async () => {
    const e = await makeEvent(await w.alumni());
    expect(await sees(e, { student: await w.student(), alumni: await w.alumni(), official: await w.official() })).toEqual({ student: true, alumni: true, official: true });
  });

  it("group events are visible to members only", async () => {
    const member = await w.alumni();
    const { g, owner } = await groupWith({ members: [member] });
    const e = await makeEvent(owner, { p_group_id: g, p_visibility: "group" });
    expect(await sees(e, { owner, member, stranger: await w.alumni(), official: await w.official() }))
      .toEqual({ owner: true, member: true, stranger: false, official: false });
    await member.rpc("leave_group", { p_group: g });
    expect(await sees(e, { member })).toEqual({ member: false });
  });

  it("private events are visible to the host, attendees and invitees who haven't declined", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_visibility: "private" });
    const [invitee, decliner, accepter, attendee] = [await w.alumni(), await w.alumni(), await w.student(), await w.alumni()];
    await host.rpc("send_invites", { p_invitees: [invitee.id, decliner.id, accepter.id], p_event: e });
    const inviteOf = async (a: Actor) => (await a.select("invites", { event_id: e }))[0].id;
    await decliner.rpc("respond_invite", { p_invite: await inviteOf(decliner), p_accept: false });
    await accepter.rpc("respond_invite", { p_invite: await inviteOf(accepter), p_accept: true });
    await w.admin.insert("event_attendees", { event_id: e, profile_id: attendee.id, status: "maybe" });
    expect(await sees(e, { host, invitee, decliner, accepter, attendee, stranger: await w.alumni(), official: await w.official() }))
      .toEqual({ host: true, invitee: true, decliner: false, accepter: true, attendee: true, stranger: false, official: false });
  });

  it.each([
    ["alumni", { student: false, alumni: true, official: true }],
    ["student", { student: true, alumni: false, official: true }],
  ] as const)("%s-only events are hidden from the other kind", async (audience, expected) => {
    const host = audience === "student" ? await w.student() : await w.alumni();
    const e = await makeEvent(host, { p_audience: audience });
    expect(await sees(e, { student: await w.student(), alumni: await w.alumni(), official: await w.official() })).toEqual(expected);
  });

  it("audience still applies to invitees and attendees, but never hides an event from its host", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_visibility: "private" });
    const s = await w.student();
    await host.rpc("send_invites", { p_invitees: [s.id], p_event: e });
    await host.update("events", { audience: "alumni" }, { id: e });
    expect(await sees(e, { host, s })).toEqual({ host: true, s: false });
    const studentHost = await w.student();
    const e2 = await makeEvent(studentHost);
    await studentHost.update("events", { audience: "student" }, { id: e2 });
    expect(await sees(e2, { studentHost, alum: await w.alumni() })).toEqual({ studentHost: true, alum: false });
  });

  it("attendee rows are readable exactly when the event is", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_visibility: "private" });
    expect(await host.count("event_attendees", { event_id: e })).toBe(1);
    expect(await (await w.alumni()).count("event_attendees", { event_id: e })).toBe(0);
  });
});

describe("event side effects", () => {
  it("going joins the event chat; maybe and none leave it", async () => {
    const e = await makeEvent(await w.alumni());
    const s = await w.student();
    const seq: [string, boolean][] = [["going", true], ["maybe", false], ["going", true], ["none", false], ["maybe", false]];
    for (const [status, expected] of seq) {
      await rsvp(s, e, status);
      expect(await inChat(e, s), status).toBe(expected);
    }
    expect(await w.admin.count("threads", { event_id: e })).toBe(1);
  });

  it("awards regular at the fifth going RSVP", async () => {
    const host = await w.alumni();
    const events = [];
    for (let i = 0; i < 6; i++) events.push(await makeEvent(host));
    const s = await w.student();
    await rsvp(s, events[5], "maybe");
    for (const e of events.slice(0, 4)) await rsvp(s, e, "going");
    expect(await badgesOf(s)).not.toContain("regular");
    await rsvp(s, events[5], "going");
    expect(await badgesOf(s)).toContain("regular");
  });

  it("no host badge for imported events", async () => {
    const a = await w.alumni();
    await w.admin.insert("events", { title: "Imported", starts_at: inDays(2), host_id: a.id, source: "ics" });
    expect(await badgesOf(a)).not.toContain("host");
  });
});

describe("events RLS", () => {
  it("the host or a group owner/admin can update and delete; others can't", async () => {
    const [admin, host, member] = [await w.alumni(), await w.alumni(), await w.alumni()];
    const { g, owner } = await groupWith({ admin, members: [host, member] });
    const e = await makeEvent(host, { p_group_id: g });
    const stranger = await w.alumni();
    for (const a of [member, stranger]) {
      expect(await a.update("events", { title: "Nope" }, { id: e })).toEqual([]);
      expect(await a.delete("events", { id: e })).toEqual([]);
    }
    for (const [a, title] of [[host, "Host"], [admin, "Admin"], [owner, "Owner"]] as const) {
      expect(await a.update("events", { title }, { id: e })).toHaveLength(1);
    }
    expect((await w.admin.one("events", { id: e }))?.title).toBe("Owner");
    expect(await admin.delete("events", { id: e })).toHaveLength(1);
    expect(await w.admin.count("events", { id: e })).toBe(0);
  });

  it("the host can delete their event", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    expect(await host.delete("events", { id: e })).toHaveLength(1);
  });

  it("the host cancels by setting cancelled_at", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const [row] = await cancel(host, e);
    expect(row.cancelled_at).not.toBeNull();
  });

  it("protects counters, ownership and source columns", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    for (const patch of [{ going_count: 99 }, { host_id: null }, { group_id: null }, { source: "ics" }, { series_id: null }]) {
      await expect(host.update("events", patch, { id: e })).rejects.toThrow("permission denied");
    }
    await expect(host.insert("events", { title: "x", starts_at: inDays(1) })).rejects.toThrow("permission denied");
    await expect(host.insert("event_attendees", { event_id: e, profile_id: host.id, status: "going" })).rejects.toThrow("permission denied");
  });

  it("a host can't widen an event to an audience they couldn't create it for", async () => {
    const s = await w.student();
    const e = await makeEvent(s, { p_audience: "student" });
    await expect(s.update("events", { audience: "alumni" }, { id: e })).rejects.toThrow("new row violates row-level security policy");
    expect(await s.update("events", { audience: "all" }, { id: e })).toHaveLength(1);
  });

  it("rejects a null RSVP status with the usual message", async () => {
    const e = await makeEvent(await w.alumni());
    await expect(rsvp(await w.student(), e, null as unknown as string)).rejects.toThrow("Status must be going, maybe or none");
  });
});

describe("external_calendars RLS", () => {
  const cal = (a: Actor, o: Record<string, unknown> = {}) => a.insert("external_calendars", { url: `https://example.test/${randomUUID()}.ics`, added_by: a.id, ...o });

  it("anyone can add a personal calendar as themselves", async () => {
    const a = await w.alumni();
    expect(await cal(a)).toHaveLength(1);
    await expect(cal(a, { added_by: (await w.alumni()).id })).rejects.toThrow("new row violates row-level security policy");
    await expect(cal(a, { added_by: null })).rejects.toThrow("new row violates row-level security policy");
  });

  it("group calendars need a group owner or admin", async () => {
    const [admin, member] = [await w.alumni(), await w.alumni()];
    const { g, owner } = await groupWith({ admin, members: [member] });
    expect(await cal(owner, { group_id: g })).toHaveLength(1);
    expect(await cal(admin, { group_id: g })).toHaveLength(1);
    await expect(cal(member, { group_id: g })).rejects.toThrow("new row violates row-level security policy");
    await expect(cal(await w.alumni(), { group_id: g })).rejects.toThrow("new row violates row-level security policy");
  });

  it("only the adder can update or delete", async () => {
    const a = await w.alumni();
    const [row] = await cal(a);
    const other = await w.alumni();
    expect(await other.update("external_calendars", { name: "x" }, { id: row.id })).toEqual([]);
    expect(await other.delete("external_calendars", { id: row.id })).toEqual([]);
    expect(await a.update("external_calendars", { name: "Mine" }, { id: row.id })).toHaveLength(1);
    expect(await a.delete("external_calendars", { id: row.id })).toHaveLength(1);
  });

  it("sync bookkeeping columns are server-owned", async () => {
    const a = await w.alumni();
    await expect(cal(a, { last_synced_at: inDays(0) })).rejects.toThrow("permission denied");
    await expect(cal(a, { active: false })).rejects.toThrow("permission denied");
    const [row] = await cal(a);
    await expect(a.update("external_calendars", { last_error: null }, { id: row.id })).rejects.toThrow("permission denied");
    await expect(a.update("external_calendars", { last_attempt_at: inDays(0) }, { id: row.id })).rejects.toThrow("permission denied");
    expect(await a.update("external_calendars", { active: false }, { id: row.id })).toHaveLength(1);
  });

  it("moving a calendar into a group needs owner or admin rights there", async () => {
    const a = await w.alumni();
    const [row] = await cal(a);
    const someoneElses = await makeGroup(await w.alumni());
    await expect(a.update("external_calendars", { group_id: someoneElses }, { id: row.id })).rejects.toThrow("row-level security");
    await a.rpc("join_group", { p_group: someoneElses });
    await expect(a.update("external_calendars", { group_id: someoneElses }, { id: row.id })).rejects.toThrow("row-level security");
    const mine = await makeGroup(a);
    expect(await a.update("external_calendars", { group_id: mine }, { id: row.id })).toMatchObject([{ group_id: mine }]);
    expect(await a.update("external_calendars", { group_id: null }, { id: row.id })).toMatchObject([{ group_id: null }]);
  });

  it("feed URLs are visible only to the adder and the group's owner or admins", async () => {
    const a = await w.alumni();
    const { g, owner } = await groupWith();
    const [mine] = await cal(a);
    const [groupCal] = await cal(owner, { group_id: g });
    const other = await w.alumni();
    await other.rpc("join_group", { p_group: g });
    expect(await other.count("external_calendars", { id: [mine.id, groupCal.id] })).toBe(0);
    expect(await a.count("external_calendars", { id: mine.id })).toBe(1);
    await owner.rpc("set_member_role", { p_group: g, p_profile: other.id, p_role: "admin" });
    expect(await other.count("external_calendars", { id: groupCal.id })).toBe(1);
  });
});

describe("https-only links", () => {
  const BAD = ["http://img.test/a.png", "javascript:alert(1)", "data:text/html,hi", "https://", " https://img.test/a.png"];

  it.each(BAD)("rejects %j as a group or event cover, and accepts https", async (url) => {
    const a = await w.alumni();
    await expect(makeGroup(a, { p_cover_url: url })).rejects.toThrow("groups_cover_url_https");
    await expect(makeEvent(a, { p_cover_url: url })).rejects.toThrow("events_cover_url_https");
    expect(await w.admin.one("groups", { id: await makeGroup(a, { p_cover_url: "https://img.test/a.png" }) })).toMatchObject({ cover_url: "https://img.test/a.png" });
    const e = await makeEvent(a, { p_cover_url: "HTTPS://img.test/a.png" });
    await expect(a.update("events", { cover_url: url }, { id: e })).rejects.toThrow("events_cover_url_https");
  });

  it("applies to imported event links and opportunity apply links", async () => {
    await expect(w.admin.insert("events", { title: "x", starts_at: inDays(2), source: "link", external_url: "http://lu.ma/x" })).rejects.toThrow("events_external_url_https");
    const a = await w.alumni();
    const opp = { author_id: a.id, kind: "opportunity", opp_type: "internship", title: "Job" };
    await expect(a.insert("posts", { ...opp, apply_url: "javascript:alert(1)" })).rejects.toThrow("posts_apply_url_https");
    expect(await a.insert("posts", { ...opp, apply_url: "https://jobs.test/1" })).toHaveLength(1);
  });
});
