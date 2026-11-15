import { describe, expect, it } from "vitest";
import { type Actor, type Row, world } from "./support/actors";
import { setupDb } from "./support/db";
import { connect, inDays, makeEvent, makeGroup, rsvpMany } from "./support/fixtures";

const h = setupDb();
const w = world(h);

const ofType = (a: Actor, type: string, where: Row = {}) => a.notifications({ type, ...where });
const inHours = (n: number) => new Date(Date.now() + n * 36e5).toISOString();

/** "Sat 6:30 PM" / "6:30 PM" in a time zone, the way fmt_local and notify_happening_soon print it. */
function local(iso: string, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit", hour12: true })
    .formatToParts(new Date(iso));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const time = `${p.hour}:${p.minute} ${p.dayPeriod}`;
  return { time, when: `${p.weekday} ${time}` };
}

async function post(author: Actor, o: Row = {}) {
  const [row] = await author.insert("posts", { author_id: author.id, kind: "discussion", title: "Hello", body: "Body", ...o });
  return row.id as string;
}

async function comment(author: Actor, postId: string, body = "Nice", parentId: string | null = null) {
  const [row] = await author.insert("post_comments", { post_id: postId, author_id: author.id, body, parent_id: parentId });
  return row.id as string;
}

describe("connection notifications", () => {
  it("connection_request goes to the addressee with shared interest labels ordered by label", async () => {
    const ada = await w.alumni({ first_name: "Ada", last_name: "Lovelace", interests: ["tennis", "robotics", "board-games"] });
    const bo = await w.alumni({ interests: ["board-games", "hiking", "tennis"] });
    await ada.rpc("connect", { p_other: bo.id });
    const [n, ...rest] = await ofType(bo, "connection_request");
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ title: "Ada Lovelace wants to connect", body: "You both like Board games, Tennis", actor_id: ada.id, link: "/directory" });
    expect(await ofType(ada, "connection_request")).toEqual([]);
  });

  it("connection_request has an empty body when nothing is shared", async () => {
    const a = await w.alumni({ interests: ["tennis"] });
    const b = await w.alumni({ interests: ["chess"] });
    await a.rpc("connect", { p_other: b.id });
    expect((await ofType(b, "connection_request"))[0].body).toBe("");
  });

  it.each([
    ["connect back", (b: Actor, a: Actor) => b.rpc("connect", { p_other: a.id })],
    ["respond_connection", (b: Actor, a: Actor) => b.rpc("respond_connection", { p_other: a.id, p_accept: true })],
  ])("connection_accepted goes to the requester (%s)", async (_, accept) => {
    const a = await w.alumni();
    const b = await w.alumni({ first_name: "Bea", last_name: "Accepts" });
    await a.rpc("connect", { p_other: b.id });
    await accept(b, a);
    const ns = await ofType(a, "connection_accepted");
    expect(ns).toHaveLength(1);
    expect(ns[0]).toMatchObject({ title: "Bea Accepts accepted your connection", actor_id: b.id });
    expect(await ofType(b, "connection_accepted")).toEqual([]);
  });

  it("declining a request sends nothing", async () => {
    const a = await w.alumni();
    const b = await w.alumni();
    await a.rpc("connect", { p_other: b.id });
    await b.rpc("respond_connection", { p_other: a.id, p_accept: false });
    expect(await ofType(a, "connection_accepted")).toEqual([]);
  });
});

