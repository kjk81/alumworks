import { describe, expect, it } from "vitest";
import type { Actor } from "./support/actors";
import { world } from "./support/actors";
import { setupDb } from "./support/db";
import { makeEvent, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const send = (a: Actor, invitees: string[], target: { p_event?: string; p_group?: string }, msg = "") =>
  a.rpc<number>("send_invites", { p_invitees: invitees, p_message: msg, ...target });
const link = (a: Actor, target: { p_event?: string; p_group?: string }) => a.rpc<string>("create_invite_link", target);
const inviteFor = async (a: Actor, target: { event_id?: string; group_id?: string }) => (await a.select("invites", { invitee_id: a.id, ...target }))[0];
const respond = (a: Actor, id: string, accept: boolean) => a.rpc<Record<string, unknown>>("respond_invite", { p_invite: id, p_accept: accept });
const acceptLink = (a: Actor, token: string) => a.rpc<Record<string, unknown>>("accept_invite_link", { p_token: token });
const statusOf = (e: string, a: Actor) => w.admin.one("event_attendees", { event_id: e, profile_id: a.id }).then((r) => r?.status ?? null);
const roleOf = (g: string, a: Actor) => w.admin.one("group_members", { group_id: g, profile_id: a.id }).then((r) => r?.role ?? null);
const cancel = (host: Actor, e: string) => host.update("events", { cancelled_at: new Date().toISOString() }, { id: e });

describe("send_invites", () => {
  it("skips yourself, audience-excluded people, attendees and duplicate pending invites", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_audience: "alumni" });
    const [attendee, pending, fresh, student] = [await w.alumni(), await w.alumni(), await w.alumni(), await w.student()];
    await attendee.rpc("rsvp", { p_event: e, p_status: "maybe" });
    expect(await send(host, [pending.id], { p_event: e })).toBe(1);
    expect(await send(host, [host.id, student.id, attendee.id, pending.id, fresh.id, "nobody", fresh.id], { p_event: e }, "Come!")).toBe(1);
    const rows = await w.admin.select("invites", { event_id: e }, { order: "invitee_id" });
    expect(rows.map((r) => r.invitee_id).sort()).toEqual([pending.id, fresh.id].sort());
    expect(rows.find((r) => r.invitee_id === fresh.id)).toMatchObject({ inviter_id: host.id, status: "pending", message: "Come!", token: null, group_id: null });
  });

  it("skips existing group members and lets another member invite too", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const [member, fresh] = [await w.alumni(), await w.student()];
    await member.rpc("join_group", { p_group: g });
    expect(await send(owner, [member.id, fresh.id, owner.id], { p_group: g })).toBe(1);
    expect(await send(member, [fresh.id], { p_group: g })).toBe(0);
    expect(await w.admin.count("invites", { group_id: g })).toBe(1);
  });

  it("can re-invite someone who declined", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    await send(host, [a.id], { p_event: e });
    await respond(a, (await inviteFor(a, { event_id: e })).id, false);
    expect(await send(host, [a.id], { p_event: e })).toBe(1);
  });

  it("applies the audience to seed profiles too", async () => {
    const host = await w.student();
    const e = await makeEvent(host, { p_audience: "student" });
    expect(await send(host, ["priya", "s1", "ar"], { p_event: e })).toBe(2);
    expect((await w.admin.select("invites", { event_id: e })).map((r) => r.invitee_id).sort()).toEqual(["ar", "s1"]);
  });

  it.each([
    ["send_invites", {}],
    ["send_invites", { both: true }],
    ["create_invite_link", {}],
    ["create_invite_link", { both: true }],
  ] as const)("%s needs exactly one target (%j)", async (fn, o) => {
    const a = await w.alumni();
    const args = "both" in o ? { p_event: await makeEvent(a), p_group: await makeGroup(a) } : {};
    const call = fn === "send_invites" ? send(a, [], args) : link(a, args);
    await expect(call).rejects.toThrow("Invite to exactly one event or group");
  });

  it.each(["send_invites", "create_invite_link"] as const)("%s checks access to the target", async (fn) => {
    const other = await w.alumni();
    const priv = await makeEvent(other, { p_visibility: "private" });
    const g = await makeGroup(other);
    const a = await w.alumni();
    const call = (t: { p_event?: string; p_group?: string }) => (fn === "send_invites" ? send(a, [other.id], t) : link(a, t));
    await expect(call({ p_event: "nope" })).rejects.toThrow("Event not found");
    await expect(call({ p_event: priv })).rejects.toThrow("Event not found");
    await expect(call({ p_group: g })).rejects.toThrow("Join the group before inviting people");
    await expect(call({ p_group: "nope" })).rejects.toThrow("Join the group before inviting people");
    await expect((await w.user()).rpc(fn, fn === "send_invites" ? { p_invitees: [other.id], p_event: priv } : { p_event: priv })).rejects.toThrow("No profile");
  });

  it.each(["send_invites", "create_invite_link"] as const)("%s refuses cancelled events", async (fn) => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    await cancel(host, e);
    const call = fn === "send_invites" ? send(host, [(await w.alumni()).id], { p_event: e }) : link(host, { p_event: e });
    await expect(call).rejects.toThrow("This event was cancelled");
  });

  it("an attendee of a public event can invite others", async () => {
    const e = await makeEvent(await w.alumni());
    const a = await w.alumni();
    expect(await send(a, [(await w.student()).id], { p_event: e })).toBe(1);
  });
});

