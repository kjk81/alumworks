import { describe, expect, it } from "vitest";
import { type Actor, world } from "./support/actors";
import { setupDb } from "./support/db";
import { connect } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const rowBetween = (a: Actor, b: Actor) =>
  w.admin.sql("select * from public.connections where (requester = $1 and addressee = $2) or (requester = $2 and addressee = $1)", [a.id, b.id]);
const badgesOf = async (id: string) =>
  (await w.admin.select("profile_badges", { profile_id: id }, { columns: "badge" })).map((r) => r.badge as string);

describe("connect", () => {
  it("creates a pending request", async () => {
    const a = await w.alumni();
    const b = await w.student();
    expect(await a.rpc("connect", { p_other: b.id })).toBe("pending");
    expect(await rowBetween(a, b)).toEqual([expect.objectContaining({ requester: a.id, addressee: b.id, status: "pending", responded_at: null })]);
  });

  it("auto-accepts when the other person already asked you", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    expect(await b.rpc("connect", { p_other: a.id })).toBe("accepted");
    const rows = await rowBetween(a, b);
    expect(rows).toEqual([expect.objectContaining({ requester: a.id, addressee: b.id, status: "accepted" })]);
    expect(rows[0].responded_at).not.toBeNull();
  });

  it("is idempotent and returns the existing status", async () => {
    const a = await w.alumni();
    const b = await w.alumni();
    expect(await a.rpc("connect", { p_other: b.id })).toBe("pending");
    expect(await a.rpc("connect", { p_other: b.id })).toBe("pending");
    expect(await b.rpc("connect", { p_other: a.id })).toBe("accepted");
    expect(await b.rpc("connect", { p_other: a.id })).toBe("accepted");
    expect(await a.rpc("connect", { p_other: b.id })).toBe("accepted");
    expect(await rowBetween(a, b)).toHaveLength(1);
    expect(await b.notifications({ type: "connection_request" })).toHaveLength(1);
    expect(await a.notifications({ type: "connection_accepted" })).toHaveLength(1);
  });

  it("can request an unclaimed seed profile", async () => {
    const a = await w.alumni();
    expect(await a.rpc("connect", { p_other: "priya" })).toBe("pending");
    expect(await w.admin.count("notifications", { profile_id: "priya" })).toBe(0);
  });

  it("rejects callers without a profile", async () => {
    const u = await w.user();
    await expect(u.rpc("connect", { p_other: "priya" })).rejects.toThrow("No profile");
    await expect(w.anon.rpc("connect", { p_other: "priya" })).rejects.toThrow("No profile");
  });

  it("rejects connecting with yourself", async () => {
    const a = await w.alumni();
    await expect(a.rpc("connect", { p_other: a.id })).rejects.toThrow("You cannot connect with yourself");
  });

  it.each(["nope", "", null])("rejects an unknown profile (%j)", async (other) => {
    const a = await w.alumni();
    await expect(a.rpc("connect", { p_other: other })).rejects.toThrow("Unknown profile");
  });
});

describe("respond_connection", () => {
  it("accepts a pending request", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await b.rpc("respond_connection", { p_other: a.id, p_accept: true });
    expect(await rowBetween(a, b)).toEqual([expect.objectContaining({ status: "accepted" })]);
  });

  it("declining deletes the request", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await b.rpc("respond_connection", { p_other: a.id, p_accept: false });
    expect(await rowBetween(a, b)).toEqual([]);
    expect(await a.rpc("connect", { p_other: b.id })).toBe("pending");
  });

  it("doesn't let the requester accept or decline their own request", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await a.rpc("respond_connection", { p_other: b.id, p_accept: true });
    expect(await rowBetween(a, b)).toEqual([expect.objectContaining({ status: "pending" })]);
    await a.rpc("respond_connection", { p_other: b.id, p_accept: false });
    expect(await rowBetween(a, b)).toHaveLength(1);
  });

  it("declining doesn't remove an accepted connection", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await connect(a, b);
    await b.rpc("respond_connection", { p_other: a.id, p_accept: false });
    expect(await rowBetween(a, b)).toEqual([expect.objectContaining({ status: "accepted" })]);
  });

  it("rejects callers without a profile", async () => {
    const u = await w.user();
    await expect(u.rpc("respond_connection", { p_other: "priya", p_accept: true })).rejects.toThrow("No profile");
  });
});

