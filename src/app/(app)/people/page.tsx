import type { Metadata } from "next";
import Link from "next/link";
import { ConnectButton } from "@/components/app/controls";
import { Avatar, Empty, KindTag, Name, roleLine } from "@/components/app/kit";
import { vocabulary } from "@/lib/queries/discovery";
import { connectionRequests, directoryFacets, getMe, myConnectionStatuses, searchPeople, suggestPeople, type PeopleFilters } from "@/lib/queries/people";
import { many, one, type SearchParams } from "@/lib/ui";
import { OPEN_TO, unslug, type ProfileKind } from "@/lib/vocab";

export const metadata: Metadata = { title: "People" };

type Req = { requester: string; profile: { id: string; name: string; headline: string; company: string; avatar_url: string | null; kind: string } };

export default async function PeoplePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const kind = one(sp.kind) as ProfileKind | undefined;
  const f: PeopleFilters = {
    q: one(sp.q),
    kinds: kind ? [kind] : undefined,
    cities: many(sp.city),
    colleges: many(sp.college),
    companies: many(sp.company),
    job: one(sp.job),
    interests: many(sp.interest),
    openTo: many(sp.open),
    gradYearMin: one(sp.from) ? Number(one(sp.from)) : undefined,
    gradYearMax: one(sp.to) ? Number(one(sp.to)) : undefined,
    sort: (one(sp.sort) as PeopleFilters["sort"]) ?? undefined,
    limit: 40,
  };
  const filtered = Object.entries(f).some(([k, v]) => k !== "limit" && k !== "sort" && v !== undefined && !(Array.isArray(v) && !v.length));
  const [me, hits, facets, vocab, suggestions, requests, rel] = await Promise.all([
    getMe(),
    searchPeople(f),
    directoryFacets(),
    vocabulary(),
    filtered ? Promise.resolve([]) : suggestPeople(kind ? [kind] : undefined, 8),
    connectionRequests() as Promise<Req[]>,
    myConnectionStatuses(),
  ]);
  const cityName = (c: string) => vocab.cities.find((x) => x.code === c)?.name ?? c;
  const collegeName = (c: string) => vocab.colleges.find((x) => x.code === c)?.name ?? c;
  const interestName = (s: string) => vocab.interests.find((x) => x.slug === s)?.label ?? unslug(s);
  const pendingIn = new Set(requests.map((r) => r.requester));
  const results = hits.filter((h) => h.id !== me?.id && !pendingIn.has(h.id));

  return (
    <main className="page cols-filter">
      <aside className="sticky">
        <form className="form" method="get" aria-label="Filter people">
          <label className="fl">Search<input className="field" name="q" defaultValue={f.q} placeholder="Name, company, major…" /></label>
          <fieldset className="fl">
            <legend style={{ marginBottom: 5 }}>Who</legend>
            <div className="chips">
              {[["", "Everyone"], ["alumni", "Alumni"], ["student", "Students"]].map(([v, l]) => (
                <label key={v} className="chip radio">
                  <input type="radio" name="kind" value={v} defaultChecked={(kind ?? "") === v} className="sr-only" /> {l}
                  {facets && v && <span className="num xs" style={{ opacity: 0.7 }}>{facets.kinds[v] ?? 0}</span>}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="fl">City
            <select className="field" name="city" defaultValue={f.cities?.[0] ?? ""}>
              <option value="">Anywhere</option>
              {(facets?.cities ?? []).map((c) => <option key={c.code} value={c.code}>{cityName(c.code)} ({c.n})</option>)}
            </select>
          </label>
          <label className="fl">Company
            <select className="field" name="company" defaultValue={f.companies?.[0] ?? ""}>
              <option value="">Any company</option>
              {(facets?.companies ?? []).map((c) => <option key={c.name} value={c.name}>{c.name} ({c.n})</option>)}
            </select>
          </label>
          <label className="fl">Job title<input className="field" name="job" defaultValue={f.job} placeholder="Engineer, analyst…" /></label>
          <label className="fl">College
            <select className="field" name="college" defaultValue={f.colleges?.[0] ?? ""}>
              <option value="">Any college</option>
              {(facets?.colleges ?? []).map((c) => <option key={c.code} value={c.code}>{collegeName(c.code)} ({c.n})</option>)}
            </select>
          </label>
          <label className="fl">Interest
            <select className="field" name="interest" defaultValue={f.interests?.[0] ?? ""}>
              <option value="">Any interest</option>
              {(facets?.interests ?? []).map((i) => <option key={i.slug} value={i.slug}>{interestName(i.slug)} ({i.n})</option>)}
            </select>
          </label>
          <label className="fl">Open to
            <select className="field" name="open" defaultValue={f.openTo?.[0] ?? ""}>
              <option value="">Anything</option>
              {Object.entries(OPEN_TO).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="grid2">
            <label className="fl">Class from<input className="field" name="from" type="number" defaultValue={f.gradYearMin} placeholder={String(facets?.grad_years.min ?? 1990)} /></label>
            <label className="fl">to<input className="field" name="to" type="number" defaultValue={f.gradYearMax} placeholder={String(facets?.grad_years.max ?? 2030)} /></label>
          </div>
          <label className="fl">Sort
            <select className="field" name="sort" defaultValue={f.sort ?? "relevance"}>
              <option value="relevance">Best match</option><option value="name">Name</option><option value="grad_year">Class year</option>
            </select>
          </label>
          <div className="row"><button className="btn">Show people</button>{filtered && <Link href="/people" className="btn quiet">Clear</Link>}</div>
        </form>
      </aside>

      <section>
        {requests.length > 0 && (
          <div className="panel wash" style={{ marginBottom: 22 }}>
            <h2 className="label" style={{ marginBottom: 4 }}>Connection requests</h2>
            {requests.map((r) => (
              <div key={r.requester} className="person">
                <Avatar p={r.profile} />
                <div className="who"><div className="nm"><Link href={`/people/${r.profile.id}`}>{r.profile.name}</Link></div><div className="sub">{[r.profile.headline, r.profile.company].filter(Boolean).join(" · ")}</div></div>
                <ConnectButton id={r.profile.id} status="pending_in" small />
              </div>
            ))}
          </div>
        )}

        {!filtered && suggestions.length > 0 && (
          <>
            <div className="page-head"><div><h1 className="h1">People to meet</h1><p className="muted">Picked for you, with the reason why.</p></div></div>
            <div style={{ marginBottom: 30 }}>
              {suggestions.map((p) => (
                <div key={p.id} className="person">
                  <Avatar p={p} size={44} />
                  <div className="who">
                    <div className="nm"><Name p={p} /> <KindTag kind={p.kind} /></div>
                    <div className="sub">{[roleLine(p), p.city && cityName(p.city)].filter(Boolean).join(" · ")}</div>
                    <div className="reason">{p.reasons.join(" · ")}</div>
                  </div>
                  <ConnectButton id={p.id} status={rel[p.id]} small />
                </div>
              ))}
            </div>
          </>
        )}

        <div className="page-head">
          <div>
            <h2 className={filtered ? "h1" : "h2"}>{filtered ? "Results" : "Directory"}</h2>
            <p className="muted sm num">{results.length === 40 ? "Showing the first 40" : `${results.length} ${results.length === 1 ? "person" : "people"}`}</p>
          </div>
        </div>
        {results.length ? results.map((p) => (
          <div key={p.id} className="person">
            <Avatar p={p} size={44} />
            <div className="who">
              <div className="nm"><Name p={p} /> <KindTag kind={p.kind} /></div>
              <div className="sub">{[roleLine(p), p.city && cityName(p.city)].filter(Boolean).join(" · ")}</div>
              {(p.shared_interests > 0 || p.open_to.length > 0) && (
                <div className="reason">{[p.shared_interests > 0 && `${p.shared_interests} shared interest${p.shared_interests === 1 ? "" : "s"}`, p.open_to.length > 0 && `Open to ${p.open_to.map((o) => OPEN_TO[o]?.toLowerCase() ?? o).join(", ")}`].filter(Boolean).join(" · ")}</div>
              )}
            </div>
            <ConnectButton id={p.id} status={rel[p.id]} small />
          </div>
        )) : <Empty title="No one matches those filters">Try fewer filters, or search by company or interest instead of name.</Empty>}
      </section>
    </main>
  );
}
