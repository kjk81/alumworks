import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getThread, myThreads } from "@/lib/queries/inbox";
import { InboxTabs, ThreadList } from "../parts";
import { Conversation } from "./conversation";

export const metadata: Metadata = { title: "Messages" };

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, threads] = await Promise.all([getThread(id), myThreads()]);
  if (!t) notFound();
  return (
    <main className="page">
      <h1 className="h1" style={{ marginBottom: 12 }}>Inbox</h1>
      <InboxTabs tab="messages" counts={{ messages: threads.filter((x) => x.unread && x.id !== id).length }} />
      <div className="inbox has-thread">
        <ThreadList threads={threads} current={id} me={t.me} />
        <Conversation key={t.id} thread={t} />
      </div>
    </main>
  );
}
