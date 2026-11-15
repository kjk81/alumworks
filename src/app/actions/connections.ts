"use server";

import { check, run } from "@/lib/server/action";

/** Sends a request, or accepts theirs if they already asked. Resolves to "pending" or "accepted". */
export async function connect(otherId: string) {
  return run(async (sb) => check(await sb.rpc("connect", { p_other: otherId })) as "pending" | "accepted");
}

export async function respondConnection(otherId: string, accept: boolean) {
  return run(async (sb) => check(await sb.rpc("respond_connection", { p_other: otherId, p_accept: accept })));
}

export async function removeConnection(otherId: string) {
  return run(async (sb) => check(await sb.rpc("remove_connection", { p_other: otherId })));
}
