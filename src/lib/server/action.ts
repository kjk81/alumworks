import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isLive } from "@/lib/supabase/env";

export type Sb = Awaited<ReturnType<typeof createClient>>;
export type Result<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

type Res<T> = { data: T; error: { message: string } | null };

/** Unwraps a Supabase response, throwing its error so `run` can turn it into a Result. */
export function check<T>(r: Res<T>): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/** Mutations: signed-in caller with a profile. Every action is a no-op in demo mode, so the UI can call them unconditionally. */
export async function run<T>(fn: (sb: Sb, me: string) => Promise<T>): Promise<Result<T>> {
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

/** Reads for server components: returns `fallback` in demo mode. Errors throw (let the error boundary show them). */
export async function read<T>(fn: (sb: Sb) => Promise<T>, fallback: T): Promise<T> {
  if (!isLive()) return fallback;
  return fn(await createClient());
}