describe("invite notifications", () => {
  it("invite to an event, then invite_accepted when the invitee accepts", async () => {
    const host = await w.alumni({ first_name: "Hal", last_name: "Host" });
    const guest = await w.student({ first_name: "Gus", last_name: "Guest" });
    const ev = await makeEvent(host, { p_title: "Rooftop Hangout" });
    await host.rpc("send_invites", { p_invitees: [guest.id], p_event: ev, p_message: "Come through" });
    const [inv, ...more] = await ofType(guest, "invite");
    expect(more).toEqual([]);
    expect(inv).toMatchObject({ title: "Hal Host invited you to Rooftop Hangout", body: "Come through", icon: "cal", actor_id: host.id, event_id: ev });
    expect(inv.invite_id).toBeTruthy();

    await guest.rpc("respond_invite", { p_invite: inv.invite_id, p_accept: true });
    const acc = await ofType(host, "invite_accepted");
    expect(acc).toHaveLength(1);
    expect(acc[0]).toMatchObject({ title: "Gus Guest accepted your invite to Rooftop Hangout", actor_id: guest.id, event_id: ev, invite_id: inv.invite_id });
  });

  it("group invite uses the group name; accepting by joining notifies the inviter", async () => {
    const owner = await w.alumni({ first_name: "Olga", last_name: "Owner" });
    const guest = await w.alumni({ first_name: "Gil", last_name: "Joiner" });
    const g = await makeGroup(owner, { p_name: "Kite Flyers", p_join_policy: "invite" });
    await owner.rpc("send_invites", { p_invitees: [guest.id], p_group: g });
    expect((await ofType(guest, "invite"))[0]).toMatchObject({ title: "Olga Owner invited you to Kite Flyers", icon: "users", group_id: g });
    await guest.rpc("join_group", { p_group: g });
    expect((await ofType(owner, "invite_accepted")).map((n) => n.title)).toEqual(["Gil Joiner accepted your invite to Kite Flyers"]);
  });

  it("RSVPing to an invited event counts as accepting", async () => {
    const host = await w.alumni();
    const guest = await w.alumni({ first_name: "Rae", last_name: "Rsvp" });
    const ev = await makeEvent(host, { p_title: "Pottery" });
    await host.rpc("send_invites", { p_invitees: [guest.id], p_event: ev });
    await guest.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    expect((await ofType(host, "invite_accepted")).map((n) => n.title)).toEqual(["Rae Rsvp accepted your invite to Pottery"]);
  });

  it("declining an invite sends nothing", async () => {
    const host = await w.alumni();
    const guest = await w.alumni();
    const ev = await makeEvent(host);
    await host.rpc("send_invites", { p_invitees: [guest.id], p_event: ev });
    const [inv] = await ofType(guest, "invite");
    await guest.rpc("respond_invite", { p_invite: inv.invite_id, p_accept: false });
    expect(await ofType(host, "invite_accepted")).toEqual([]);
  });
});