describe("invite links", () => {
  it("create_invite_link returns a 32-char hex token that expires in 14 days by default", async () => {
    const a = await w.alumni();
    const tok = await link(a, { p_event: await makeEvent(a) });
    expect(tok).toMatch(/^[0-9a-f]{32}$/);
    const [r] = await w.admin.sql("select expires_at = now() + interval '14 days' ok, invitee_id, uses from invites where token = $1", [tok]);
    expect(r).toEqual({ ok: true, invitee_id: null, uses: 0 });
  });

  it("invite_preview describes the target for anyone holding the token", async () => {
    const host = await w.alumni({ first_name: "Hosty", last_name: "McHost" });
    const e = await makeEvent(host, { p_title: "Board Game Night" });
    const g = await makeGroup(host, { p_name: "Go Club" });
    const [et, gt] = [await link(host, { p_event: e }), await link(host, { p_group: g })];
    const [ev] = await (await w.student()).rows("invite_preview", { p_token: et });
    expect(ev).toMatchObject({ event_id: e, group_id: null, title: "Board Game Night", inviter_name: "Hosty McHost", expired: false });
    expect(ev.starts_at).toBeInstanceOf(Date);
    const [gr] = await (await w.user()).rows("invite_preview", { p_token: gt });
    expect(gr).toMatchObject({ event_id: null, group_id: g, title: "Go Club", inviter_name: "Hosty McHost", starts_at: null, expired: false });
    await w.admin.update("invites", { expires_at: new Date(Date.now() - 60_000).toISOString() }, { token: gt });
    expect((await (await w.alumni()).rows("invite_preview", { p_token: gt }))[0].expired).toBe(true);
    expect(await (await w.alumni()).rows("invite_preview", { p_token: "nope" })).toEqual([]);
  });

  it("accept_invite_link RSVPs going and counts uses", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const tok = await link(host, { p_event: e });
    const [a, b] = [await w.alumni(), await w.student()];
    expect(await acceptLink(a, tok)).toEqual({ event_id: e, group_id: null });
    await acceptLink(b, tok);
    expect([await statusOf(e, a), await statusOf(e, b)]).toEqual(["going", "going"]);
    expect((await w.admin.one("invites", { token: tok }))?.uses).toBe(2);
    expect((await w.admin.one("events", { id: e }))?.going_count).toBe(3);
  });

  it("accept_invite_link joins even an invite-only group", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner, { p_join_policy: "invite" });
    const tok = await link(owner, { p_group: g });
    const a = await w.alumni();
    expect(await acceptLink(a, tok)).toEqual({ event_id: null, group_id: g });
    expect(await roleOf(g, a)).toBe("member");
  });

  it("accept_invite_link opens a private event", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_visibility: "private" });
    const a = await w.alumni();
    await acceptLink(a, await link(host, { p_event: e }));
    expect(await a.count("events", { id: e })).toBe(1);
  });

  it("rejects expired and unknown tokens", async () => {
    const host = await w.alumni();
    const tok = await link(host, { p_event: await makeEvent(host) });
    await w.admin.update("invites", { expires_at: new Date(Date.now() - 60_000).toISOString() }, { token: tok });
    const a = await w.alumni();
    await expect(acceptLink(a, tok)).rejects.toThrow("This invite link expired");
    await expect(acceptLink(a, "nope")).rejects.toThrow("This invite link expired");
    expect((await w.admin.one("invites", { token: tok }))?.uses).toBe(0);
    await expect(acceptLink(await w.user(), tok)).rejects.toThrow("No profile");
  });
});

