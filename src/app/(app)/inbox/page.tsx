import { Bell, CalendarDays, Mail, Send, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ConnectButton, InviteResponse, MarkAllRead, NotifLink } from "@/components/app/controls";
import { Avatar, Empty } from "@/components/app/kit";
import { myThreads, notifications, pendingInvites } from "@/lib/queries/inbox";
import { connectionRequests, getMe } from "@/lib/queries/people";
import { ago, notifHref, one, whenLine, type SearchParams } from "@/lib/ui";
import { InboxTabs, ThreadList } from "./parts";

export const metadata: Metadata = { title: "Inbox" };

const ICON = { mail: Mail, cal: CalendarDays, users: Users, send: Send, bell: Bell };

type Invite = Awaited<ReturnType<typeof pendingInvites>>[number] & {
  inviter: { id: string; name: string; avatar_url: string | null } | null;
  event: { id: string; title: string; starts_at: string; city: string | null } | null;
  group: { id: string; name: string; member_count: number } | null;
};
type Req = { requester: string; created_at: string; profile: { id: string; name: string; headline: string; company: string; avatar_url: string | null; kind: string } };

export default async function InboxPage({ searchParams }: { searchParams: SearchParams }) {
  const tab = one((await searchParams).tab) ?? "messages";
  const [me, threads, notifs, invites, requests] = await Promise.all([
    getMe(), myThreads(), notifications(60), pendingInvites() as Promise<Invite[]>, connectionRequests() as Promise<Req[]>,
  ]);
  const fresh = notifs.filter((n) => n.is_new).length;
  const counts = { messages: threads.filter((t) => t.unread).length, notifications: fresh, invites: invites.length, requests: requests.length };

  let body: React.ReactNode;
  if (tab === "notifications") {
    body = (
      <section className="panel" style={{ padding: 0 }}>
        <div className="row" style={{ justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
          <span className="sm muted num">{fresh ? `${fresh} new` : "All caught up"}</span>
          <MarkAllRead disabled={!fresh} />
        </div>
        {notifs.length ? notifs.map((n) => {
          const Icon = ICON[n.icon] ?? Bell;
          return (
            <NotifLink key={n.id} id={n.id} isNew={n.is_new} href={notifHref(n)} className={`notif ${n.is_new ? "new" : ""}`}>
              <span className="ic" aria-hidden><Icon size={16} /></span>
              <span style={{ minWidth: 0 }}><b>{n.title}</b>{n.body && <span className="sm muted" style={{ display: "block" }}>{n.body}</span>}</span>
              <span className="xs muted num">{ago(n.created_at)}</span>
            </NotifLink>
          );
        }) : <Empty title="No notifications">Invites, RSVPs, replies and connection requests land here.</Empty>}
      </section>
    );
  } else if (tab === "invites") {
    body = invites.length ? invites.map((i) => (
      <div key={i.id} className="person">
        <Avatar p={i.inviter ?? { name: "?" }} size={40} />
        <div className="who">
          <div className="nm">
            {i.inviter?.name ?? "Someone"} invited you to{" "}
            {i.event ? <Link className="u" href={`/events/${i.event.id}`}>{i.event.title}</Link> : i.group ? <Link className="u" href={`/groups/${i.group.id}`}>{i.group.name}</Link> : "something"}
          </div>
          <div className="sub">{i.event ? whenLine(i.event.starts_at) : i.group ? `${i.group.member_count} members` : ""}{i.message && ` · “${i.message}”`}</div>
        </div>
        <InviteResponse inviteId={i.id} />
      </div>
    )) : <Empty title="No pending invites">When someone invites you to an event or group, accept it here.</Empty>;
  } else if (tab === "requests") {
    body = requests.length ? requests.map((r) => (
      <div key={r.requester} className="person">
        <Avatar p={r.profile} size={40} />
        <div className="who">
          <div className="nm"><Link href={`/people/${r.profile.id}`}>{r.profile.name}</Link> wants to connect</div>
          <div className="sub">{[r.profile.headline, r.profile.company, ago(r.created_at)].filter(Boolean).join(" · ")}</div>
        </div>
        <ConnectButton id={r.profile.id} status="pending_in" small />
      </div>
    )) : <Empty title="No connection requests">Find people worth meeting in the <Link className="u" href="/people">directory</Link>.</Empty>;
  }

  return (
    <main className="page">
      <h1 className="h1" style={{ marginBottom: 12 }}>Inbox</h1>
      <InboxTabs tab={tab} counts={counts} />
      {tab === "messages" ? (
        <div className="inbox">
          <ThreadList threads={threads} me={me?.id ?? null} />
          <div className="convo empty-convo"><p className="muted">Pick a conversation.</p></div>
        </div>
      ) : (
        <div style={{ maxWidth: 760, marginTop: 14 }}>{body}</div>
      )}
    </main>
  );
}
