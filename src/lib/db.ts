import "server-only";
import { redirect } from "next/navigation";
import { demoSnapshot } from "./seed";
import { createClient } from "./supabase/server";
import { isLive } from "./supabase/env";
import type { Box, City, Item, Notif, Person, Post, Role, Snapshot, Thread } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
const person = (r: any): Person => ({
  id: r.id,
  name: r.name,
  role: r.headline || (r.kind === "student" ? "Student" : ""),
  co: r.company ?? "",
  city: r.city ?? "",
  yr: r.grad_year,
  maj: r.major ?? "",
  int: r.interests ?? [],
  open: r.open_to ?? [],
  q: r.prompt_q ?? "",
  a: r.prompt_a ?? "",
  stu: r.kind === "student",
  official: r.kind === "official",
  avail: r.availability ?? [],
});

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export async function getSnapshot(): Promise<Snapshot> {
  if (!isLive()) return demoSnapshot();

  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect("/login");

  const { data: meRow } = await sb.from("profiles").select("*").eq("user_id", auth.user.id).maybeSingle();
  if (!meRow) redirect("/onboarding");
  const me = meRow.id as string;

  const [cities, items, people, posts, resp, conns, tm, notifs] = await Promise.all([
    sb.from("cities").select("*"),
    sb.from("items").select("*"),
    sb.from("profiles").select("*"),
    sb.from("posts").select("*").order("created_at", { ascending: false }).limit(60),
    sb.from("item_responses").select("item_id,status").eq("profile_id", me),
    sb.from("connections").select("b").eq("a", me),
    sb.from("thread_members").select("thread_id,last_read_at").eq("profile_id", me),
    sb.from("notifications").select("*").eq("profile_id", me).order("created_at", { ascending: false }).limit(30),
  ]);

  const peopleList: Person[] = (people.data ?? []).map(person);
  const byId = new Map(peopleList.map((p) => [p.id, p]));
  const itemList: Item[] = (items.data ?? []).map((i: any) => ({
    id: i.id, city: i.city, kind: i.kind, title: i.title, when: i.when_text, n: i.n, tag: i.tag, by: i.by_profile ?? undefined, lat: i.lat, lng: i.lng,
  }));
  const itemById = new Map(itemList.map((i) => [i.id, i]));

  // Threads: membership -> thread rows, other members, messages.
  const tids = (tm.data ?? []).map((r: any) => r.thread_id);
  const lastRead = new Map((tm.data ?? []).map((r: any) => [r.thread_id, r.last_read_at as string]));
  let threads: Thread[] = [];
  if (tids.length) {
    const [trows, members, msgs] = await Promise.all([
      sb.from("threads").select("*").in("id", tids),
      sb.from("thread_members").select("thread_id,profile_id").in("thread_id", tids),
      sb.from("messages").select("*").in("thread_id", tids).order("created_at", { ascending: true }).limit(500),
    ]);
    threads = (trows.data ?? []).map((t: any): Thread => {
      const tmsgs = (msgs.data ?? []).filter((m: any) => m.thread_id === t.id);
      const lr = lastRead.get(t.id) ?? "1970-01-01";
      const unread = tmsgs.filter((m: any) => m.sender_id !== me && m.created_at > lr).length;
      const base = { id: t.id as string, box: t.box as Box, unread };
      const mapped = tmsgs.map((m: any) => ({
        f: m.sender_id === me ? ("me" as const) : ("them" as const),
        who: t.box === "groups" ? byId.get(m.sender_id)?.name.split(" ")[0] : undefined,
        t: m.body as string,
      }));
      if (t.box === "groups") {
        const it = itemById.get(t.item_id);
        return { ...base, item: t.item_id, name: it?.title ?? "Group", sub: `${it?.n ?? 0} members`, msgs: mapped };
      }
      const other = (members.data ?? []).find((m: any) => m.thread_id === t.id && m.profile_id !== me);
      const p = other ? byId.get(other.profile_id) : undefined;
      return { ...base, pid: p?.id, name: p?.name ?? "Unknown", sub: p ? `${p.yr ? `’${String(p.yr).slice(2)} · ` : ""}${p.co}` : "", msgs: mapped };
    });
    threads.sort((a, b) => 0 * a.unread - b.unread);
  }

  const status = (s: string) => (resp.data ?? []).filter((r: any) => r.status === s).map((r: any) => r.item_id as string);
  const kind = meRow.kind as Role;

  return {
    mode: "live",
    me: { ...person(meRow), role_kind: kind },
    cities: (cities.data ?? []).map((c: any): City => ({ code: c.code, name: c.name, lon: c.lon, lat: c.lat, alumni: c.alumni })),
    items: itemList,
    people: peopleList,
    posts: (posts.data ?? []).map((p: any): Post => ({
      id: p.id, by: p.by_profile, kind: p.kind, title: p.title, body: p.body, aud: p.aud_label, time: ago(p.created_at), likes: p.likes, replies: p.replies || undefined,
      biz: p.biz, loc: p.loc ?? undefined, co: p.company ?? undefined, jt: p.job_type ?? undefined, item: p.item_id ?? undefined,
    })),
    threads,
    notifs: (notifs.data ?? []).map((n: any): Notif => ({
      id: String(n.id), t: n.title, s: n.body, new: n.is_new, ic: n.icon, th: n.thread_id ?? undefined, ref: n.item_id ?? undefined, go: n.go ?? undefined,
    })),
    joined: status("member"),
    going: status("going"),
    maybe: status("maybe"),
    conn: (conns.data ?? []).map((r: any) => r.b as string),
  };
}