describe("respond_invite", () => {
  it("accepting an event invite RSVPs going and notifies the inviter", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    await send(host, [a.id], { p_event: e });
    const inv = await inviteFor(a, { event_id: e });
    expect(await respond(a, inv.id, true)).toEqual({ event_id: e, group_id: null });
    expect(await w.admin.one("invites", { id: inv.id })).toMatchObject({ status: "accepted" });
    expect(await statusOf(e, a)).toBe("going");
    expect(await host.notifications({ type: "invite_accepted", invite_id: inv.id })).toHaveLength(1);
  });

  it("accepting a group invite adds a member", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner, { p_join_policy: "invite" });
    const a = await w.alumni();
    await send(owner, [a.id], { p_group: g });
    expect(await respond(a, (await inviteFor(a, { group_id: g })).id, true)).toEqual({ event_id: null, group_id: g });
    expect(await roleOf(g, a)).toBe("member");
  });

  it.each(["event", "group"] as const)("declining a %s invite changes nothing else", async (kind) => {
    const owner = await w.alumni();
    const target = kind === "event" ? { event_id: await makeEvent(owner) } : { group_id: await makeGroup(owner) };
    const a = await w.alumni();
    await send(owner, [a.id], kind === "event" ? { p_event: target.event_id } : { p_group: target.group_id });
    const inv = await inviteFor(a, target);
    expect(await respond(a, inv.id, false)).toEqual({ event_id: target.event_id ?? null, group_id: target.group_id ?? null });
    const row = await w.admin.one("invites", { id: inv.id });
    expect(row?.status).toBe("declined");
    expect(row?.responded_at).not.toBeNull();
    expect(kind === "event" ? await statusOf(target.event_id!, a) : await roleOf(target.group_id!, a)).toBeNull();
    expect(await owner.notifications({ type: "invite_accepted" })).toHaveLength(0);
  });

  it("only the invitee can respond, once", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    await send(host, [a.id], { p_event: e });
    const inv = await inviteFor(a, { event_id: e });
    await expect(respond(host, inv.id, true)).rejects.toThrow("Invite not found");
    await expect(respond(await w.alumni(), inv.id, true)).rejects.toThrow("Invite not found");
    await expect(respond(await w.user(), inv.id, true)).rejects.toThrow("Invite not found");
    await respond(a, inv.id, false);
    await expect(respond(a, inv.id, true)).rejects.toThrow("Invite not found");
    await expect(respond(a, "nope", true)).rejects.toThrow("Invite not found");
  });
});

