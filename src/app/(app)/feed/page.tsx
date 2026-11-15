import { CalendarCheck, CalendarClock, CalendarHeart, ChevronDown, ChevronRight, UserPlus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Composer } from "@/components/app/composer";
import { ConnectButton } from "@/components/app/controls";
import { Avatar, Empty, yearMajor } from "@/components/app/kit";
import { PostItem } from "@/components/app/post-item";
import { vocabulary } from "@/lib/queries/discovery";
import { myEvents, recommendEvents } from "@/lib/queries/events";
import { myGroups, recommendGroups } from "@/lib/queries/groups";
import { pendingInvites } from "@/lib/queries/inbox";
import { connectionRequests, getMe, peopleByIds, suggestPeople } from "@/lib/queries/people";
import { listPosts, myReactions } from "@/lib/queries/posts";
import { POST_KINDS, unslug, type PostKind } from "@/lib/vocab";
import { one, placeName, POST_KIND_LABEL, whenLine, type SearchParams } from "@/lib/ui";

export const metadata: Metadata = { title: "Home" };

type Req = { requester: string; profile: { id: string; name: string; avatar_url: string | null; kind: string; grad_year: number | null; major: string; company: string; interests: string[] } | null };
type Invite = { id: string; event: { id: string; title: string; starts_at: string } | null };