describe("remove_connection", () => {
  it.each(["requester", "addressee"])("removes an accepted connection from the %s side", async (side) => {
    const a = await w.alumni();
    const b = await w.student();
    await connect(a, b);
    await (side === "requester" ? a : b).rpc("remove_connection", { p_other: side === "requester" ? b.id : a.id });
    expect(await rowBetween(a, b)).toEqual([]);
  });

  it("cancels an outgoing pending request", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await a.rpc("remove_connection", { p_other: b.id });
    expect(await rowBetween(a, b)).toEqual([]);
  });

  it("only removes your own connections", async () => {
    const a = await w.alumni();
    const b = await w.student();
    const c = await w.alumni();
    await connect(a, b);
    await c.rpc("remove_connection", { p_other: b.id });
    await c.rpc("remove_connection", { p_other: a.id });
    expect(await rowBetween(a, b)).toHaveLength(1);
  });

  it("rejects callers without a profile", async () => {
    const u = await w.user();
    await expect(u.rpc("remove_connection", { p_other: "priya" })).rejects.toThrow("No profile");
  });
});

describe("connections RLS", () => {
  it("only the two parties can see the row", async () => {
    const a = await w.alumni();
    const b = await w.student();
    const c = await w.alumni();
    await a.rpc("connect", { p_other: b.id });
    expect(await a.count("connections")).toBe(1);
    expect(await b.count("connections")).toBe(1);
    expect(await c.count("connections")).toBe(0);
    expect(await w.anon.count("connections")).toBe(0);
  });

  it("denies direct writes", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await expect(a.insert("connections", { requester: a.id, addressee: b.id, status: "accepted" })).rejects.toThrow("row-level security");
    await a.rpc("connect", { p_other: b.id });
    expect(await b.update("connections", { status: "accepted" }, { requester: a.id })).toEqual([]);
    expect(await a.update("connections", { status: "accepted" }, { requester: a.id })).toEqual([]);
    expect(await a.delete("connections", { requester: a.id })).toEqual([]);
    expect(await rowBetween(a, b)).toEqual([expect.objectContaining({ status: "pending" })]);
  });

  it.each(["authenticated", "anon"])("connected_ids is not callable by %s", async (role) => {
    const caller = role === "anon" ? w.anon : await w.alumni();
    await expect(caller.rows("connected_ids", { p_profile: "priya" })).rejects.toThrow("permission denied for function connected_ids");
  });
});

describe("connector badge", () => {
  it("is awarded at 10 accepted connections, counting both directions", async () => {
    const me = await w.alumni();
    const others: Actor[] = [];
    for (let i = 0; i < 10; i++) others.push(await w.alumni());
    for (const [i, o] of others.slice(0, 9).entries()) await (i % 2 ? connect(me, o) : connect(o, me));
    expect(await badgesOf(me.id)).not.toContain("connector");
    await others[9].rpc("connect", { p_other: me.id });
    expect(await badgesOf(me.id)).not.toContain("connector");
    await me.rpc("respond_connection", { p_other: others[9].id, p_accept: true });
    expect(await badgesOf(me.id)).toContain("connector");
    expect(await badgesOf(others[9].id)).not.toContain("connector");
    expect(await me.notifications({ type: "badge" })).toEqual(expect.arrayContaining([expect.objectContaining({ type: "badge" })]));
  });

  it("is awarded to the requester side too", async () => {
    const me = await w.alumni();
    for (let i = 0; i < 10; i++) {
      const o = await w.alumni();
      await connect(me, o);
    }
    expect(await badgesOf(me.id)).toContain("connector");
  });
});

describe("connection notifications", () => {
  it("notifies the addressee of a request and the requester when accepted", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    expect(await b.notifications({ type: "connection_request" })).toEqual([expect.objectContaining({ profile_id: b.id, actor_id: a.id })]);
    expect(await a.notifications({ type: "connection_request" })).toEqual([]);
    await b.rpc("respond_connection", { p_other: a.id, p_accept: true });
    expect(await a.notifications({ type: "connection_accepted" })).toEqual([expect.objectContaining({ profile_id: a.id, actor_id: b.id })]);
    expect(await b.notifications({ type: "connection_accepted" })).toEqual([]);
  });

  it("notifies the original requester when the request is auto-accepted", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await b.rpc("connect", { p_other: a.id });
    expect(await a.notifications({ type: "connection_accepted" })).toEqual([expect.objectContaining({ actor_id: b.id })]);
  });

  it("doesn't notify unclaimed seed profiles", async () => {
    const a = await w.alumni();
    await a.rpc("connect", { p_other: "dana" });
    expect(await w.admin.count("notifications", { profile_id: "dana" })).toBe(0);
  });

  it("notifies a claimed seed profile", async () => {
    const a = await w.alumni();
    const aisha = await w.claim("aisha");
    await a.rpc("connect", { p_other: "aisha" });
    expect(await aisha.notifications({ type: "connection_request" })).toHaveLength(1);
  });

  it("a declined request leaves no accepted notification", async () => {
    const a = await w.alumni();
    const b = await w.student();
    await a.rpc("connect", { p_other: b.id });
    await b.rpc("respond_connection", { p_other: a.id, p_accept: false });
    expect(await a.notifications({ type: "connection_accepted" })).toEqual([]);
  });
});
