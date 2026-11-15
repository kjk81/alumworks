"use server";

import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";

type Result<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

// Every action is a no-op in demo mode, so the UI can call them unconditionally.
async function run<T>(fn: (sb: Awaited<ReturnType<typeof createClient>>, me: string) => Promise<T>): Promise<Result<T>> {
  if (!isLive()) return { ok: true };
  try {
    const sb = await createClient();
    const { data: me, error } = await sb.rpc("my_profile_id");
    if (error || !me) return { ok: false, error: "No profile" };
    return { ok: true, data: await fn(sb, me as string) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

const check = (r: { error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message);
};

export async function respond(itemId: string, status: "going" | "maybe" | "applied" | "none") {
  return run(async (sb, me) => {
    if (status === "none") check(await sb.from("item_responses").delete().eq("profile_id", me).eq("item_id", itemId));
    else check(await sb.from("item_responses").upsert({ profile_id: me, item_id: itemId, status }));
  });
}

export async function joinGroup(itemId: string) {
  return run(async (sb) => {
    const r = await sb.rpc("join_group", { gid: itemId });
    check(r);
    return r.data as string;
  });
}

export async function startThread(otherId: string, box: "primary" | "business") {
  return run(async (sb) => {
    const r = await sb.rpc("start_thread", { other: otherId, in_box: box });
    check(r);
    return r.data as string;
  });
}

export async function sendMessage(threadId: string, body: string) {
  return run(async (sb, me) => {
    check(await sb.from("messages").insert({ thread_id: threadId, sender_id: me, body }));
  });
}

export async function markThreadRead(threadId: string) {
  return run(async (sb) => check(await sb.rpc("mark_thread_read", { tid: threadId })));
}

export async function markNotifsRead() {
  return run(async (sb, me) => check(await sb.from("notifications").update({ is_new: false }).eq("profile_id", me).eq("is_new", true)));
}

export async function connect(otherId: string) {
  return run(async (sb, me) => check(await sb.from("connections").upsert({ a: me, b: otherId })));
}

export async function createPost(p: {
  kind: "announce" | "job" | "group" | "talk";
  title: string;
  body: string;
  audLabel: string;
  audKind: "all" | "alumni" | "students";
  audCity: string | null;
  biz: boolean;
  jobType?: string;
  loc?: string;
  company?: string;
  itemId?: string;
}) {
  return run(async (sb, me) => {
    check(
      await sb.from("posts").insert({
        by_profile: me, kind: p.kind, title: p.title, body: p.body, aud_label: p.audLabel, aud_kind: p.audKind, aud_city: p.audCity,
        biz: p.biz, job_type: p.jobType ?? null, loc: p.loc ?? null, company: p.company ?? null, item_id: p.itemId ?? null,
      }),
    );
  });
}

export async function setThreadBox(threadId: string, box: "primary" | "business") {
  return run(async (sb) => check(await sb.rpc("set_thread_box", { tid: threadId, b: box })));
}

export async function createGroup(g: { id: string; city: string; title: string; tag: string; lat: number; lng: number }) {
  return run(async (sb, me) => {
    check(
      await sb.from("items").insert({ id: g.id, kind: "group", city: g.city, title: g.title, when_text: "New group · just started", n: 0, tag: g.tag, by_profile: me, lat: g.lat, lng: g.lng }),
    );
    const r = await sb.rpc("join_group", { gid: g.id });
    check(r);
    return r.data as string;
  });
}

export async function saveProfile(p: { interests?: string[]; openTo?: string[]; availability?: string[] }) {
  return run(async (sb, me) => {
    const patch: Record<string, unknown> = {};
    if (p.interests) patch.interests = p.interests;
    if (p.openTo) patch.open_to = p.openTo;
    if (p.availability) patch.availability = p.availability;
    check(await sb.from("profiles").update(patch).eq("id", me));
  });
}
