"use server";

import type { JoinGroupsResult } from "@/lib/models";
import { check, run, type Sb } from "@/lib/server/action";
import { requireHttps } from "@/lib/url";
import type { Audience, JoinPolicy } from "@/lib/vocab";

const threadOf = async (sb: Sb, groupId: string) =>
  (check(await sb.from("threads").select("id").eq("group_id", groupId).maybeSingle()) as { id: string } | null)?.id ?? null;

export type NewGroup = {
  id?: string;
  name: string;
  description?: string;
  topic?: string; // interest slug
  tags?: string[];
  city?: string | null;
  lat?: number;
  lng?: number;
  audience?: Audience;
  joinPolicy?: JoinPolicy;
  coverUrl?: string;
};

/** Creates the group with you as owner. Resolves to the group id and its chat thread id. */
export async function createGroup(g: NewGroup) {
  return run(async (sb) => {
    const id = check(
      await sb.rpc("create_group", {
        p_name: g.name, p_description: g.description ?? "", p_topic: g.topic ?? null, p_tags: g.tags ?? [], p_city: g.city ?? null,
        p_lat: g.lat ?? null, p_lng: g.lng ?? null, p_audience: g.audience ?? "all", p_join_policy: g.joinPolicy ?? "open",
        p_cover_url: requireHttps(g.coverUrl, "Cover image"), p_id: g.id ?? null,
      }),
    ) as string;
    return { id, threadId: await threadOf(sb, id) };
  });
}

/** Joins (open groups, or invite-only with a pending invite). Resolves to the group chat thread id. */
export async function joinGroup(groupId: string) {
  return run(async (sb) => {
    check(await sb.rpc("join_group", { p_group: groupId }));
    return await threadOf(sb, groupId);
  });
}

export async function joinGroups(groupIds: string[]) {
  return run(async (sb) => check(await sb.rpc("join_groups", { p_groups: groupIds })) as JoinGroupsResult);
}

export async function leaveGroup(groupId: string) {
  return run(async (sb) => check(await sb.rpc("leave_group", { p_group: groupId })));
}

export async function setMemberRole(groupId: string, profileId: string, role: "admin" | "member") {
  return run(async (sb) => check(await sb.rpc("set_member_role", { p_group: groupId, p_profile: profileId, p_role: role })));
}

export async function removeGroupMember(groupId: string, profileId: string) {
  return run(async (sb) => check(await sb.rpc("remove_group_member", { p_group: groupId, p_profile: profileId })));
}
