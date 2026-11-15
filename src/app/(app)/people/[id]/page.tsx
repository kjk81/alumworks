import { Award, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { ConnectButton, MessageButton, RemoveConnection } from "@/components/app/controls";
import { Avatar, KindTag, roleLine } from "@/components/app/kit";
import { vocabulary } from "@/lib/queries/discovery";
import { getProfile } from "@/lib/queries/people";
import { classYear } from "@/lib/ui";
import { OPEN_TO, unslug } from "@/lib/vocab";

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, vocab] = await Promise.all([getProfile(id), vocabulary()]);
  if (!d) notFound();
  const { profile: p, badges, groups, connection, isMe } = d;
  const label = (s: string) => vocab.interests.find((i) => i.slug === s)?.label ?? unslug(s);
  const city = vocab.cities.find((c) => c.code === p.city)?.name;
  const college = vocab.colleges.find((c) => c.code === p.college)?.name;
  const facts: [string, string][] = (
    [
      ["Works", [p.job_title, p.company].filter(Boolean).join(" at ")],
      ["Industry", p.industry],
      ["Lives in", city ?? ""],
      ["Studied", [p.degree, p.major].filter(Boolean).join(", ")],
      ["College", college ?? ""],
      ["Class of", p.grad_year ? String(p.grad_year) : ""],
      ["From", p.hometown],
      ["Pronouns", p.pronouns],
    ] as [string, string][]
  ).filter(([, v]) => v);

  return (
    <main className="page cols-2">
      <div>
        <header className="profile-head">
          <Avatar p={p} size={96} />
          <div>
            <h1 className="h1">{p.name} <span className="yr">{classYear(p.grad_year)}</span></h1>
            <p style={{ fontSize: 16 }}>{roleLine(p)}</p>
            <div className="row" style={{ marginTop: 6, gap: 8 }}><KindTag kind={p.kind} />{city && <span className="sm muted">{city}</span>}</div>
          </div>
          <div className="row">
            {isMe ? (
              <Link href="/me" className="btn line"><Pencil size={14} /> Edit profile</Link>
            ) : (
              <>
                <MessageButton id={p.id} primary />
                <ConnectButton id={p.id} status={connection} />
              </>
            )}
          </div>
        </header>
        <div className="pin" />

        {p.bio && <p className="prose" style={{ marginTop: 18, fontSize: 15.5 }}>{p.bio}</p>}

        {(p.open_to.length > 0 || p.down_for.length > 0 || p.interests.length > 0) && (
          <section style={{ marginTop: 22 }} className="form">
            {p.open_to.length > 0 && (
              <div><h2 className="label" style={{ marginBottom: 6 }}>{p.kind === "student" ? "Looking for" : "Open to"}</h2>
                <div className="chips">{p.open_to.map((o) => <span key={o} className="chip tag">{OPEN_TO[o] ?? unslug(o)}</span>)}</div></div>
            )}
            {p.down_for.length > 0 && (
              <div><h2 className="label" style={{ marginBottom: 6 }}>Down for</h2>
                <div className="chips">{p.down_for.map((o) => <Link key={o} href={`/feed?kind=lfg`} className="chip">{label(o)}</Link>)}</div></div>
            )}
            {p.interests.length > 0 && (
              <div><h2 className="label" style={{ marginBottom: 6 }}>Interests</h2>
                <div className="chips">{p.interests.map((o) => <Link key={o} href={`/people?interest=${o}`} className="chip">{label(o)}</Link>)}</div></div>
            )}
          </section>
        )}

        {p.prompts.length > 0 && (
          <section style={{ marginTop: 22 }}>
            {p.prompts.map((q, i) => (
              <div key={i} className="prompt"><div className="label muted">{q.q}</div><p style={{ fontSize: 17, marginTop: 4 }}>{q.a}</p></div>
            ))}
          </section>
        )}

        {groups.length > 0 && (
          <section style={{ marginTop: 26 }}>
            <h2 className="label" style={{ marginBottom: 4 }}>Groups</h2>
            {groups.map((g) => <Link key={g.id} href={`/groups/${g.id}`} className="list-link"><span>{g.name}</span><span className="muted xs num">{g.member_count} members</span></Link>)}
          </section>
        )}

        {connection === "accepted" && !isMe && <div className="danger-zone"><RemoveConnection id={p.id} name={p.first_name} /></div>}
      </div>

      <aside className="sticky">
        {facts.length > 0 && (
          <div className="panel">
            <dl className="facts">{facts.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
            {Object.keys(p.socials).length > 0 && (
              <div className="row" style={{ marginTop: 14 }}>
                {Object.entries(p.socials).map(([k, u]) => <a key={k} href={u} className="u sm" target="_blank" rel="noreferrer" style={{ textTransform: "capitalize" }}>{k}</a>)}
              </div>
            )}
          </div>
        )}
        <div className="panel">
          <h2 className="label" style={{ marginBottom: 4 }}>Badges</h2>
          {badges.length ? badges.map((b) => (
            <div key={b.code} className="badge"><span className="bm"><Award size={16} /></span><div><b>{b.name}</b><div className="xs muted">{b.description}</div></div></div>
          )) : <p className="sm muted">{isMe ? "Badges show up as you connect, host and show up." : "No badges yet."}</p>}
        </div>
      </aside>
    </main>
  );
}
