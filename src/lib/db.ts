import "server-only";
import { redirect } from "next/navigation";
import { toEventItem, toGroupItem, toJobItem, toNotif, toPerson, toPost, type Cadence, type Cities } from "./compat";
import type { CityStats, EventRow, GroupRow, NotificationRow, PostRow, ProfileRow } from "./models";
import { demoSnapshot } from "./seed";
import { createClient } from "./supabase/server";
import { isLive } from "./supabase/env";
import type { Item, Person, Snapshot, Thread } from "./types";

// Builds the current UI's Snapshot from the database. New UI should use src/lib/queries/* instead.
export async function getSnapshot(): Promise<Snapshot> {
  if (!isLive()) return demoSnapshot();

  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login");

  const { data: meRow } = await sb.from("profiles").select("*").eq("user_id", auth.user.id).maybeSingle<ProfileRow>();
  if (!meRow) redirect("/onboarding");
  const me = meRow.id;
  const since = new Date(Date.now() - 3 * 3600_000).toISOString();

  const [cities, interests, people, groups, series, events, posts, memberships, rsvps, conns, tm, notifs] = await Promise.all([
    sb.from("city_stats").select("code,name,lon,lat,tz,alumni").returns<CityStats[]>(),
    sb.from("interests").select("slug,label").returns<{ slug: string; label: string }[]>(),
    sb.from("profiles").select("*").limit(500).returns<ProfileRow[]>(),
    sb.from("groups").select("*").returns<GroupRow[]>(),
    sb.from("event_series").select("group_id,weekday,start_time").not("group_id", "is", null).returns<(Cadence & { group_id: string })[]>(),
    sb.from("events").select("*").is("cancelled_at", null).gte("starts_at", since).order("starts_at").limit(300).returns<EventRow[]>(),
    sb.from("posts").select("*").order("created_at", { ascending: false }).limit(100).returns<PostRow[]>(),
    sb.from("group_members").select("group_id").eq("profile_id", me).returns<{ group_id: string }[]>(),
    sb.from("event_attendees").select("event_id,status").eq("profile_id", me).returns<{ event_id: string; status: string }[]>(),
    sb.from("connections").select("requester,addressee").eq("status", "accepted").or(`requester.eq.${me},addressee.eq.${me}`).returns<{ requester: string; addressee: string }[]>(),
    sb.from("thread_members").select("thread_id,last_read_at").eq("profile_id", me).returns<{ thread_id: string; last_read_at: string }[]>(),
    sb.from("notifications").select("*").eq("profile_id", me).order("created_at", { ascending: false }).limit(30).returns<NotificationRow[]>(),
  ]);

  const cityMap: Cities = new Map((cities.data ?? []).map((c) => [c.code, c]));
  const labels = new Map((interests.data ?? []).map((i) => [i.slug, i.label]));
  const peopleList: Person[] = (people.data ?? []).map((p) => toPerson(p, labels));
  const byId = new Map(peopleList.map((p) => [p.id, p]));
  const cadence = new Map<string, Cadence>();
  for (const s of series.data ?? []) if (!cadence.has(s.group_id)) cadence.set(s.group_id, s);
  const groupById = new Map((groups.data ?? []).map((g) => [g.id, g]));
  const eventById = new Map((events.data ?? []).map((e) => [e.id, e]));

  const items = [
    ...(events.data ?? []).map((e) => toEventItem(e, cityMap, labels)),
    ...(groups.data ?? []).map((g) => toGroupItem(g, cityMap, labels, cadence.get(g.id))),
    ...(posts.data ?? []).map((p) => toJobItem(p, cityMap)),
  ].filter((x): x is Item => x !== null);

  // Threads: membership -> thread rows, other members, messages.
  const tids = (tm.data ?? []).map((r) => r.thread_id);
  const lastRead = new Map((tm.data ?? []).map((r) => [r.thread_id, r.last_read_at]));
  let threads: Thread[] = [];
  if (tids.length) {
    type ThreadRow = { id: string; kind: "direct" | "group" | "event"; group_id: string | null; event_id: string | null };
    type MsgRow = { thread_id: string; sender_id: string; body: string; created_at: string };
    const [trows, members, msgs] = await Promise.all([
      sb.from("threads").select("id,kind,group_id,event_id").in("id", tids).returns<ThreadRow[]>(),
      sb.from("thread_members").select("thread_id,profile_id").in("thread_id", tids).neq("profile_id", me).returns<{ thread_id: string; profile_id: string }[]>(),
      sb.from("messages").select("thread_id,sender_id,body,created_at").in("thread_id", tids).order("created_at").limit(500).returns<MsgRow[]>(),
    ]);
    threads = (trows.data ?? []).map((t): Thread => {
      const tmsgs = (msgs.data ?? []).filter((m) => m.thread_id === t.id);
      const lr = lastRead.get(t.id) ?? "1970-01-01";
      const unread = tmsgs.filter((m) => m.sender_id !== me && m.created_at > lr).length;
      const shared = t.kind !== "direct";
      const mapped = tmsgs.map((m) => ({
        f: m.sender_id === me ? ("me" as const) : ("them" as const),
        who: shared ? byId.get(m.sender_id)?.name.split(" ")[0] : undefined,
        t: m.body,
      }));
      if (t.kind === "group") {
        const g = t.group_id ? groupById.get(t.group_id) : undefined;
        return { id: t.id, box: "groups", unread, item: t.group_id ?? undefined, name: g?.name ?? "Group", sub: `${g?.member_count ?? 0} members`, msgs: mapped };
      }
      if (t.kind === "event") {
        const e = t.event_id ? eventById.get(t.event_id) : undefined;
        return { id: t.id, box: "groups", unread, item: t.event_id ?? undefined, name: e?.title ?? "Event chat", sub: `${e?.going_count ?? 0} going`, msgs: mapped };
      }
      const other = (members.data ?? []).find((m) => m.thread_id === t.id);
      const p = other ? byId.get(other.profile_id) : undefined;
      return {
        id: t.id, box: "primary", unread, pid: p?.id, name: p?.name ?? "Unknown",
        sub: p ? `${p.yr ? `’${String(p.yr).slice(2)} · ` : ""}${p.co}` : "", msgs: mapped,
      };
    });
    threads.sort((a, b) => b.unread - a.unread);
  }

  const status = (s: string) => (rsvps.data ?? []).filter((r) => r.status === s).map((r) => r.event_id);

  return {
    mode: "live",
    me: { ...toPerson(meRow, labels), role_kind: meRow.kind },
    cities: (cities.data ?? []).map(({ code, name, lon, lat, alumni }) => ({ code, name, lon, lat, alumni })),
    items,
    people: peopleList,
    posts: (posts.data ?? []).map((p) => toPost(p, cityMap)),
    threads,
    notifs: (notifs.data ?? []).map(toNotif),
    joined: (memberships.data ?? []).map((m) => m.group_id),
    going: status("going"),
    maybe: status("maybe"),
    conn: (conns.data ?? []).map((c) => (c.requester === me ? c.addressee : c.requester)),
  };
}
