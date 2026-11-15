import { redirect } from "next/navigation";
import { Toaster } from "@/components/app/act";
import { Shell } from "@/components/app/shell";
import { myThreads, notifications } from "@/lib/queries/inbox";
import { getMe } from "@/lib/queries/people";
import { isLive } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (isLive()) {
    if (!me) redirect("/onboarding");
    if (!me.onboarded_at) redirect("/onboarding/groups");
  }
  const [notifs, threads] = await Promise.all([notifications(50), myThreads()]);
  return (
    <Toaster>
      <Shell
        me={me && { id: me.id, name: me.name, avatar_url: me.avatar_url, kind: me.kind }}
        unreadThreads={threads.filter((t) => t.unread).length}
        newNotifs={notifs.filter((n) => n.is_new).length}
      >
        {children}
      </Shell>
    </Toaster>
  );
}