describe("friend_going", () => {
  async function scene(eventOpts: Row = {}) {
    const host = await w.alumni();
    const goer = await w.alumni({ first_name: "Gia", last_name: "Going" });
    const friend = await w.alumni();
    await connect(goer, friend);
    const startsAt = inDays(4);
    const ev = await makeEvent(host, { p_title: "Trivia Night", p_starts_at: startsAt, ...eventOpts });
    return { host, goer, friend, ev, startsAt };
  }

  it("tells the attendee's connections, in the event city's time zone", async () => {
    const { goer, friend, ev, startsAt } = await scene({ p_city: "SFO" });
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    const ns = await ofType(friend, "friend_going");
    expect(ns).toHaveLength(1);
    expect(ns[0]).toMatchObject({
      title: "Gia Going is going to Trivia Night",
      body: `${local(startsAt, "America/Los_Angeles").when}. Want to join?`,
      icon: "cal", actor_id: goer.id, event_id: ev, dedupe_key: `friend_going:${ev}`,
    });
  });

  it("maybe -> going notifies; maybe alone doesn't", async () => {
    const { goer, friend, ev } = await scene();
    await goer.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    expect(await ofType(friend, "friend_going")).toEqual([]);
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    expect(await ofType(friend, "friend_going")).toHaveLength(1);
  });

  it("skips non-connections, pending connections, the goer and connections already attending", async () => {
    const { goer, ev } = await scene();
    const stranger = await w.alumni();
    const pending = await w.alumni();
    await goer.rpc("connect", { p_other: pending.id });
    const going = await w.alumni();
    const maybe = await w.alumni();
    await connect(goer, going);
    await connect(goer, maybe);
    await going.rpc("rsvp", { p_event: ev, p_status: "going" });
    await maybe.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    for (const a of [stranger, pending, going, maybe, goer]) expect(await ofType(a, "friend_going", { actor_id: goer.id })).toEqual([]);
  });

  it("skips connections who can't see the event", async () => {
    const owner = await w.alumni();
    const g = await makeGroup(owner);
    const goer = await w.alumni();
    const outsider = await w.alumni();
    const member = await w.alumni();
    await connect(goer, outsider);
    await connect(goer, member);
    for (const a of [goer, member]) await a.rpc("join_group", { p_group: g });
    const ev = await makeEvent(owner, { p_group_id: g, p_visibility: "group" });
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    expect(await ofType(member, "friend_going")).toHaveLength(1);
    expect(await ofType(outsider, "friend_going")).toEqual([]);
  });

  it("is deduped per event: re-RSVPs and other friends going don't repeat it", async () => {
    const { goer, friend, ev } = await scene();
    const other = await w.alumni();
    await connect(other, friend);
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    await goer.rpc("rsvp", { p_event: ev, p_status: "none" });
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    await other.rpc("rsvp", { p_event: ev, p_status: "going" });
    const ns = await ofType(friend, "friend_going");
    expect(ns).toHaveLength(1);
    expect(ns[0].actor_id).toBe(goer.id);
    const ev2 = await makeEvent(await w.alumni(), { p_title: "Second" });
    await goer.rpc("rsvp", { p_event: ev2, p_status: "going" });
    expect(await ofType(friend, "friend_going")).toHaveLength(2);
  });

  it("not for past events", async () => {
    const { goer, friend, ev } = await scene({ p_starts_at: inDays(-1) });
    await goer.rpc("rsvp", { p_event: ev, p_status: "going" });
    expect(await ofType(friend, "friend_going")).toEqual([]);
  });

  it("not for cancelled events", async () => {
    const { host, goer, friend, ev } = await scene();
    await host.update("events", { cancelled_at: new Date().toISOString() }, { id: ev });
    await w.admin.insert("event_attendees", { event_id: ev, profile_id: goer.id, status: "going" });
    expect(await ofType(friend, "friend_going")).toEqual([]);
  });

  it("the host's connections hear about a new event (host is auto-RSVP'd)", async () => {
    const host = await w.alumni({ first_name: "Hana", last_name: "Hosts" });
    const friend = await w.alumni();
    await connect(host, friend);
    await makeEvent(host, { p_title: "Ramen Run" });
    expect((await ofType(friend, "friend_going")).map((n) => n.title)).toEqual(["Hana Hosts is going to Ramen Run"]);
  });
});

