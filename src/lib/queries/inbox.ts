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

/** What a share link points at (works before accepting, even for private events). */
export function invitePreview(token: string) {
  return read(async (sb) => {
    const rows = check(await sb.rpc("invite_preview", { p_token: token })) as InvitePreview[];
    return rows[0] ?? null;
  }, null as InvitePreview | null);
}