export default async function FeedPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const kind = one(sp.kind) as PostKind | undefined;
  const [me, posts, people, going, groups, recGroups, vocab, invites, recEvents, requests] = await Promise.all([
    getMe(),
    listPosts({ kinds: kind && POST_KINDS.includes(kind) ? [kind] : undefined, limit: 40 }),
    suggestPeople(undefined, 10),
    myEvents(),
    myGroups(),
    recommendGroups(6),
    vocabulary(),
    pendingInvites() as Promise<unknown> as Promise<Invite[]>,
    recommendEvents(5),
    connectionRequests() as Promise<unknown> as Promise<Req[]>,
  ]);
  const [authors, reacted] = await Promise.all([peopleByIds(posts.map((p) => p.author_id)), myReactions(posts.map((p) => p.id))]);
  const upcoming = going.filter((g) => !g.event.cancelled_at);
  const eventInvites = invites.filter((i) => i.event);
  const tz = (city: string | null) => vocab.cities.find((c) => c.code === city)?.tz;
  const cityName = (code: string | null) => {
    const c = vocab.cities.find((x) => x.code === code);
    return c ? placeName(c) : null;
  };
  const mine = new Set(groups.map((g) => g.group.id));
  const communities = [
    ...groups.map(({ group }) => group),
    ...recGroups.filter((g) => !mine.has(g.id)),
  ].sort((a, b) => Number(b.city === me?.city) - Number(a.city === me?.city)).slice(0, 6);

  return (
    <main className="page cols">
      <aside className="left sticky" style={{ display: "grid", gap: 18 }}>
        <section className="card" aria-labelledby="near-h">
          <h2 id="near-h" className="card-h">Communities Near Me</h2>
          {communities.length ? communities.map((g) => (
            <Link key={g.id} href={`/groups/${g.id}`} className="row-link">
              <span className="ell">
                {g.name}
                {g.city && !g.name.includes(cityName(g.city)?.split(",")[0] ?? "~") && <span className="muted"> · {cityName(g.city)}</span>}
              </span>
              <ChevronRight size={20} strokeWidth={2} aria-hidden />
            </Link>
          )) : <p className="sm muted" style={{ padding: "6px 0" }}>No communities yet.</p>}
          <Link href="/groups" className="row-link" style={{ color: "var(--plum)", fontWeight: 500 }}>All groups <ChevronRight size={20} strokeWidth={2} aria-hidden /></Link>
        </section>
        <nav className="card" aria-labelledby="show-h">
          <h2 id="show-h" className="card-h">Show</h2>
          <Link href="/feed" className="row-link" aria-current={!kind ? "page" : undefined} style={!kind ? { color: "var(--ink)", fontWeight: 600 } : undefined}>
            Everything <ChevronRight size={20} strokeWidth={2} aria-hidden />
          </Link>
          {POST_KINDS.map((k) => (
            <Link key={k} href={`/feed?kind=${k}`} className="row-link" aria-current={kind === k ? "page" : undefined} style={kind === k ? { color: "var(--ink)", fontWeight: 600 } : undefined}>
              {POST_KIND_LABEL[k]} <ChevronRight size={20} strokeWidth={2} aria-hidden />
            </Link>
          ))}
          <Link href="/opportunities" className="row-link" style={{ color: "var(--plum)", fontWeight: 500 }}>Opportunities board <ChevronRight size={20} strokeWidth={2} aria-hidden /></Link>
          <Link href="/search" className="row-link" style={{ color: "var(--plum)", fontWeight: 500 }}>Search AlumWorks <ChevronRight size={20} strokeWidth={2} aria-hidden /></Link>
        </nav>
      </aside>

      <section aria-label="Posts" className="feed-col">
        {me && <Composer me={me} myKind={me.kind} myCity={me.city} cities={vocab.cities} interests={vocab.interests} />}
        {posts.length ? (
          posts.map((p) => <PostItem key={p.id} post={p} author={authors[p.author_id]} mine={reacted.filter((r) => r.post_id === p.id).map((r) => r.kind)} meId={me?.id ?? null} />)
        ) : (
          <div className="card"><Empty title="Nothing here yet">Be the first: post an opportunity, a question, or a plan.</Empty></div>
        )}
      </section>

      <aside className="sticky" style={{ display: "grid", gap: 18 }}>
        <section className="card" aria-labelledby="ev-h">
          <h2 id="ev-h" className="card-h"><Link href="/events">Events</Link></h2>
          <details className="acc">
            <summary><CalendarCheck size={16} aria-hidden /> {upcoming.length} Upcoming Event{upcoming.length === 1 ? "" : "s"}<ChevronDown className="chev" size={20} aria-hidden /></summary>
            <div className="acc-b">
              {upcoming.length ? upcoming.slice(0, 5).map(({ event: e, status }) => (
                <Link key={e.id} href={`/events/${e.id}`} className="mini">
                  <span className="top-row"><b className="ell" style={{ fontWeight: 500, color: "var(--ink)" }}>{e.title}</b></span>
                  <span className="xs muted">{whenLine(e.starts_at, tz(e.city))}{status === "maybe" ? " · Maybe" : ""}</span>
                </Link>
              )) : <p className="sm muted">Nothing on your calendar. <Link className="u" href="/events">Browse events</Link></p>}
            </div>
          </details>
          <details className="acc">
            <summary><CalendarClock size={16} aria-hidden /> {eventInvites.length} Event Invite{eventInvites.length === 1 ? "" : "s"}<ChevronDown className="chev" size={20} aria-hidden /></summary>
            <div className="acc-b">
              {eventInvites.length ? eventInvites.slice(0, 5).map((i) => (
                <Link key={i.id} href="/inbox?tab=invites" className="mini">
                  <span className="top-row"><b className="ell" style={{ fontWeight: 500, color: "var(--ink)" }}>{i.event!.title}</b></span>
                  <span className="xs muted">{whenLine(i.event!.starts_at)}</span>
                </Link>
              )) : <p className="sm muted">No invites right now.</p>}
            </div>
          </details>
          <details className="acc">
            <summary><CalendarHeart size={16} aria-hidden /> {recEvents.length} Recommended Event{recEvents.length === 1 ? "" : "s"}<ChevronDown className="chev" size={20} aria-hidden /></summary>
            <div className="acc-b">
              {recEvents.length ? recEvents.map((e) => (
                <Link key={e.id} href={`/events/${e.id}`} className="mini">
                  <span className="top-row"><b className="ell" style={{ fontWeight: 500, color: "var(--ink)" }}>{e.title}</b></span>
                  <span className="xs muted">{whenLine(e.starts_at, tz(e.city))}{e.reasons[0] ? ` · ${e.reasons[0]}` : ""}</span>
                </Link>
              )) : <p className="sm muted">Add interests to your profile for picks.</p>}
            </div>
          </details>
        </section>

        <section className="card" aria-labelledby="pp-h">
          <h2 id="pp-h" className="card-h"><Link href="/people">People</Link></h2>
          <details className="acc">
            <summary><Users size={16} aria-hidden /> {people.length} Recommended Connection{people.length === 1 ? "" : "s"}<ChevronDown className="chev" size={20} aria-hidden /></summary>
            <div className="acc-b">
              {people.length ? people.map((p) => (
                <div key={p.id} className="mini">
                  <span className="top-row">
                    <Avatar p={p} size={18} />
                    <Link href={`/people/${p.id}`} className="ell" style={{ color: "var(--ink)" }}>{p.name}</Link>
                    <span className="yr xs">{yearMajor(p)}</span>
                  </span>
                  {p.reasons[0] && <span className="reason">{p.reasons.slice(0, 2).join(" · ")}</span>}
                  <span className="row" style={{ justifyContent: "space-between" }}>
                    <span className="tags">{p.interests.slice(0, 3).map((t) => <span key={t} className="tag">{unslug(t)}</span>)}</span>
                    <ConnectButton id={p.id} small />
                  </span>
                </div>
              )) : <p className="sm muted">Add interests and a city to your profile for better suggestions.</p>}
            </div>
          </details>
          <details className="acc" open={requests.length > 0}>
            <summary><UserPlus size={16} aria-hidden /> {requests.length} Connection Request{requests.length === 1 ? "" : "s"}<ChevronDown className="chev" size={20} aria-hidden /></summary>
            <div className="acc-b">
              {requests.length ? requests.map((r) => r.profile && (
                <div key={r.requester} className="mini">
                  <span className="top-row">
                    <Avatar p={r.profile} size={18} />
                    <Link href={`/people/${r.profile.id}`} className="ell" style={{ color: "var(--ink)" }}>{r.profile.name}</Link>
                    <span className="yr xs">{yearMajor(r.profile)}</span>
                  </span>
                  {r.profile.interests?.length > 0 && <span className="tags">{r.profile.interests.slice(0, 4).map((t) => <span key={t} className="tag">{unslug(t)}</span>)}</span>}
                  <ConnectButton id={r.profile.id} status="pending_in" small />
                </div>
              )) : <p className="sm muted">No requests waiting.</p>}
            </div>
          </details>
        </section>
      </aside>
    </main>
  );
}