describe("event_buzz", () => {
  /** going_count is preset before any recipient exists, so lower thresholds crossed on the way reach nobody. */
  async function scene(preset: number, eventOpts: Row = {}) {
    const host = await w.alumni();
    const g = await makeGroup(host, { p_name: "Meeple Society" });
    const startsAt = inDays(5);
    const ev = await makeEvent(host, { p_title: "Catan Marathon", p_starts_at: startsAt, p_group_id: g, p_tags: ["board-games"], ...eventOpts });
    await w.admin.update("events", { going_count: preset }, { id: ev });
    const member = await w.alumni({ city: "NYC" });
    await member.rpc("join_group", { p_group: g });
    const invitee = await w.alumni({ city: "NYC" });
    await host.rpc("send_invites", { p_invitees: [invitee.id], p_event: ev });
    const fan = await w.alumni({ interests: ["board-games"] });
    const downFor = await w.student({ down_for: ["board-games"] });
    const yes = [member, invitee, fan, downFor];
    const farFan = await w.alumni({ city: "NYC", interests: ["board-games"] });
    const neighbor = await w.alumni({ interests: ["tennis"] });
    const attendee = await w.alumni({ interests: ["board-games"] });
    const maybe = await w.alumni({ interests: ["board-games"] });
    await maybe.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    const no = [host, farFan, neighbor, attendee, maybe];
    return { host, ev, startsAt, attendee, yes, no };
  }

  const go = (ev: string, a: Actor) => a.rpc("rsvp", { p_event: ev, p_status: "going" });

  it("crossing 5 notifies group members, pending invitees and same-city interest/down_for matches only", async () => {
    const { ev, startsAt, attendee, yes, no } = await scene(4);
    await go(ev, attendee);
    expect((await w.admin.one("events", { id: ev }))?.going_count).toBe(5);
    for (const a of yes) {
      const ns = await ofType(a, "event_buzz");
      expect(ns).toHaveLength(1);
      expect(ns[0]).toMatchObject({
        title: "5 Yellow Jackets are headed to Catan Marathon",
        body: `${local(startsAt, "America/New_York").when}. Want to join?`,
        icon: "users", event_id: ev, dedupe_key: `event_buzz:${ev}`,
      });
    }
    for (const a of no) expect(await ofType(a, "event_buzz")).toEqual([]);
  });

  it.each([5, 10, 25, 50, 100])("fires when going_count reaches %i", async (t) => {
    const { ev, attendee, yes } = await scene(t - 1);
    await go(ev, attendee);
    for (const a of yes) expect((await ofType(a, "event_buzz")).map((n) => n.title)).toEqual([`${t} Yellow Jackets are headed to Catan Marathon`]);
  });

  it.each([3, 5, 11, 30, 60])("does not fire going from %i to the next count", async (n) => {
    const { ev, attendee, yes } = await scene(n);
    await go(ev, attendee);
    for (const a of yes) expect(await ofType(a, "event_buzz")).toEqual([]);
  });

  it("is sent only once per event per recipient", async () => {
    const { ev, attendee, yes } = await scene(4);
    await go(ev, attendee);
    await w.admin.update("events", { going_count: 10 }, { id: ev });
    await w.admin.update("events", { going_count: 25 }, { id: ev });
    for (const a of yes) expect((await ofType(a, "event_buzz")).map((n) => n.title)).toEqual(["5 Yellow Jackets are headed to Catan Marathon"]);
  });

  it("not for cancelled events", async () => {
    const { ev, yes } = await scene(4);
    await w.admin.update("events", { cancelled_at: new Date().toISOString() }, { id: ev });
    await w.admin.update("events", { going_count: 5 }, { id: ev });
    for (const a of yes) expect(await ofType(a, "event_buzz")).toEqual([]);
  });

  it("not for past events", async () => {
    const { ev, yes } = await scene(4, { p_starts_at: inDays(-1) });
    await w.admin.update("events", { going_count: 5 }, { id: ev });
    for (const a of yes) expect(await ofType(a, "event_buzz")).toEqual([]);
  });

  it("skips people who can't see the event", async () => {
    const host = await w.student();
    const ev = await makeEvent(host, { p_tags: ["chess"], p_audience: "student" });
    const alum = await w.alumni({ interests: ["chess"] });
    const stu = await w.student({ interests: ["chess"] });
    await w.admin.update("events", { going_count: 5 }, { id: ev });
    expect(await ofType(alum, "event_buzz")).toEqual([]);
    expect(await ofType(stu, "event_buzz")).toHaveLength(1);
  });
});

