import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Composer } from "@/components/app/composer";
import { InviteButton, JoinButton, LeaveButton, MemberAdmin } from "@/components/app/controls";
import { ImportButton, NewEventButton } from "@/components/app/create";
import { Avatar, Empty, EventLine, KindTag } from "@/components/app/kit";
import { PostItem } from "@/components/app/post-item";
import { vocabulary } from "@/lib/queries/discovery";
import { getGroup } from "@/lib/queries/groups";
import { getMe, peopleByIds } from "@/lib/queries/people";
import { listPosts, myReactions } from "@/lib/queries/posts";
import { AUDIENCE_LABEL, nextOfSeries } from "@/lib/ui";
import { unslug } from "@/lib/vocab";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const d = await getGroup((await params).id, 0);
  return { title: d?.group.name ?? "Group" };
}

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, me, vocab, posts] = await Promise.all([getGroup(id, 60), getMe(), vocabulary(), listPosts({ groupId: id, limit: 30 })]);
  if (!d) notFound();
  const { group: g, members, upcoming, myRole, threadId } = d;
  const [authors, reacted] = await Promise.all([peopleByIds(posts.map((p) => p.author_id)), myReactions(posts.map((p) => p.id))]);
  const city = vocab.cities.find((c) => c.code === g.city);
  const admin = myRole === "owner" || myRole === "admin";
  const member = !!myRole;

  return (
    <main className="page cols-2">
      <div>
        <div className="page-head" style={{ alignItems: "start" }}>
          <div>
            <h1 className="h1">{g.name}</h1>
            <p className="muted">
              {[g.topic && (vocab.interests.find((i) => i.slug === g.topic)?.label ?? unslug(g.topic)), city?.name, `${g.member_count} member${g.member_count === 1 ? "" : "s"}`, g.audience !== "all" && AUDIENCE_LABEL[g.audience], g.join_policy === "invite" && "Invite only"].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="row">
            {member ? (
              <>
                {threadId && <Link href={`/inbox/${threadId}`} className="btn"><MessagesSquare size={15} /> Group chat</Link>}
                <InviteButton target={{ groupId: g.id }} label="Invite people" />
              </>
            ) : me && <JoinButton groupId={g.id} policy={g.join_policy} />}
          </div>
        </div>
        {g.description && <p className="prose" style={{ fontSize: 15.5, marginBottom: 18 }}>{g.description}</p>}

        <div className="side-h" style={{ marginTop: 6 }}>
          <span className="label">Coming up</span>
          {member && me && (
            <span className="row" style={{ gap: 6 }}>
              <NewEventButton cities={vocab.cities} myCity={g.city ?? me.city} myKind={me.kind} groupId={g.id} label="Plan something" />
              {admin && <ImportButton cities={vocab.cities} myCity={g.city ?? me.city} groupId={g.id} />}
            </span>
          )}
        </div>
        {upcoming.length ? nextOfSeries(upcoming).map((e) => <EventLine key={e.id} e={e} tz={city?.tz} />) : <p className="sm muted">Nothing scheduled. {member ? "Plan the first one." : "Join to plan something."}</p>}

        <div className="pin" style={{ marginTop: 24 }} />
        <h2 className="h2" style={{ margin: "18px 0 12px" }}>Board</h2>
        {member && me && <Composer myKind={me.kind} myCity={me.city} cities={vocab.cities} interests={vocab.interests} groupId={g.id} prompt={`Post to ${g.name}`} />}
        {posts.length ? posts.map((p) => (
          <PostItem key={p.id} post={p} author={authors[p.author_id]} mine={reacted.filter((r) => r.post_id === p.id).map((r) => r.kind)} meId={me?.id ?? null} />
        )) : <Empty title={member ? "The board is quiet" : "Members-only board"}>{member ? "Kick it off: ask who’s around this weekend." : "Join to see and post on the board."}</Empty>}
      </div>

      <aside className="sticky">
        <div className="side-h"><span className="label">Members</span><span className="xs muted num">{g.member_count}</span></div>
        {members.map((m) => (
          <div key={m.id} className="person">
            <Avatar p={m} size={32} />
            <div className="who">
              <div className="nm"><Link href={`/people/${m.id}`}>{m.name}</Link> {m.kind !== "alumni" && <KindTag kind={m.kind} />}</div>
              {m.headline && <div className="sub">{m.headline}</div>}
            </div>
            <MemberAdmin groupId={g.id} profileId={m.id} role={m.role} canEdit={myRole === "owner" || (admin && m.role === "member" && m.id !== me?.id)} />
          </div>
        ))}
        {member && myRole !== "owner" && <div className="danger-zone"><LeaveButton groupId={g.id} /></div>}
      </aside>
    </main>
  );
}
