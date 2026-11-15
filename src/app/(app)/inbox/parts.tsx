import { Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/app/kit";
import type { ThreadSummary } from "@/lib/queries/inbox";
import { ago } from "@/lib/ui";

export const INBOX_TABS = [
  ["messages", "Messages"],
  ["notifications", "Notifications"],
  ["invites", "Invites"],
  ["requests", "Requests"],
] as const;

export function InboxTabs({ tab, counts }: { tab: string; counts: Partial<Record<string, number>> }) {
  return (
    <nav className="tabs" aria-label="Inbox">
      {INBOX_TABS.map(([t, l]) => (
        <Link key={t} href={t === "messages" ? "/inbox" : `/inbox?tab=${t}`} aria-current={tab === t ? "page" : undefined}>
          {l}{counts[t] ? <span className="num"> · {counts[t]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function ThreadList({ threads, current, me }: { threads: ThreadSummary[]; current?: string; me: string | null }) {
  if (!threads.length) return <div className="threads"><p className="sm muted" style={{ padding: 16 }}>No conversations yet. Message someone from their profile or a post.</p></div>;
  return (
    <nav className="threads" aria-label="Conversations">
      {threads.map((t) => (
        <Link key={t.id} href={`/inbox/${t.id}`} className={`thread-link ${t.unread ? "unread" : ""}`} aria-current={current === t.id ? "page" : undefined}>
          {t.other ? <Avatar p={t.other} size={38} /> : <span className="av" style={{ width: 38, height: 38 }} aria-hidden><Users size={17} /></span>}
          <span style={{ minWidth: 0 }}>
            <span className="nm">
              <span className="ell">{t.title}</span>
              <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>{t.last && <span className="xs muted num" style={{ fontWeight: 400 }}>{ago(t.last.created_at)}</span>}</span>
            </span>
            <span className="last" style={{ display: "block" }}>
              {t.last ? `${t.last.sender_id === me ? "You: " : ""}${t.last.body}` : t.kind === "direct" ? "Say hi" : "No messages yet"}
            </span>
          </span>
        </Link>
      ))}
    </nav>
  );
}