describe("post fan-out", () => {
  it("group post reaches group members only (not the author), respecting audience", async () => {
    const author = await w.alumni({ first_name: "Pat", last_name: "Poster" });
    const g = await makeGroup(author);
    const alum = await w.alumni();
    const stu = await w.student();
    for (const a of [alum, stu]) await a.rpc("join_group", { p_group: g });
    const outsider = await w.alumni();

    const p = await post(author, { group_id: g, title: "Court booked", body: "x".repeat(200) });
    const [n] = await ofType(alum, "post");
    expect(n).toMatchObject({ title: "Pat Poster: Court booked", body: "x".repeat(140), icon: "send", actor_id: author.id, group_id: g, post_id: p, dedupe_key: `post:${p}` });
    expect(await ofType(stu, "post")).toHaveLength(1);
    expect(await ofType(outsider, "post")).toEqual([]);
    expect(await ofType(author, "post")).toEqual([]);

    const p2 = await post(author, { group_id: g, audience: "alumni" });
    expect(await ofType(alum, "post", { post_id: p2 })).toHaveLength(1);
    expect(await ofType(stu, "post", { post_id: p2 })).toEqual([]);
  });

  it("announcement reaches its audience", async () => {
    const official = await w.official();
    const stu = await w.student();
    const alum = await w.alumni({ city: "SEA" });
    const p = await post(official, { kind: "announcement", audience: "student" });
    expect(await ofType(stu, "post", { post_id: p })).toHaveLength(1);
    expect(await ofType(alum, "post", { post_id: p })).toEqual([]);
    const all = await post(official, { kind: "announcement", audience: "all" });
    for (const a of [stu, alum]) expect(await ofType(a, "post", { post_id: all })).toHaveLength(1);
  });

  it("announcement with a city reaches only that city", async () => {
    const author = await w.alumni({ city: "ATL" });
    const nyc = await w.alumni({ city: "NYC" });
    const atl = await w.student({ city: "ATL" });
    const p = await post(author, { kind: "announcement", city: "NYC" });
    expect(await ofType(nyc, "post", { post_id: p })).toHaveLength(1);
    expect(await ofType(atl, "post", { post_id: p })).toEqual([]);
  });

  it.each([
    ["mentorship", ["mentoring"], ["referrals", "coffee"]],
    ["referral", ["referrals"], ["mentoring"]],
    ["internship", ["internship"], ["co-op", "full-time"]],
  ])("opportunity %s reaches profiles whose open_to matches", async (oppType, match, miss) => {
    const author = await w.alumni();
    const yes = await w.student({ open_to: match, city: "SEA" });
    const no = await w.student({ open_to: miss });
    const p = await post(author, { kind: "opportunity", opp_type: oppType, title: "Role", company: "Acme" });
    expect(await ofType(yes, "post", { post_id: p })).toHaveLength(1);
    expect(await ofType(no, "post", { post_id: p })).toEqual([]);
  });

  it("opportunity respects audience", async () => {
    const official = await w.official();
    const alum = await w.alumni({ open_to: ["internship"] });
    const stu = await w.student({ open_to: ["internship"] });
    const p = await post(official, { kind: "opportunity", opp_type: "internship", audience: "student" });
    expect(await ofType(stu, "post", { post_id: p })).toHaveLength(1);
    expect(await ofType(alum, "post", { post_id: p })).toEqual([]);
  });

  it("lfg reaches the post city where the activity is in interests or down_for", async () => {
    const author = await w.student({ city: "ATL" });
    const fan = await w.alumni({ city: "NYC", interests: ["board-games"] });
    const downFor = await w.student({ city: "NYC", down_for: ["board-games"] });
    const atlFan = await w.alumni({ city: "ATL", interests: ["board-games"] });
    const nycOther = await w.alumni({ city: "NYC", interests: ["tennis"] });
    const p = await post(author, { kind: "lfg", activity: "Board games", city: "NYC" });
    for (const a of [fan, downFor]) expect(await ofType(a, "post", { post_id: p })).toHaveLength(1);
    for (const a of [atlFan, nycOther]) expect(await ofType(a, "post", { post_id: p })).toEqual([]);
  });

  it("lfg without a city uses the author's city", async () => {
    const author = await w.student({ city: "AUS" });
    const aus = await w.alumni({ city: "AUS", down_for: ["climbing"] });
    const atl = await w.alumni({ city: "ATL", down_for: ["climbing"] });
    const p = await post(author, { kind: "lfg", activity: "climbing" });
    expect(await ofType(aus, "post", { post_id: p })).toHaveLength(1);
    expect(await ofType(atl, "post", { post_id: p })).toEqual([]);
  });

  it("lfg without an activity reaches nobody", async () => {
    const author = await w.student();
    const a = await w.alumni({ interests: ["running"], down_for: ["running"] });
    await post(author, { kind: "lfg", activity: null });
    expect(await ofType(a, "post")).toEqual([]);
  });

  it("discussion reaches nobody", async () => {
    const author = await w.alumni();
    const a = await w.alumni({ interests: ["running"], open_to: ["mentoring"] });
    await post(author, { kind: "discussion", activity: "running", city: "ATL" });
    expect(await ofType(a, "post")).toEqual([]);
  });
});

