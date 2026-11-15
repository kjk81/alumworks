// Every server action, table-driven. Each row says which RPC or table write the action performs and with what
// exact parameters; the shared checks below then cover demo mode, missing profiles, error passthrough and data.
// Adding an action: add one row. The completeness test fails until you do.
import { describe, expect, it } from "vitest";
import * as connections from "@/app/actions/connections";
import * as events from "@/app/actions/events";
import * as groups from "@/app/actions/groups";
import * as imports from "@/app/actions/imports";
import * as inbox from "@/app/actions/inbox";
import * as invites from "@/app/actions/invites";
import * as posts from "@/app/actions/posts";
import * as profile from "@/app/actions/profile";
import type { Result } from "@/lib/server/action";
import { createClient } from "@/lib/supabase/server";
import { type Call, fail, filterValue, ok, type Query, type Res } from "../../support/fake-supabase";
import { ics } from "../../support/ics";
import { page } from "../../support/html";
import { stubFetch } from "../../support/net";
import { asPersona, LIVE_PERSONAS, type World } from "../../support/personas";

type Target = { rpc: string; args: Record<string, unknown> } | { table: string; action: Query["action"]; payload?: unknown; filters?: Call[] };

type Entry = {
  call: () => Promise<Result<unknown>>;
  target: Target;
  /** Scripted response for the target; `data` is what the action should resolve to. */
  respond?: Res;
  data?: unknown;
  setup?: (w: World) => void;
};

const MODULES = { connections, events, groups, imports, inbox, invites, posts, profile };
const any = expect.any(String);
const CAL = "https://api.lu.ma/ics/get?entity=calendar&id=cal-123";
const LINK = "https://lu.ma/robotics-night";

