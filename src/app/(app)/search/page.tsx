import type { Metadata } from "next";
import Link from "next/link";
import { Empty } from "@/components/app/kit";
import { searchAll } from "@/lib/queries/discovery";
import type { SearchHit } from "@/lib/models";
import { one, whenLine, type SearchParams } from "@/lib/ui";

export const metadata: Metadata = { title: "Search" };

const SECTIONS: [SearchHit["type"], string][] = [["person", "People"], ["post", "Posts and opportunities"], ["group", "Groups"], ["event", "Events"]];
const href = (h: SearchHit) => ({ person: `/people/${h.id}`, group: `/groups/${h.id}`, event: `/events/${h.id}`, post: `/posts/${h.id}` })[h.type];

export default async function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  const q = (one((await searchParams).q) ?? "").trim();
  const hits = q ? await searchAll(q, undefined, 40) : [];
  return (
    <main className="page" style={{ maxWidth: 820 }}>
      <form className="row" style={{ flexWrap: "nowrap", marginBottom: 20 }} role="search">
        <input className="field" name="q" defaultValue={q} placeholder="Search people, companies, groups, events" aria-label="Search" autoFocus={!q} style={{ height: 44, fontSize: 16 }} />
        <button className="btn" style={{ height: 44 }}>Search</button>
      </form>
      {!q ? (
        <Empty title="Search the network">Try a company (“Delta”), a skill (“robotics”), a city, or someone’s name.</Empty>
      ) : !hits.length ? (
        <Empty title={`Nothing for “${q}”`}>Try fewer words, or browse the <Link className="u" href={`/people?q=${encodeURIComponent(q)}`}>directory</Link> with filters.</Empty>
      ) : (
        SECTIONS.map(([type, label]) => {
          const list = hits.filter((h) => h.type === type);
          if (!list.length) return null;
          return (
            <section key={type} style={{ marginBottom: 26 }}>
              <div className="side-h"><span className="label">{label}</span>{type === "person" && <Link href={`/people?q=${encodeURIComponent(q)}`}>Filter in directory</Link>}</div>
              {list.map((h) => (
                <Link key={h.id} href={href(h)} className="list-link" style={{ padding: "10px 0" }}>
                  <span style={{ minWidth: 0 }}>
                    <b>{h.title}</b>
                    {h.subtitle && <span className="sm muted" style={{ display: "block" }}>{h.subtitle}</span>}
                  </span>
                  {h.starts_at && <span className="xs muted">{whenLine(h.starts_at)}</span>}
                </Link>
              ))}
            </section>
          );
        })
      )}
    </main>
  );
}
