import { describe, expect, it } from "vitest";
import { type Actor, type Row, world } from "./support/actors";
import { setupDb } from "./support/db";
import { connect, makeGroup } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const ids = (rows: Row[]) => rows.map((r) => r.id as string);
const suggest = (a: Actor, args: Row = {}) => a.rows("suggest_people", { p_lim: 100, ...args });
const find = async (a: Actor, id: string) => (await suggest(a)).find((r) => r.id === id);

async function addUnclaimed(n: number) {
  await w.admin.sql(
    `insert into public.profiles (kind, first_name, last_name) select 'alumni', 'Bulk', lpad(g::text, 4, '0') from generate_series(1, $1::int) g`,
    [n],
  );
}

describe("suggest_people reasons", () => {
  it.each([
    [1, "1 shared group", "1 mutual connection"],
    [2, "2 shared groups", "2 mutual connections"],
  ])("explains a match with %i shared group(s) and mutual connection(s)", async (n, groupReason, mutualReason) => {
    const common = { city: "MIA", college: "sciences", major: "Marine Biology", grad_year: 2015 };
    const me = await w.alumni({ ...common, interests: ["surf", "chess"], open_to: ["mentoring"] });
    const them = await w.alumni({ ...common, interests: ["chess", "surf", "tennis"], open_to: ["hiring", "mentoring"] });
    for (let i = 0; i < n; i++) {
      await them.rpc("join_group", { p_group: await makeGroup(me, { p_name: `Shared ${i}` }) });
      const friend = await w.alumni();
      await connect(me, friend);
      await connect(friend, them);
    }
    const s = await find(me, them.id);
    expect(s).toMatchObject({
      shared_interests: ["chess", "surf"],
      shared_groups: n,
      mutual_connections: n,
      reasons: ["Both into Chess, Surf", groupReason, mutualReason, "Also in Miami", "Also studied Marine Biology", "Open to mentoring"],
      score: 13 + 6 * n,
    });
  });

  it("gives no reasons when nothing is shared", async () => {
    const me = await w.alumni({ city: "MIA", college: "sciences", major: "Marine Biology", grad_year: 1990, interests: ["surf"] });
    const them = await w.student({ city: "SEA", college: "design", major: "Architecture", grad_year: 2029, interests: ["chess"] });
    expect(await find(me, them.id)).toMatchObject({ shared_interests: [], shared_groups: 0, mutual_connections: 0, reasons: [], score: 0 });
  });

  it("counts only accepted connections as mutual", async () => {
    const me = await w.alumni();
    const them = await w.alumni();
    const friend = await w.alumni();
    await connect(me, friend);
    await friend.rpc("connect", { p_other: them.id });
    expect((await find(me, them.id))?.mutual_connections).toBe(0);
  });

  it("uses interest labels and lists them alphabetically", async () => {
    const me = await w.alumni({ interests: ["game-day", "board-games"] });
    const them = await w.alumni({ interests: ["board-games", "game-day"] });
    expect((await find(me, them.id))?.reasons[0]).toBe("Both into Board games, Game day");
  });
});

describe("suggest_people exclusions", () => {
  it("excludes you, officials, non-discoverable people and anyone with a connection row", async () => {
    const me = await w.alumni();
    const control = await w.alumni();
    const official = await w.official();
    const hidden = await w.alumni({ discoverable: false });
    const outgoing = await w.alumni();
    const incoming = await w.student();
    const accepted = await w.alumni();
    await me.rpc("connect", { p_other: outgoing.id });
    await incoming.rpc("connect", { p_other: me.id });
    await connect(me, accepted);
    await me.rpc("connect", { p_other: "priya" });
    const found = ids(await suggest(me));
    expect(found).toContain(control.id);
    for (const id of [me.id, official.id, "ar", hidden.id, outgoing.id, incoming.id, accepted.id, "priya"]) expect(found).not.toContain(id);
  });

  it("suggests someone again after the connection is removed", async () => {
    const me = await w.alumni();
    const them = await w.alumni();
    await connect(me, them);
    expect(ids(await suggest(me))).not.toContain(them.id);
    await me.rpc("remove_connection", { p_other: them.id });
    expect(ids(await suggest(me))).toContain(them.id);
  });

  it.each([["student"], ["alumni"]] as const)("p_kinds filters to %s", async (kind) => {
    const me = await w.alumni();
    const match = await w[kind]();
    const rows = await suggest(me, { p_kinds: [kind] });
    expect(ids(rows)).toContain(match.id);
    expect(rows.every((r) => r.kind === kind)).toBe(true);
  });

  it.each([
    ["a user with no profile", () => w.user()],
    ["anon", async () => w.anon],
  ])("returns nothing for %s", async (_, who) => {
    expect(await (await who()).rows("suggest_people", {})).toEqual([]);
  });
});

describe("suggest_people ranking and limits", () => {
  it("ranks more overlap higher", async () => {
    const me = await w.alumni({ interests: ["rowing", "soccer", "cycling"] });
    const three = await w.alumni({ interests: ["cycling", "rowing", "soccer"] });
    const one = await w.alumni({ interests: ["soccer"] });
    const none = await w.alumni({ interests: [] });
    const two = await w.alumni({ interests: ["rowing", "cycling"] });
    const rows = await suggest(me);
    const order = [three, two, one, none].map((a) => ids(rows).indexOf(a.id));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const score = (a: Actor) => rows.find((r) => r.id === a.id)!.score;
    expect(score(three) - score(two)).toBe(3);
    expect(score(two) - score(one)).toBe(3);
    expect(score(one) - score(none)).toBe(3);
  });

  it("ranks a shared group above a shared interest", async () => {
    const me = await w.alumni({ interests: ["rowing"] });
    const groupMate = await w.alumni({ interests: [] });
    const rower = await w.alumni({ interests: ["rowing"] });
    await groupMate.rpc("join_group", { p_group: await makeGroup(me) });
    const found = ids(await suggest(me));
    expect(found.indexOf(groupMate.id)).toBeLessThan(found.indexOf(rower.id));
  });

  it("orders by score, highest first", async () => {
    const me = await w.alumni({ interests: ["tennis", "hiking"] });
    const scores = (await suggest(me)).map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("defaults to 20, caps p_lim at 100 and pages with p_off", async () => {
    const me = await w.alumni();
    await addUnclaimed(105);
    expect(await me.rows("suggest_people", {})).toHaveLength(20);
    const all = await me.rows("suggest_people", { p_lim: 500 });
    expect(all).toHaveLength(100);
    expect(ids(await me.rows("suggest_people", { p_lim: 5, p_off: 10 }))).toEqual(ids(all.slice(10, 15)));
  });

  it("clamps negative p_lim and p_off to 0", async () => {
    const me = await w.alumni();
    expect(await me.rows("suggest_people", { p_lim: -1 })).toEqual([]);
    expect(ids(await me.rows("suggest_people", { p_lim: 5, p_off: -3 }))).toEqual(ids(await me.rows("suggest_people", { p_lim: 5 })));
  });
});