describe("accepting invites", () => {
  it.each([
    ["alumni", "This invite is for alumni only"],
    ["student", "This invite is for students only"],
  ] as const)("a link to a %s-only target is refused by the other kind", async (audience, msg) => {
    const host = audience === "student" ? await w.student() : await w.alumni();
    const outsider = audience === "student" ? await w.alumni() : await w.student();
    const e = await makeEvent(host, { p_audience: audience });
    const g = await makeGroup(host, { p_audience: audience });
    await expect(acceptLink(outsider, await link(host, { p_event: e }))).rejects.toThrow(msg);
    await expect(acceptLink(outsider, await link(host, { p_group: g }))).rejects.toThrow(msg);
    expect([await statusOf(e, outsider), await roleOf(g, outsider)]).toEqual([null, null]);
  });

  it("a direct invite is refused when the audience narrows after sending", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const s = await w.student();
    await send(host, [s.id], { p_event: e });
    const inv = await inviteFor(s, { event_id: e });
    await host.update("events", { audience: "alumni" }, { id: e });
    await expect(respond(s, inv.id, true)).rejects.toThrow("This invite is for alumni only");
    expect((await w.admin.one("invites", { id: inv.id }))?.status).toBe("pending");
  });

  it.each(["direct", "link"] as const)("a %s invite to a cancelled event is refused", async (via) => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    const tok = await link(host, { p_event: e });
    await send(host, [a.id], { p_event: e });
    const inv = await inviteFor(a, { event_id: e });
    await cancel(host, e);
    await expect(via === "direct" ? respond(a, inv.id, true) : acceptLink(a, tok)).rejects.toThrow("This event was cancelled");
    expect(await statusOf(e, a)).toBeNull();
    expect(await respond(a, inv.id, false)).toMatchObject({ event_id: e });
  });

  it.each(["direct", "link"] as const)("a %s invite to a full event is refused", async (via) => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_capacity: 1 });
    const a = await w.alumni();
    const tok = await link(host, { p_event: e });
    await send(host, [a.id], { p_event: e });
    const inv = await inviteFor(a, { event_id: e });
    await expect(via === "direct" ? respond(a, inv.id, true) : acceptLink(a, tok)).rejects.toThrow("This event is full");
    expect(await statusOf(e, a)).toBeNull();
    expect((await w.admin.one("events", { id: e }))?.going_count).toBe(1);
  });

  it("accepting while already going to a full event is fine", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host, { p_capacity: 2 });
    const a = await w.alumni();
    await a.rpc("rsvp", { p_event: e, p_status: "going" });
    expect(await acceptLink(a, await link(host, { p_event: e }))).toEqual({ event_id: e, group_id: null });
  });
});

describe("invites RLS", () => {
  it("inviter and invitee can read; only the inviter can delete", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const [a, stranger] = [await w.alumni(), await w.alumni()];
    await send(host, [a.id], { p_event: e });
    const tok = await link(host, { p_event: e });
    expect(await host.count("invites", { event_id: e })).toBe(2);
    expect(await a.count("invites", { event_id: e })).toBe(1);
    expect(await stranger.count("invites", { event_id: e })).toBe(0);
    expect(await stranger.count("invites", { token: tok })).toBe(0);
    expect(await a.delete("invites", { event_id: e })).toEqual([]);
    expect(await host.delete("invites", { event_id: e })).toHaveLength(2);
  });

  it("denies direct writes", async () => {
    const host = await w.alumni();
    const e = await makeEvent(host);
    const a = await w.alumni();
    await expect(host.insert("invites", { inviter_id: host.id, invitee_id: a.id, event_id: e })).rejects.toThrow("permission denied");
    await send(host, [a.id], { p_event: e });
    await expect(a.update("invites", { status: "accepted" }, { invitee_id: a.id })).rejects.toThrow("permission denied");
  });
});

describe("invite notifications", () => {
  it("claimed invitees get one invite notification; seed profiles get none", async () => {
    const host = await w.alumni({ first_name: "Ina", last_name: "Viter" });
    const e = await makeEvent(host, { p_title: "Rooftop" });
    const a = await w.alumni();
    expect(await send(host, [a.id, "priya"], { p_event: e }, "See you there")).toBe(2);
    const inv = await inviteFor(a, { event_id: e });
    expect(await a.notifications({ type: "invite" })).toMatchObject([
      { invite_id: inv.id, event_id: e, actor_id: host.id, title: "Ina Viter invited you to Rooftop", body: "See you there" },
    ]);
    expect(await w.admin.count("notifications", { profile_id: "priya", type: "invite" })).toBe(0);
  });

  it("links don't notify anyone", async () => {
    const host = await w.alumni();
    await link(host, { p_event: await makeEvent(host) });
    expect(await w.admin.count("notifications", { type: "invite", actor_id: host.id })).toBe(0);
  });
});
