import { createBrowserClient } from "@supabase/ssr";
import { supabaseEnv } from "./env";

export function createClient() {
  const { url, key } = supabaseEnv();
  return createBrowserClient(url, key);
}

type Browser = ReturnType<typeof createClient>;
type Channel = ReturnType<Browser["channel"]>;

/**
 * Subscribe a realtime channel as the signed-in user. Channels that join before the
 * session token reaches the socket are checked against RLS as anon and never get rows.
 * Returns a cleanup function.
 */
export function subscribeAsUser(sb: Browser, build: (sb: Browser) => Channel): () => void {
  let ch: Channel | null = null;
  let gone = false;
  sb.auth.getSession().then(async ({ data }) => {
    if (gone) return;
    if (data.session) await sb.realtime.setAuth(data.session.access_token);
    if (gone) return;
    ch = build(sb).subscribe();
  });
  return () => {
    gone = true;
    if (ch) sb.removeChannel(ch);
  };
}