const REGISTRY: Record<string, Entry> = {
  // ---------- profile ----------
  "profile.saveProfile": {
    call: () => profile.saveProfile({ firstName: "Riley", gradYear: 2027, openTo: ["mentoring"] }),
    target: { table: "profiles", action: "update", payload: { first_name: "Riley", grad_year: 2027, open_to: ["mentoring"] }, filters: [{ op: "eq", args: ["id", "$me"] }] },
  },
  "profile.completeOnboarding": {
    call: () => profile.completeOnboarding(["i3", "i35"]),
    target: { rpc: "join_groups", args: { p_groups: ["i3", "i35"] } },
    respond: ok({ joined: 1, failed: [{ group_id: "i35", error: "This group is invite-only" }] }),
    data: { joined: 1, failed: [{ group_id: "i35", error: "This group is invite-only" }] },
  },
  // ---------- connections ----------
  "connections.connect": { call: () => connections.connect("priya"), target: { rpc: "connect", args: { p_other: "priya" } }, respond: ok("pending"), data: "pending" },
  "connections.respondConnection": {
    call: () => connections.respondConnection("priya", false),
    target: { rpc: "respond_connection", args: { p_other: "priya", p_accept: false } },
  },
  "connections.removeConnection": { call: () => connections.removeConnection("priya"), target: { rpc: "remove_connection", args: { p_other: "priya" } } },
  // ---------- groups ----------
  "groups.createGroup": {
    call: () => groups.createGroup({ name: "Run Club" }),
    target: {
      rpc: "create_group",
      args: {
        p_name: "Run Club", p_description: "", p_topic: null, p_tags: [], p_city: null, p_lat: null, p_lng: null, p_audience: "all",
        p_join_policy: "open", p_cover_url: null, p_id: null,
      },
    },
    respond: ok("g-new"),
    setup: ({ sb }) => sb.onTable("threads", ok({ id: "tg-g-new" })),
    data: { id: "g-new", threadId: "tg-g-new" },
  },
  "groups.joinGroup": {
    call: () => groups.joinGroup("i3"),
    target: { rpc: "join_group", args: { p_group: "i3" } },
    respond: ok(true),
    setup: ({ sb }) => sb.onTable("threads", ok({ id: "tg-i3" })),
    data: "tg-i3",
  },
  "groups.joinGroups": {
    call: () => groups.joinGroups(["i3"]),
    target: { rpc: "join_groups", args: { p_groups: ["i3"] } },
    respond: ok({ joined: 1, failed: [] }),
    data: { joined: 1, failed: [] },
  },
  "groups.leaveGroup": { call: () => groups.leaveGroup("i3"), target: { rpc: "leave_group", args: { p_group: "i3" } } },
  "groups.setMemberRole": {
    call: () => groups.setMemberRole("i3", "ben", "admin"),
    target: { rpc: "set_member_role", args: { p_group: "i3", p_profile: "ben", p_role: "admin" } },
  },
  "groups.removeGroupMember": {
    call: () => groups.removeGroupMember("i3", "ben"),
    target: { rpc: "remove_group_member", args: { p_group: "i3", p_profile: "ben" } },
  },
  // ---------- events ----------
  "events.createEvent": {
    call: () => events.createEvent({ title: "Beltline Run", startsAt: "2026-11-21T13:00:00Z" }),
    target: {
      rpc: "create_event",
      args: {
        p_title: "Beltline Run", p_starts_at: "2026-11-21T13:00:00Z", p_ends_at: null, p_description: "", p_venue_name: "", p_address: "",
        p_city: null, p_lat: null, p_lng: null, p_group_id: null, p_audience: "all", p_visibility: "public", p_capacity: null, p_tags: [],
        p_cover_url: null,
      },
    },
    respond: ok("e-new"),
    data: "e-new",
  },
  "events.createEventSeries": {
    call: () => events.createEventSeries({ title: "Saturday run", weekday: 6, startTime: "08:00", startsOn: "2026-11-21" }),
    target: {
      rpc: "create_event_series",
      args: {
        p_title: "Saturday run", p_weekday: 6, p_start_time: "08:00", p_duration: "120 minutes", p_interval_weeks: 1, p_starts_on: "2026-11-21",
        p_until: null, p_tz: null, p_description: "", p_venue_name: "", p_address: "", p_city: null, p_lat: null, p_lng: null, p_group_id: null,
        p_audience: "all", p_visibility: "public", p_tags: [],
      },
    },
    respond: ok("s-new"),
    data: "s-new",
  },
  "events.rsvp": { call: () => events.rsvp("i0", "maybe"), target: { rpc: "rsvp", args: { p_event: "i0", p_status: "maybe" } }, respond: ok("maybe"), data: "maybe" },
  "events.cancelEvent": {
    call: () => events.cancelEvent("i0"),
    target: { table: "events", action: "update", payload: { cancelled_at: any }, filters: [{ op: "eq", args: ["id", "i0"] }] },
    respond: ok([{ id: "i0" }]),
  },
  // ---------- posts ----------
  "posts.createPost": {
    call: () => posts.createPost({ kind: "discussion", title: "First year after GT?" }),
    target: {
      table: "posts",
      action: "insert",
      payload: {
        author_id: "$me", kind: "discussion", title: "First year after GT?", body: "", audience: "all", city: null, group_id: null, event_id: null,
        opp_type: null, company: null, location_text: null, remote: false, apply_url: null, expires_at: null, activity: null, happens_at: null,
      },
    },
    respond: ok({ id: "post-new" }),
    data: "post-new",
  },
  "posts.deletePost": {
    call: () => posts.deletePost("p4"),
    target: { table: "posts", action: "delete", filters: [{ op: "eq", args: ["id", "p4"] }] },
    respond: ok([{ id: "p4" }]),
  },
  "posts.react": {
    call: () => posts.react("p4", "like"),
    target: { table: "post_reactions", action: "upsert", payload: { post_id: "p4", profile_id: "$me", kind: "like" } },
  },
  "posts.comment": {
    call: () => posts.comment("p4", "Same here"),
    target: { table: "post_comments", action: "insert", payload: { post_id: "p4", author_id: "$me", body: "Same here", parent_id: null } },
    respond: ok({ id: 7 }),
    data: 7,
  },
  "posts.deleteComment": {
    call: () => posts.deleteComment(7),
    target: { table: "post_comments", action: "delete", filters: [{ op: "eq", args: ["id", 7] }] },
    respond: ok([{ id: 7 }]),
  },
  // ---------- invites ----------
  "invites.sendInvites": {
    call: () => invites.sendInvites({ eventId: "i0" }, ["s1", "s2"], "Come!"),
    target: { rpc: "send_invites", args: { p_invitees: ["s1", "s2"], p_event: "i0", p_group: null, p_message: "Come!" } },
    respond: ok(2),
    data: 2,
  },
  "invites.createInviteLink": {
    call: () => invites.createInviteLink({ groupId: "i3" }),
    target: { rpc: "create_invite_link", args: { p_event: null, p_group: "i3", p_expires_in: "14 days" } },
    respond: ok("a".repeat(32)),
    data: "a".repeat(32),
  },
  "invites.respondInvite": {
    call: () => invites.respondInvite("inv1", true),
    target: { rpc: "respond_invite", args: { p_invite: "inv1", p_accept: true } },
    respond: ok({ event_id: "i0", group_id: null }),
    data: { event_id: "i0", group_id: null },
  },
  "invites.acceptInviteLink": {
    call: () => invites.acceptInviteLink("tok"),
    target: { rpc: "accept_invite_link", args: { p_token: "tok" } },
    respond: ok({ event_id: null, group_id: "i3" }),
    data: { event_id: null, group_id: "i3" },
  },
  // ---------- inbox ----------
  "inbox.startThread": { call: () => inbox.startThread("priya"), target: { rpc: "start_thread", args: { p_other: "priya", p_post: null } }, respond: ok("t1"), data: "t1" },
  "inbox.sendMessage": {
    call: () => inbox.sendMessage("t1", "hi!"),
    target: { table: "messages", action: "insert", payload: { thread_id: "t1", sender_id: "$me", body: "hi!" } },
  },
  "inbox.markThreadRead": { call: () => inbox.markThreadRead("t1"), target: { rpc: "mark_thread_read", args: { p_thread: "t1" } } },
  "inbox.markNotificationsRead": { call: () => inbox.markNotificationsRead(), target: { rpc: "mark_notifications_read", args: { p_ids: null } } },
  // ---------- imports ----------
  "imports.addCalendar": {
    call: () => imports.addCalendar(CAL),
    target: { table: "external_calendars", action: "insert", payload: { url: CAL, name: "", source: "luma", city: null, group_id: null, added_by: "$me" } },
    respond: ok({ id: "cal1", url: CAL, city: null, group_id: null }),
    setup: () => void stubFetch({ [CAL]: { body: ics([]) } }),
    data: { id: "cal1", imported: 0, cancelled: 0 },
  },
  "imports.importEventLink": {
    call: () => imports.importEventLink(LINK, { startsAt: "2026-12-01T19:00:00Z", title: "Robotics Night" }),
    target: { rpc: "rsvp", args: { p_event: "ev-link", p_status: "going" } },
    respond: ok("going"),
    setup: ({ sb, admin }) => {
      stubFetch({ [LINK]: { body: page() } });
      sb.onTable("profiles", ok({ city: "ATL" }));
      admin.onTable("events", (q) => (q.action === "insert" ? ok({ id: "ev-link" }) : ok(null)));
    },
    data: "ev-link",
  },
};