describe("comment notifications", () => {
  it("a comment notifies the post author; the commenter gets nothing", async () => {
    const author = await w.alumni();
    const bo = await w.alumni({ first_name: "Bo", last_name: "Commenter" });
    const p = await post(author, { title: "Weekend plans" });
    await comment(bo, p, "y".repeat(200));
    const ns = await ofType(author, "comment");
    expect(ns).toHaveLength(1);
    expect(ns[0]).toMatchObject({ title: "Bo Commenter replied to Weekend plans", body: "y".repeat(140), icon: "mail", actor_id: bo.id, post_id: p });
    expect(await ofType(bo, "comment")).toEqual([]);
  });

  it("a reply notifies the post author and the parent comment's author", async () => {
    const author = await w.alumni();
    const bo = await w.alumni();
    const cy = await w.alumni({ first_name: "Cy", last_name: "Replier" });
    const p = await post(author, { title: "Weekend plans" });
    const c = await comment(bo, p);
    await comment(cy, p, "Agreed", c);
    expect((await ofType(author, "comment")).map((n) => n.title)).toEqual(["Cy Replier replied to Weekend plans", expect.stringContaining("replied to Weekend plans")]);
    expect((await ofType(bo, "comment")).map((n) => n.title)).toEqual(["Cy Replier replied to your comment"]);
    expect(await ofType(cy, "comment")).toEqual([]);
  });

  it("is not duplicated when the parent comment's author is the post author", async () => {
    const author = await w.alumni();
    const bo = await w.alumni();
    const p = await post(author);
    const c = await comment(author, p);
    await comment(bo, p, "Reply", c);
    expect(await ofType(author, "comment")).toHaveLength(1);
  });

  it("the post author replying to a comment notifies only the comment author", async () => {
    const author = await w.alumni({ first_name: "Ann", last_name: "Author" });
    const bo = await w.alumni();
    const p = await post(author);
    const c = await comment(bo, p);
    await comment(author, p, "Thanks", c);
    expect(await ofType(author, "comment")).toHaveLength(1);
    expect((await ofType(bo, "comment")).map((n) => n.title)).toEqual(["Ann Author replied to your comment"]);
  });
});

