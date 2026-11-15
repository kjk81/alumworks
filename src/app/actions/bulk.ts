"use server";

import { peopleFilters, searchPeopleWith, type Params } from "@/lib/queries/people";
import { check, run, type Sb } from "@/lib/server/action";

export type BulkTarget = { eventId: string } | { groupId: string } | { message: true };
export type BulkPreview = {
  matched: number;
  more: boolean; // more people match than we counted
  eligible: number;
  no_access: number;
  already: number;
  cap: number;
  sends_left: number;
  people_left: number;
};
export type BulkResult = { sent: number; no_access: number; already: number };

// Enough to tell "over the cap" apart from "at the cap" and show a real count; send_bulk enforces the cap itself.
const LOOKUP = 200;

/** Recipients come from the sender's Directory filters, re-run here so the client never supplies the list. */
async function recipients(sb: Sb, params: Params) {
  const hits = await searchPeopleWith(sb, { ...peopleFilters(params), sort: "name", limit: LOOKUP + 1 });
  return { ids: hits.slice(0, LOOKUP).map((h) => h.id), more: hits.length > LOOKUP };
}

const rpcTarget = (t: BulkTarget) => ({
  p_event: "eventId" in t ? t.eventId : null,
  p_group: "groupId" in t ? t.groupId : null,
});

/** Who would get it, who's skipped and why, and what's left of today's limits. Sends nothing. */
export async function previewBulk(params: Params, target: BulkTarget) {
  return run(async (sb) => {
    const { ids, more } = await recipients(sb, params);
    if (!ids.length) return { matched: 0, more: false, eligible: 0, no_access: 0, already: 0, cap: 0, sends_left: 0, people_left: 0 } satisfies BulkPreview;
    const r = check(await sb.rpc("send_bulk", { p_to: ids, ...rpcTarget(target), p_dry_run: true })) as Omit<BulkPreview, "more">;
    return { ...r, more } satisfies BulkPreview;
  });
}

/** Invites everyone matching the filters to the event or group, or messages each of them. */
export async function sendBulk(params: Params, target: BulkTarget, message = "") {
  return run(async (sb) => {
    const { ids, more } = await recipients(sb, params);
    if (more) throw new Error(`More than ${LOOKUP} people match. Narrow the filters first.`);
    return check(await sb.rpc("send_bulk", { p_to: ids, ...rpcTarget(target), p_message: message, p_dry_run: false })) as BulkResult;
  });
}
