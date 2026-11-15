import type { Metadata } from "next";
import Link from "next/link";
import { Composer } from "@/components/app/composer";
import { Empty } from "@/components/app/kit";
import { PostItem } from "@/components/app/post-item";
import { vocabulary } from "@/lib/queries/discovery";
import { getMe, peopleByIds } from "@/lib/queries/people";
import { listPosts, myReactions } from "@/lib/queries/posts";
import { isPast, OPP_LABEL, one, type SearchParams } from "@/lib/ui";
import { OPP_TYPES, type OppType } from "@/lib/vocab";

export const metadata: Metadata = { title: "Opportunities" };

export default async function OpportunitiesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const type = one(sp.type) as OppType | undefined;
  const q = one(sp.q);
  const city = one(sp.city);
  const [me, posts, vocab] = await Promise.all([
    getMe(),
    listPosts({ kinds: ["opportunity"], oppTypes: type && OPP_TYPES.includes(type) ? [type] : undefined, q, city, limit: 50 }),
    vocabulary(),
  ]);
  const [authors, reacted] = await Promise.all([peopleByIds(posts.map((p) => p.author_id)), myReactions(posts.map((p) => p.id))]);
  const href = (t?: string) => {
    const u = new URLSearchParams();
    if (t) u.set("type", t);
    if (q) u.set("q", q);
    if (city) u.set("city", city);
    const s = u.toString();
    return s ? `/opportunities?${s}` : "/opportunities";
  };
  const live = posts.filter((p) => !p.expires_at || !isPast(p.expires_at));

  return (
    <main className="page cols-2">
      <section>
        <div className="page-head">
          <div><h1 className="h1">Opportunities</h1><p className="muted">Jobs, internships, referrals and mentorship, posted by alumni who’ll answer your message.</p></div>
        </div>
        <nav className="tabs" aria-label="Opportunity type">
          <Link href={href()} aria-current={!type ? "page" : undefined}>All</Link>
          {OPP_TYPES.filter((t) => t !== "other").map((t) => <Link key={t} href={href(t)} aria-current={type === t ? "page" : undefined}>{OPP_LABEL[t]}</Link>)}
        </nav>
        <div style={{ height: 14 }} />
        {me && me.kind !== "student" && (
          <Composer myKind={me.kind} myCity={me.city} cities={vocab.cities} interests={vocab.interests} kinds={["opportunity"]} prompt="Hiring, referring or mentoring? Post it for the network" />
        )}
        {live.length ? (
          live.map((p) => <PostItem key={p.id} post={p} author={authors[p.author_id]} mine={reacted.filter((r) => r.post_id === p.id).map((r) => r.kind)} meId={me?.id ?? null} />)
        ) : (
          <Empty title={q || type || city ? "No openings match" : "No openings yet"}>
            {q || type || city ? <Link className="u" href="/opportunities">Clear the filters</Link> : "Alumni post roles here. Check back, or ask in a group."}
          </Empty>
        )}
      </section>
      <aside className="sticky">
        <form className="panel form" method="get" aria-label="Search opportunities">
          {type && <input type="hidden" name="type" value={type} />}
          <label className="fl">Search<input className="field" name="q" defaultValue={q} placeholder="Company, role, skill" /></label>
          <label className="fl">City
            <select className="field" name="city" defaultValue={city ?? ""}>
              <option value="">Anywhere</option>
              {vocab.cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <button className="btn">Search</button>
        </form>
        <div className="panel">
          <h2 className="h3">How this works</h2>
          <p className="sm" style={{ marginTop: 6 }}>Tap <b>I’m interested</b> so the poster sees you, then message them. Alumni and officials can post; students can browse and reach out.</p>
        </div>
      </aside>
    </main>
  );
}
