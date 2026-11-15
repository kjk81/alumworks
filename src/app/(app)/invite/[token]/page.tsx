import type { Metadata } from "next";
import Link from "next/link";
import { AcceptLink } from "@/components/app/controls";
import { Empty } from "@/components/app/kit";
import { invitePreview } from "@/lib/queries/inbox";
import { whenLine } from "@/lib/ui";

export const metadata: Metadata = { title: "You’re invited" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await invitePreview(token);
  return (
    <main className="page" style={{ maxWidth: 560 }}>
      {!inv ? (
        <Empty title="This invite link doesn’t work">It may have been mistyped or revoked. Ask whoever sent it for a new one.</Empty>
      ) : (
        <div className="panel" style={{ padding: 28 }}>
          <p className="sm muted">{inv.inviter_name} invited you to {inv.event_id ? "an event" : "a group"}</p>
          <h1 className="h1" style={{ margin: "6px 0" }}>{inv.title}</h1>
          {inv.starts_at && <p>{whenLine(inv.starts_at)}</p>}
          <div className="pin" style={{ margin: "18px 0" }} />
          {inv.expired ? (
            <p className="alert">This invite has expired.</p>
          ) : (
            <div className="row">
              <AcceptLink token={token} />
              <Link href={inv.event_id ? `/events/${inv.event_id}` : `/groups/${inv.group_id}`} className="btn quiet">Take a look first</Link>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