describe("message notifications", () => {
  it("a direct message notifies only the other member", async () => {
    const a = await w.alumni({ first_name: "Mo", last_name: "Messenger" });
    const b = await w.alumni();
    const t = await a.rpc<string>("start_thread", { p_other: b.id });
    await a.insert("messages", { thread_id: t, sender_id: a.id, body: "z".repeat(200) });
    const ns = await ofType(b, "message");
    expect(ns).toHaveLength(1);
    expect(ns[0]).toMatchObject({ title: "Mo Messenger messaged you", body: "z".repeat(140), icon: "mail", actor_id: a.id, thread_id: t });
    expect(await ofType(a, "message")).toEqual([]);
  });

  it("group and event chat messages notify nobody", async () => {
    const owner = await w.alumni();
    const member = await w.alumni();
    const g = await makeGroup(owner);
    await member.rpc("join_group", { p_group: g });
    const [gt] = await owner.select("threads", { group_id: g });
    await owner.insert("messages", { thread_id: gt.id, sender_id: owner.id, body: "hi group" });
    const ev = await makeEvent(owner);
    await member.rpc("rsvp", { p_event: ev, p_status: "going" });
    const [et] = await owner.select("threads", { event_id: ev });
    await owner.insert("messages", { thread_id: et.id, sender_id: owner.id, body: "hi event" });
    expect(await ofType(member, "message")).toEqual([]);
  });
});

describe("badge notifications", () => {
  it("signup badges notify the owner", async () => {
    const s = await w.student();
    const titles = (await ofType(s, "badge")).map((n) => n.title).sort();
    expect(titles).toEqual(["You earned the Current Yellow Jacket badge", "You earned the Early AlumWorks badge"]);
    expect((await ofType(s, "badge", { dedupe_key: "badge:buzz" }))[0]).toMatchObject({ body: "A current Georgia Tech student", link: "/profile" });
  });

  it("a re-awarded badge doesn't notify twice", async () => {
    const a = await w.alumni();
    await makeGroup(a);
    await w.admin.delete("profile_badges", { profile_id: a.id, badge: "founder" });
    await makeGroup(a);
    expect(await a.badges()).toContain("founder");
    expect(await ofType(a, "badge", { dedupe_key: "badge:founder" })).toHaveLength(1);
  });
});

describe("notify()", () => {
  it("skips self-notifications and unclaimed profiles", async () => {
    const a = await w.alumni();
    await w.admin.rpc("notify", { p_profile: a.id, p_type: "test", p_title: "Self", p_actor: a.id });
    await w.admin.rpc("notify", { p_profile: "priya", p_type: "test", p_title: "Unclaimed" });
    expect(await ofType(a, "test")).toEqual([]);
    expect(await w.admin.count("notifications", { profile_id: "priya" })).toBe(0);
    await w.admin.rpc("notify", { p_profile: a.id, p_type: "test", p_title: "Ok", p_actor: "priya" });
    expect((await ofType(a, "test")).map((n) => n.title)).toEqual(["Ok"]);
  });

  it("is idempotent per recipient and dedupe_key", async () => {
    const a = await w.alumni();
    const b = await w.alumni();
    for (let i = 0; i < 2; i++) {
      for (const x of [a, b]) await w.admin.rpc("notify", { p_profile: x.id, p_type: "test", p_title: "Once", p_dedupe: "k1" });
      await w.admin.rpc("notify", { p_profile: a.id, p_type: "test", p_title: "Always" });
    }
    expect((await ofType(a, "test")).map((n) => n.title).sort()).toEqual(["Always", "Always", "Once"]);
    expect(await ofType(b, "test")).toHaveLength(1);
  });

  it.each([
    ["notify", { p_profile: "priya", p_type: "x", p_title: "y" }],
    ["ensure_thread_member", { p_kind: "group", p_ref: "i3", p_profile: "priya" }],
    ["drop_thread_member", { p_kind: "group", p_ref: "i3", p_profile: "aisha" }],
  ])("%s is not executable by authenticated", async (fn, args) => {
    const a = await w.alumni();
    await expect(a.rpc(fn, args)).rejects.toThrow("permission denied");
  });
});