const ENTRIES = Object.entries(REGISTRY);

const withMe = (v: unknown, me: string): unknown =>
  v === "$me" ? me : Array.isArray(v) ? v.map((x) => withMe(x, me)) : v && typeof v === "object" && !("asymmetricMatch" in v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withMe(x, me)]))
    : v;

function script(w: World, e: Entry, res: Res | undefined) {
  e.setup?.(w);
  if (!res) return;
  if ("rpc" in e.target) w.sb.onRpc(e.target.rpc, res);
  else {
    const { table, action } = e.target;
    w.sb.onTable(table, (q) => (q.action === action ? res : undefined));
  }
}

describe("action registry", () => {
  it("covers every exported server action", () => {
    const exported = Object.entries(MODULES).flatMap(([mod, m]) =>
      Object.entries(m).filter(([, v]) => typeof v === "function").map(([fn]) => `${mod}.${fn}`),
    );
    expect(exported.sort()).toEqual(Object.keys(REGISTRY).sort());
  });
});

describe.each(ENTRIES)("%s", (_name, e) => {
  it("is a no-op in demo mode", async () => {
    asPersona("demo");
    expect(await e.call()).toEqual({ ok: true });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("refuses callers without a profile and touches nothing else", async () => {
    const { sb } = asPersona("noProfile");
    expect(await e.call()).toEqual({ ok: false, error: "No profile" });
    expect(sb.timeline()).toEqual(["rpc:my_profile_id"]);
  });

  it.each(LIVE_PERSONAS)("sends the exact parameters as %s", async (persona) => {
    const w = asPersona(persona);
    script(w, e, e.respond);
    const res = await e.call();
    expect(res.ok, JSON.stringify(res)).toBe(true);
    const t = withMe(e.target, w.me!) as Target;
    if ("rpc" in t) {
      expect(w.sb.rpcCalls(t.rpc)).toEqual([{ name: t.rpc, args: t.args }]);
    } else {
      const [q, ...rest] = w.sb.queries(t.table, t.action);
      expect(rest).toHaveLength(0);
      if (t.payload !== undefined) expect(q.payload).toEqual(t.payload);
      for (const f of t.filters ?? []) expect(filterValue(q, f.op, f.args[0] as string)).toEqual(f.args[1]);
    }
  });

  it("resolves to the expected data", async () => {
    const w = asPersona("alumni");
    script(w, e, e.respond);
    const res = await e.call();
    expect(res.ok).toBe(true);
    // Void actions pass through whatever the write returned (null); callers only look at `ok`.
    if (e.data === undefined) expect((res as { data?: unknown }).data ?? undefined).toBeUndefined();
    else expect(res).toEqual({ ok: true, data: e.data });
  });

  it("surfaces the database error message", async () => {
    const w = asPersona("alumni");
    script(w, e, fail("new row violates row-level security policy"));
    expect(await e.call()).toEqual({ ok: false, error: "new row violates row-level security policy" });
  });
});
