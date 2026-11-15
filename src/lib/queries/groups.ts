import "server-only";
import { check, read } from "@/lib/server/action";
import type { EventRow, GroupRec, GroupRow, ProfileRow } from "@/lib/models";

/** Groups to join (onboarding picks): interest match, nearby, connections inside, invites. */
export function recommendGroups(limit = 8) {
  return read(async (sb) => check(await sb.rpc("recommend_groups", { p_lim: limit })) as GroupRec[], [] as GroupRec[]);
}

export type GroupDetail = {
  group: GroupRow;
  members: (Pick<ProfileRow, "id" | "name" | "avatar_url" | "kind" | "headline"> & { role: string })[];
  upcoming: Pick<EventRow, "id" | "title" | "starts_at" | "venue_name" | "going_count" | "series_id">[];
  myRole: string | null;
  threadId: string | null;
};

export function getGroup(id: string, memberPreview = 24) {
  return read(async (sb) => {
    const [g, members, upcoming, role, thread] = await Promise.all([
      sb.from("groups").select("*").eq("id", id).maybeSingle(),
      sb.from("group_members").select("role, profile:profiles(id,name,avatar_url,kind,headline)").eq("group_id", id)
        .order("joined_at").limit(memberPreview),
      sb.from("events").select("id,title,starts_at,venue_name,going_count,series_id").eq("group_id", id).is("cancelled_at", null)
        .gte("starts_at", new Date().toISOString()).order("starts_at").limit(10),
      sb.rpc("my_group_role", { p_group: id }),
      sb.from("threads").select("id").eq("group_id", id).maybeSingle(),
    ]);
    const group = check(g) as GroupRow | null;
    if (!group) return null;
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    const ms = (check(members) as any[]).map((m) => ({ ...m.profile, role: m.role }));
    return {
      group,
      members: ms,
      upcoming: check(upcoming) as GroupDetail["upcoming"],
      myRole: (role.data as string | null) ?? null,
      threadId: (thread.data as { id: string } | null)?.id ?? null,
    } satisfies GroupDetail;
  }, null as GroupDetail | null);
}

export function myGroups() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return [];
    const rows = check(await sb.from("group_members").select("role, group:groups(*)").eq("profile_id", me)) as unknown as {
      role: string;
      group: GroupRow;
    }[];
    return rows;
  }, [] as { role: string; group: GroupRow }[]);
}