describe("notify_happening_soon", () => {
  async function scene(eventOpts: Row = {}, going = 3) {
    const host = await w.alumni();
    const g = await makeGroup(host);
    const startsAt = inHours(2);
    const ev = await makeEvent(host, { p_title: "Darkroom Social", p_starts_at: startsAt, p_tags: ["photography"], p_group_id: g, ...eventOpts });
    const buddy = await w.alumni({ city: "NYC" });
    await buddy.rpc("rsvp", { p_event: ev, p_status: "going" });
    const fan = await w.alumni({ interests: ["photography"] });
    const downFor = await w.student({ down_for: ["photography"] });
    const member = await w.alumni();
    await member.rpc("join_group", { p_group: g });
    const friend = await w.alumni();
    await connect(friend, buddy);
    const yes = [fan, downFor, member, friend];
    const farFan = await w.alumni({ city: "NYC", interests: ["photography"] });
    const neighbor = await w.alumni({ interests: ["tennis"] });
    const attendee = await w.alumni({ interests: ["photography"] });
    await attendee.rpc("rsvp", { p_event: ev, p_status: "maybe" });
    const no = [host, buddy, farFan, neighbor, attendee];
    await w.admin.update("events", { going_count: going }, { id: ev });
    return { ev, startsAt, yes, no };
  }
  const soon = (ev: string, a: Actor) => ofType(a, "happening_soon", { event_id: ev });

  it("notifies same-city matches by interest, down_for, group or a going connection", async () => {
    const { ev, startsAt, yes, no } = await scene();
    await w.admin.rpc("notify_happening_soon");
    for (const a of yes) {
      const ns = await soon(ev, a);
      expect(ns).toHaveLength(1);
      expect(ns[0]).toMatchObject({
        title: `3 Yellow Jackets are headed to Darkroom Social at ${local(startsAt, "America/New_York").time}`,
        body: "Starting soon near you. Want to join?", icon: "users", dedupe_key: `soon:${ev}`,
      });
    }
    for (const a of no) expect(await soon(ev, a)).toEqual([]);
  });

  it("is deduped per event", async () => {
    const { ev, yes } = await scene();
    await w.admin.rpc("notify_happening_soon");
    await w.admin.rpc("notify_happening_soon");
    for (const a of yes) expect(await soon(ev, a)).toHaveLength(1);
  });

  it("respects p_min_going", async () => {
    const { ev, yes } = await scene({}, 2);
    await w.admin.rpc("notify_happening_soon");
    expect(await soon(ev, yes[0])).toEqual([]);
    await w.admin.rpc("notify_happening_soon", { p_min_going: 2 });
    expect(await soon(ev, yes[0])).toHaveLength(1);
  });

  it("respects p_window", async () => {
    const { ev, yes } = await scene({ p_starts_at: inHours(8) });
    await w.admin.rpc("notify_happening_soon");
    expect(await soon(ev, yes[0])).toEqual([]);
    await w.admin.rpc("notify_happening_soon", { p_window: "12 hours" });
    expect(await soon(ev, yes[0])).toHaveLength(1);
  });

  it("skips cancelled and already-started events", async () => {
    const { ev, yes } = await scene();
    const started = await scene({ p_starts_at: inHours(-1) });
    await w.admin.update("events", { cancelled_at: new Date().toISOString() }, { id: ev });
    await w.admin.rpc("notify_happening_soon");
    expect(await soon(ev, yes[0])).toEqual([]);
    expect(await soon(started.ev, started.yes[0])).toEqual([]);
  });

  it("skips people who can't see the event", async () => {
    const host = await w.student();
    const ev = await makeEvent(host, { p_starts_at: inHours(2), p_tags: ["photography"], p_audience: "student" });
    await rsvpMany(ev, [await w.student(), await w.student()]);
    const alum = await w.alumni({ interests: ["photography"] });
    const stu = await w.student({ interests: ["photography"] });
    await w.admin.rpc("notify_happening_soon");
    expect(await soon(ev, alum)).toEqual([]);
    expect(await soon(ev, stu)).toHaveLength(1);
  });

  it("is not executable by authenticated", async () => {
    const a = await w.alumni();
    await expect(a.rpc("notify_happening_soon")).rejects.toThrow("permission denied");
  });
});
