"use server";

import { check, run } from "@/lib/server/action";

type Target = { eventId: string; groupId?: never } | { groupId: string; eventId?: never };
type Accepted = { event_id: string | null; group_id: string | null };

/** Invites people to an event or group. Skips people already in. Resolves to how many invites went out. */
export async function sendInvites(target: Target, inviteeIds: string[], message = "") {
  return run(async (sb) =>
    check(
      await sb.rpc("send_invites", { p_invitees: inviteeIds, p_event: target.eventId ?? null, p_group: target.groupId ?? null, p_message: message }),
    ) as number,
  );
}

/** Shareable invite link token (valid 14 days by default). */
export async function createInviteLink(target: Target, expiresInDays = 14) {
  return run(async (sb) =>
    check(
      await sb.rpc("create_invite_link", { p_event: target.eventId ?? null, p_group: target.groupId ?? null, p_expires_in: `${expiresInDays} days` }),
    ) as string,
  );
}

export async function respondInvite(inviteId: string, accept: boolean) {
  return run(async (sb) => check(await sb.rpc("respond_invite", { p_invite: inviteId, p_accept: accept })) as Accepted);
}

export async function acceptInviteLink(token: string) {
  return run(async (sb) => check(await sb.rpc("accept_invite_link", { p_token: token })) as Accepted);
}
