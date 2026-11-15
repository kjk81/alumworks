import { Award, ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { ConnectButton, MessageButton, RemoveConnection } from "@/components/app/controls";
import { EventCard } from "@/components/app/event-card";
import { Avatar, Empty, Faces } from "@/components/app/kit";
import { PostItem } from "@/components/app/post-item";
import { vocabulary } from "@/lib/queries/discovery";
import { eventFaces, eventsAttending, groupNames, myEvents } from "@/lib/queries/events";
import { getProfile, peopleByIds, profileConnections } from "@/lib/queries/people";
import { listPosts, myReactions } from "@/lib/queries/posts";
import { one, placeName, type SearchParams } from "@/lib/ui";
import { OPEN_TO, unslug } from "@/lib/vocab";

const TABS = [["", "Overview"], ["events", "Events"], ["activities", "Activities"], ["interests", "Interests"]] as const;
const KIND_TAG = { alumni: "Georgia Tech Alumni", student: "Georgia Tech Student", official: "Georgia Tech Official" } as const;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const d = await getProfile((await params).id);
  return { title: d?.profile.name ?? "Profile" };
}

export default async function ProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const tab = one(sp.tab) ?? "";
  const [d, vocab, conns] = await Promise.all([getProfile(id), vocabulary(), profileConnections(id)]);
  if (!d) notFound();
  const { profile: p, badges, groups, connection, isMe } = d;
  const label = (s: string) => vocab.interests.find((i) => i.slug === s)?.label ?? unslug(s);
  const cityRow = vocab.cities.find((c) => c.code === p.city);
  const tzOf = (code: string | null) => vocab.cities.find((c) => c.code === code)?.tz;
  const college = vocab.colleges.find((c) => c.code === p.college)?.name;
  const sub = [p.grad_year && `Class of ${p.grad_year}`, p.major].filter(Boolean).join(" | ");
  const role = [p.job_title, p.company].filter(Boolean).join(" at ") || p.headline;
  const facts: [string, string][] = (
    [
      ["Works", [p.job_title, p.company].filter(Boolean).join(" at ")],
      ["Industry", p.industry],
      ["Studied", [p.degree, p.major].filter(Boolean).join(", ")],
      ["College", college ?? ""],
      ["From", p.hometown],
      ["Pronouns", p.pronouns],
    ] as [string, string][]
  ).filter(([, v]) => v);
  const href = (t: string) => (t ? `/people/${p.id}?tab=${t}` : `/people/${p.id}`);
  const first = p.first_name || p.name.split(" ")[0];

  let body: React.ReactNode;
  if (tab === "events") {
    const events = await eventsAttending(p.id);
    const ids = events.map((e) => e.id);
    const [hosts, faces, mine] = await Promise.all([groupNames(events.map((e) => e.group_id)), eventFaces(ids), isMe ? null : myEvents()]);
    const imGoing = (eid: string) => isMe || !!mine?.some((m) => m.event.id === eid && m.status === "going");
    body = events.length ? (
      <div style={{ display: "grid", gap: 15, maxWidth: 733 }}>
        {events.map((e) => <EventCard key={e.id} e={{ ...e, host: e.group_id ? hosts[e.group_id] : null, faces: faces[e.id] ?? [] }} tz={tzOf(e.city)} compact going={imGoing(e.id)} />)}
      </div>
    ) : <div className="card"><Empty title={isMe ? "You haven’t RSVP’d to anything yet" : `${first} hasn’t RSVP’d to anything you can see`}><Link className="u" href="/events">Browse events</Link></Empty></div>;
  } else if (tab === "activities") {
    const posts = await listPosts({ authorId: p.id, limit: 20 });
    const [authors, reacted] = await Promise.all([peopleByIds([p.id]), myReactions(posts.map((x) => x.id))]);
    body = posts.length ? (
      <div className="feed-col" style={{ maxWidth: 620 }}>
        {posts.map((x) => <PostItem key={x.id} post={x} author={authors[p.id]} mine={reacted.filter((r) => r.post_id === x.id).map((r) => r.kind)} meId={isMe ? p.id : null} />)}
      </div>
    ) : <div className="card"><Empty title={isMe ? "You haven’t posted yet" : `${first} hasn’t posted yet`}>{isMe && <Link className="u" href="/feed">Share something on Home</Link>}</Empty></div>;
  } else if (tab === "interests") {
    body = (
      <div className="prof-cards">
        <section className="card"><h2 className="card-t">Interests</h2>
          {p.interests.length ? <div className="tags">{p.interests.map((o) => <Link key={o} href={`/people?interest=${o}`} className="tag">{label(o)}</Link>)}</div> : <p className="sm muted">None listed yet.</p>}
        </section>
        <section className="card"><h2 className="card-t">Down for</h2>
          {p.down_for.length ? <div className="tags">{p.down_for.map((o) => <Link key={o} href="/feed?kind=lfg" className="tag">{label(o)}</Link>)}</div> : <p className="sm muted">Nothing yet.</p>}
        </section>
        <section className="card"><h2 className="card-t">Groups</h2>
          {groups.length ? groups.map((g) => <Link key={g.id} href={`/groups/${g.id}`} className="row-link"><span>{g.name}</span><span className="muted xs num">{g.member_count} members</span></Link>) : <p className="sm muted">Not in any groups yet.</p>}
        </section>
      </div>
    );
  } else {
    body = (
      <div className="prof-cards">
        <div style={{ display: "grid", gap: 25 }}>
          <section className="card"><h2 className="card-t">About</h2>
            {p.bio ? <p className="prose" style={{ fontSize: 16 }}>{p.bio}</p> : <p className="sm muted">{isMe ? <>Add a short bio so people know what to ask you about. <Link className="u" href="/me">Edit profile</Link></> : "No bio yet."}</p>}
            {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>}
            {Object.keys(p.socials).length > 0 && (
              <div className="row" style={{ marginTop: 10 }}>
                {Object.entries(p.socials).map(([k, u]) => <a key={k} href={u} className="u sm" target="_blank" rel="noreferrer" style={{ textTransform: "capitalize" }}>{k}</a>)}
              </div>
            )}
          </section>
          <section className="card"><h2 className="card-t">Interests</h2>
            {p.interests.length ? <div className="tags">{p.interests.map((o) => <Link key={o} href={`/people?interest=${o}`} className="tag">{label(o)}</Link>)}</div> : <p className="sm muted">None listed yet.</p>}
          </section>
        </div>
        <div style={{ display: "grid", gap: 25 }}>
          <section className="card"><h2 className="card-t">{p.kind === "student" ? "Looking for" : "Open to"}</h2>
            {p.open_to.length ? <div className="tags">{p.open_to.map((o) => <span key={o} className="tag">{OPEN_TO[o] ?? unslug(o)}</span>)}</div> : <p className="sm muted">Nothing listed yet.</p>}
            {p.down_for.length > 0 && (
              <>
                <h3 className="sm" style={{ fontWeight: 600, margin: "10px 0 4px", color: "var(--ink)" }}>Down for</h3>
                <div className="tags">{p.down_for.map((o) => <Link key={o} href="/feed?kind=lfg" className="tag">{label(o)}</Link>)}</div>
              </>
            )}
          </section>
          {p.prompts.length > 0 && (
            <section className="card">
              {p.prompts.map((q, i) => (
                <div key={i} className="prompt"><div className="sm muted">{q.q}</div><p style={{ fontSize: 17, marginTop: 2, fontFamily: "var(--display)" }}>{q.a}</p></div>
              ))}
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <main className="page">
      <div className="prof">
        <header className="prof-head">
          <div className="prof-id">
            <Avatar p={p} size={130} />
            <div>
              <h1>{p.name}</h1>
              {sub && <p className="sub">{sub}</p>}
              {role && role !== p.major && <p className="role">{role}</p>}
              <div className="tags">
                <span className="tag">{KIND_TAG[p.kind] ?? p.kind}</span>
                {cityRow && <Link href={`/people?city=${cityRow.code}`} className="tag">{placeName(cityRow)}</Link>}
              </div>
            </div>
          </div>
          <div className="prof-acts">
            {isMe ? (
              <Link href="/me" className="btn wide">Edit Profile</Link>
            ) : (
              <>
                <ConnectButton id={p.id} status={connection} primary />
                <MessageButton id={p.id} />
              </>
            )}
          </div>
        </header>

        <div className="prof-body">
          <div style={{ minWidth: 0 }}>
            <nav className="tabs" aria-label="Profile sections" style={{ maxWidth: 733 }}>
              {TABS.map(([t, l]) => <Link key={t} href={href(t)} aria-current={tab === t ? "page" : undefined} scroll={false}>{l}</Link>)}
            </nav>
            {body}
          </div>

          <aside className="prof-side">
            <section className="card" aria-labelledby="conn-h">
              <h2 id="conn-h" className="card-t" style={{ fontSize: 16 }}>Connections</h2>
              <div className="conn-row">
                {conns.total ? <Faces faces={conns.preview} total={conns.total} size="lg" max={4} /> : <span className="sm muted">{isMe ? "No connections yet." : `${first} has no connections yet.`}</span>}
                <Link href={isMe ? "/people" : `/people?q=${encodeURIComponent(p.company || p.major || "")}`} aria-label={isMe ? "Find people to connect with" : "Find similar people"}><ChevronRight size={28} strokeWidth={1.5} /></Link>
              </div>
              {!isMe && conns.total > 0 && <p className="sm" style={{ color: "var(--text-1)" }}><span className="num">{conns.mutual}</span> mutual connection{conns.mutual === 1 ? "" : "s"}</p>}
            </section>
            {groups.length > 0 && tab !== "interests" && (
              <section className="card" aria-labelledby="grp-h">
                <h2 id="grp-h" className="card-t" style={{ fontSize: 16 }}>Groups</h2>
                {groups.map((g) => <Link key={g.id} href={`/groups/${g.id}`} className="row-link"><span>{g.name}</span><span className="muted xs num">{g.member_count}</span></Link>)}
              </section>
            )}
            <section className="card" aria-labelledby="bdg-h">
              <h2 id="bdg-h" className="card-t" style={{ fontSize: 16 }}>Badges</h2>
              {badges.length ? badges.map((b) => (
                <div key={b.code} className="badge"><span className="bm"><Award size={16} /></span><div><b style={{ fontWeight: 600 }}>{b.name}</b><div className="xs muted">{b.description}</div></div></div>
              )) : <p className="sm muted">{isMe ? "Badges show up as you connect, host and show up." : "No badges yet."}</p>}
            </section>
            {connection === "accepted" && !isMe && <RemoveConnection id={p.id} name={p.first_name} />}
          </aside>
        </div>
      </div>
    </main>
  );
}
