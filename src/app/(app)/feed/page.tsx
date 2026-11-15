import type { Metadata } from "next";
import Link from "next/link";
import { Composer } from "@/components/app/composer";
import { ConnectButton } from "@/components/app/controls";
import { Avatar, Empty, Name, roleLine } from "@/components/app/kit";
import { PostItem } from "@/components/app/post-item";
import { vocabulary } from "@/lib/queries/discovery";
import { myEvents, upcomingEvents } from "@/lib/queries/events";
import { myGroups } from "@/lib/queries/groups";
import { getMe, peopleByIds, suggestPeople } from "@/lib/queries/people";
import { listPosts, myReactions } from "@/lib/queries/posts";
import { OPEN_TO, POST_KINDS, type PostKind } from "@/lib/vocab";
import { classYear, daysFromNow, one, POST_KIND_LABEL, whenParts, type SearchParams } from "@/lib/ui";

export const metadata: Metadata = { title: "Feed" };

export default async function FeedPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const kind = one(sp.kind) as PostKind | undefined;
  const [me, posts, people, going, groups, vocab, upcoming] = await Promise.all([
    getMe(),
    listPosts({ kinds: kind && POST_KINDS.includes(kind) ? [kind] : undefined, limit: 40 }),
    suggestPeople(undefined, 5),
    myEvents(),
    myGroups(),
    vocabulary(),
    upcomingEvents({ limit: 6, to: daysFromNow(7) }),
  ]);
  const [authors, reacted] = await Promise.all([peopleByIds(posts.map((p) => p.author_id)), myReactions(posts.map((p) => p.id))]);
  const goingIds = new Set(going.map((g) => g.event.id));
  const tz = (city: string | null) => vocab.cities.find((c) => c.code === city)?.tz;
  const week = [...going.map((g) => ({ ...g.event, mine: true })), ...upcoming.filter((u) => !goingIds.has(u.id)).map((u) => ({ ...u, mine: false, cancelled_at: null as string | null }))]
    .filter((e) => e.starts_at < daysFromNow(7))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 6);

  return (
    <main className="page cols">
      <aside className="left sticky">
        {me && (
          <>
            <Link href={`/people/${me.id}`} className="row" style={{ gap: 12, flexWrap: "nowrap" }}>
              <Avatar p={me} size={48} />
              <span>
                <b style={{ display: "block" }}>{me.name} <span className="yr">{classYear(me.grad_year)}</span></b>
                <span className="sm muted">{roleLine(me) || (me.kind === "student" ? "Student" : "Alum")}</span>
              </span>
            </Link>
            <div className="side-h" style={{ marginTop: 22 }}><span className="label">Your groups</span><Link href="/groups">All</Link></div>
            {groups.length ? groups.slice(0, 6).map(({ group }) => (
              <Link key={group.id} href={`/groups/${group.id}`} className="list-link"><span>{group.name}</span><span className="muted num xs">{group.member_count}</span></Link>
            )) : <p className="sm muted">No groups yet. <Link className="u" href="/groups">Find one</Link></p>}
            <div className="side-h"><span className="label">{me.kind === "student" ? "Looking for" : "Open to"}</span><Link href="/me">Edit</Link></div>
            <div className="chips">
              {me.open_to.length ? me.open_to.map((o) => <span key={o} className="chip tag">{OPEN_TO[o] ?? o}</span>) : <span className="sm muted">Tell people what you’re open to.</span>}
            </div>
          </>
        )}
      </aside>

      <section aria-label="Feed">
        <nav className="tabs" aria-label="Filter the feed">
          <Link href="/feed" aria-current={!kind ? "page" : undefined}>Everything</Link>
          {POST_KINDS.map((k) => <Link key={k} href={`/feed?kind=${k}`} aria-current={kind === k ? "page" : undefined}>{POST_KIND_LABEL[k]}</Link>)}
        </nav>
        <div style={{ height: 14 }} />
        {me && <Composer myKind={me.kind} myCity={me.city} cities={vocab.cities} interests={vocab.interests} />}
        {posts.length ? (
          posts.map((p) => <PostItem key={p.id} post={p} author={authors[p.author_id]} mine={reacted.filter((r) => r.post_id === p.id).map((r) => r.kind)} meId={me?.id ?? null} />)
        ) : (
          <Empty title="Nothing here yet">Be the first: post an opportunity, a question, or a plan.</Empty>
        )}
      </section>

      <aside className="sticky">
        <div className="side-h"><span className="label">People to meet</span><Link href="/people">Directory</Link></div>
        {people.length ? people.map((p) => (
          <div key={p.id} className="person">
            <Avatar p={p} />
            <div className="who">
              <div className="nm"><Name p={p} /></div>
              <div className="sub">{roleLine(p)}</div>
              {p.reasons[0] && <div className="reason">{p.reasons.slice(0, 2).join(" · ")}</div>}
            </div>
            <ConnectButton id={p.id} small />
          </div>
        )) : <p className="sm muted">Add interests and a city to your profile for better suggestions.</p>}

        <div className="side-h"><span className="label">This week</span><Link href="/events">Events</Link></div>
        {week.length ? week.map((e) => {
          const w = whenParts(e.starts_at, tz(e.city));
          return (
            <Link key={e.id} href={`/events/${e.id}`} className={`plan ${e.mine ? "mine" : ""} ${e.cancelled_at ? "moved" : ""}`}>
              <span className="t">{w.dow} {w.time}</span>
              <span>{e.title}<span className="muted"> · {e.going_count} going</span></span>
            </Link>
          );
        }) : <p className="sm muted">No plans this week. <Link className="u" href="/events">Browse events</Link></p>}
      </aside>
    </main>
  );
}
