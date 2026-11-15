import "server-only";
import { check, read } from "@/lib/server/action";
import type { InvitePreview, InviteRow, NotificationRow } from "@/lib/models";

export function notifications(limit = 30) {
  return read(
    async (sb) => check(await sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(limit)) as NotificationRow[],
    [] as NotificationRow[],
  );
}

/** Pending invites to you, newest first, with the event/group and inviter attached. */
export function pendingInvites() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return [];
    return check(
      await sb.from("invites")
        .select("*, inviter:profiles!invites_inviter_id_fkey(id,name,avatar_url), event:events(id,title,starts_at,city), group:groups(id,name,member_count)")
        .eq("invitee_id", me).eq("status", "pending").order("created_at", { ascending: false }),
    ) as (InviteRow & Record<"inviter" | "event" | "group", unknown>)[];
  }, [] as (InviteRow & Record<"inviter" | "event" | "group", unknown>)[]);
}

type Member = { id: string; name: string; avatar_url: string | null; kind: string; grad_year: number | null };
export type ThreadSummary = {
  id: string;
  kind: "direct" | "group" | "event";
  title: string;
  other: Member | null;
  last: { body: string; created_at: string; sender_id: string } | null;
  unread: boolean;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const titleOf = (t: any, me: string) => {
  const other = (t.members as any[]).map((m) => m.profile).find((p) => p && p.id !== me) ?? null;
  const title = t.kind === "group" ? (t.group?.name ?? "Group chat") : t.kind === "event" ? (t.event?.title ?? "Event chat") : (other?.name ?? "Chat");
  return { title, other: t.kind === "direct" ? other : null };
};

/** Your threads, most recent message first. */
export function myThreads() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return [];
    const rows = check(
      await sb.from("thread_members")
        .select("last_read_at, thread:threads(id,kind,created_at,group:groups(name),event:events(title),members:thread_members(profile:profiles(id,name,avatar_url,kind,grad_year)))")
        .eq("profile_id", me),
    ) as any[];
    const ids = rows.map((r) => r.thread.id);
    const msgs = ids.length
      ? (check(await sb.from("messages").select("thread_id,body,created_at,sender_id").in("thread_id", ids).order("created_at", { ascending: false }).limit(500)) as any[])
      : [];
    const lastBy = new Map<string, any>();
    for (const m of msgs) if (!lastBy.has(m.thread_id)) lastBy.set(m.thread_id, m);
    return rows
      .map((r): ThreadSummary => {
        const last = lastBy.get(r.thread.id) ?? null;
        return {
          id: r.thread.id, kind: r.thread.kind, ...titleOf(r.thread, me), last,
          unread: !!last && last.sender_id !== me && last.created_at > r.last_read_at,
        };
      })
      .sort((a, b) => (b.last?.created_at ?? "").localeCompare(a.last?.created_at ?? ""));
  }, [] as ThreadSummary[]);
}

export type ThreadDetail = {
  id: string;
  kind: ThreadSummary["kind"];
  title: string;
  link: string | null;
  members: Member[];
  messages: { id: number; sender_id: string; body: string; created_at: string }[];
  me: string;
};

export function getThread(id: string) {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return null;
    const [t, msgs] = await Promise.all([
      sb.from("threads").select("id,kind,group_id,event_id,group:groups(name),event:events(title),members:thread_members(profile:profiles(id,name,avatar_url,kind,grad_year))").eq("id", id).maybeSingle(),
      sb.from("messages").select("id,sender_id,body,created_at").eq("thread_id", id).order("created_at", { ascending: false }).limit(200),
    ]);
    const row = check(t) as any;
    if (!row) return null;
    const { title, other } = titleOf(row, me);
    const link = row.group_id ? `/groups/${row.group_id}` : row.event_id ? `/events/${row.event_id}` : other ? `/people/${other.id}` : null;
    return {
      id: row.id, kind: row.kind, title, link, me,
      members: (row.members as any[]).map((m) => m.profile).filter(Boolean),
      messages: (check(msgs) as ThreadDetail["messages"]).reverse(),
    } satisfies ThreadDetail;
  }, null as ThreadDetail | null);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** What a share link points at (works before accepting, even for private events). */
export function invitePreview(token: string) {
  return read(async (sb) => {
    const rows = check(await sb.rpc("invite_preview", { p_token: token })) as InvitePreview[];
    return rows[0] ?? null;
  }, null as InvitePreview | null);
}
