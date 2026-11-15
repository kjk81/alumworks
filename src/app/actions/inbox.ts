"use server";

import { check, run } from "@/lib/server/action";

/** Find or create the 1:1 thread with someone. Resolves to the thread id. */
export async function startThread(otherId: string, postId?: string) {
  return run(async (sb) => check(await sb.rpc("start_thread", { p_other: otherId, p_post: postId ?? null })) as string);
}

/** Resolves to the stored message. */
export async function sendMessage(threadId: string, body: string) {
  return run(async (sb, me) =>
    check(await sb.from("messages").insert({ thread_id: threadId, sender_id: me, body }).select("id, sender_id, body, created_at").single()),
  );
}

export async function markThreadRead(threadId: string) {
  return run(async (sb) => check(await sb.rpc("mark_thread_read", { p_thread: threadId })));
}

/** Marks the given notifications read, or all of them. */
export async function markNotificationsRead(ids?: number[]) {
  return run(async (sb) => check(await sb.rpc("mark_notifications_read", { p_ids: ids ?? null })));
}
