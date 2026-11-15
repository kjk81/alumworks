const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Live mode = Supabase env vars present. Otherwise the app runs on the in-repo seed data (demo mode). */
export const isLive = () => Boolean(url && key);

export function supabaseEnv() {
  if (!url || !key) throw new Error("Supabase env vars are not set");
  return { url, key };
}
