import { List, MapPin, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ConnectButton } from "@/components/app/controls";
import { Avatar, Empty, roleLine, yearMajor } from "@/components/app/kit";
import type { PersonHit, Suggestion } from "@/lib/models";
import { vocabulary } from "@/lib/queries/discovery";
import { connectionRequests, directoryFacets, getMe, peopleFilters, searchPeople, suggestPeople, type PeopleFilters } from "@/lib/queries/people";
import { myEvents } from "@/lib/queries/events";
import { myGroups } from "@/lib/queries/groups";
import { many, one, placeName, slashDate, type SearchParams } from "@/lib/ui";
import { OPEN_TO, unslug, type ProfileKind } from "@/lib/vocab";
import { PeopleMap, type CityPeople } from "./people-map";
import { SendToAll } from "./send-all";

export const metadata: Metadata = { title: "People" };

type Req = { requester: string; profile: { id: string; name: string; headline: string; company: string; avatar_url: string | null; kind: string; grad_year: number | null; major: string } };
type Card = (PersonHit | Suggestion) & { reasons?: string[] };

const MULTI = ["major", "interest", "city"] as const;

function ChipCloud({ title, items, param, on, href, limit = 14 }: { title: string; items: { value: string; label: string }[]; param: string; on: string[]; href: (k: string, v: string) => string; limit?: number }) {
  if (!items.length) return null;
  const chip = (i: { value: string; label: string }) => (
    <Link key={i.value} href={href(param, i.value)} className={`tag ${on.includes(i.value) ? "on" : ""}`} aria-pressed={on.includes(i.value)} scroll={false}>{i.label}</Link>
  );
  const shown = items.filter((i, n) => n < limit || on.includes(i.value));
  const rest = items.filter((i) => !shown.includes(i));
  return (
    <section aria-label={title}>
      <h2 className="card-h">{title}</h2>
      <div className="tags" style={{ marginTop: 8 }}>{shown.map(chip)}</div>
      {rest.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary className="xs muted" style={{ cursor: "pointer" }}>{rest.length} more</summary>
          <div className="tags" style={{ marginTop: 6 }}>{rest.map(chip)}</div>
        </details>
      )}
    </section>
  );
}

export default async function PeoplePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view = one(sp.view) === "map" ? "map" : "list";
  const kind = one(sp.kind) as ProfileKind | undefined;
  const f: PeopleFilters = { ...peopleFilters(sp), limit: view === "map" ? 200 : 60 };
  const filtered = Object.entries(f).some(([k, v]) => k !== "limit" && k !== "sort" && v !== undefined && !(Array.isArray(v) && !v.length));
  const [me, hits, facets, vocab, suggestions, requests, going, groups] = await Promise.all([
    getMe(),
    searchPeople(f),
    directoryFacets(),
    vocabulary(),
    filtered || view === "map" ? Promise.resolve([] as Suggestion[]) : suggestPeople(kind ? [kind] : undefined, 6),
    connectionRequests() as Promise<unknown> as Promise<Req[]>,
    myEvents(),
    myGroups(),
  ]);
  const city = (c: string) => vocab.cities.find((x) => x.code === c);
  const collegeName = (c: string) => vocab.colleges.find((x) => x.code === c)?.name ?? c;
  const interestName = (s: string) => vocab.interests.find((x) => x.slug === s)?.label ?? unslug(s);
  const pendingIn = new Set(requests.map((r) => r.requester));
  const picked = new Set(suggestions.map((s) => s.id));
  const results = hits.filter((h) => h.id !== me?.id && !pendingIn.has(h.id));
  const cards: Card[] = [...suggestions.filter((s) => !pendingIn.has(s.id)), ...results.filter((r) => !picked.has(r.id))];

  // URLs that keep every other filter and flip one value.
  const build = (patch: Record<string, string[] | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) for (const x of [v ?? []].flat()) if (x) p.append(k, x);
    const s = p.toString();
    return `/people${s ? `?${s}` : ""}`;
  };
  const toggle = (k: string, v: string) => {
    const cur = many(sp[k]) ?? [];
    return build({ [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const hidden = Object.entries(sp).flatMap(([k, v]) => (k === "q" ? [] : [v ?? []].flat().map((x, i) => <input key={`${k}${i}`} type="hidden" name={k} value={x} />)));
  const keep = Object.entries(sp).filter(([k]) => MULTI.includes(k as (typeof MULTI)[number]) || k === "q" || k === "view");

  const byCity = new Map<string, CityPeople>();
  if (view === "map") {
    for (const p of results) {
      const c = p.city ? city(p.city) : undefined;
      if (!c) continue;
      const row = byCity.get(c.code) ?? { code: c.code, name: c.name, lon: c.lon, lat: c.lat, people: [], total: 0 };
      row.people.push({ id: p.id, name: p.name });
      row.total++;
      byCity.set(c.code, row);
    }
  }
  const cityList = [...byCity.values()].sort((a, b) => b.total - a.total);

  // "Send to all": what you can invite people to, and the filters in words.
  const tzOf = (c: string | null) => vocab.cities.find((x) => x.code === c)?.tz;
  const inviteEvents = going
    .filter(({ event: e, status }) => status === "going" && !e.cancelled_at && new Date(e.starts_at) > new Date())
    .map(({ event: e }) => ({ id: e.id, label: `${e.title} · ${slashDate(e.starts_at, tzOf(e.city))}` }));
  const inviteGroups = groups.map(({ group: g }) => ({ id: g.id, label: g.name })).sort((a, b) => a.label.localeCompare(b.label));
  const said = [
    kind && (kind === "alumni" ? "Alumni" : "Students"),
    ...(f.majors ?? []),
    ...(f.interests ?? []).map(interestName),
    ...(f.cities ?? []).map((c) => city(c)?.name ?? c),
    ...(f.companies ?? []), ...(f.colleges ?? []).map(collegeName),
    f.job && `“${f.job}”`, f.q && `“${f.q}”`,
    ...(f.openTo ?? []).map((o) => `Open to ${OPEN_TO[o as keyof typeof OPEN_TO] ?? o}`.toLowerCase().replace(/^open/, "Open")),
    (f.gradYearMin || f.gradYearMax) && `Class ${f.gradYearMin ?? "…"}–${f.gradYearMax ?? "…"}`,
  ].filter(Boolean) as string[];
  const summary = said.length ? `Everyone matching ${said.join(" · ")}` : "Everyone in the Directory";
  const filterHref = Object.fromEntries(cityList.map((c) => [c.code, build({ city: [c.code], view: undefined })]));

  return (
    <main className="page cols-filter">
      <aside className="sticky" style={{ display: "grid", gap: 10 }}>
        <form method="get" role="search" aria-label="Search people">
          {hidden}
          <label className="search-pill">
            <Search size={18} aria-hidden />
            <input name="q" defaultValue={f.q} placeholder="Search or filter" aria-label="Search people" />
          </label>
        </form>
        <div className="card filter-card">
          <ChipCloud title="Majors" param="major" on={f.majors ?? []} href={toggle} items={(facets?.majors ?? []).map((m) => ({ value: m.name, label: m.name }))} />
          <ChipCloud title="Interests" param="interest" on={f.interests ?? []} href={toggle} limit={16} items={(facets?.interests ?? []).map((i) => ({ value: i.slug, label: interestName(i.slug) }))} />
          <ChipCloud title="Location" param="city" on={f.cities ?? []} href={toggle} items={(facets?.cities ?? []).map((c) => ({ value: c.code, label: city(c.code) ? placeName(city(c.code)!) : c.code }))} />
          <details className="acc" open={!!(kind || f.companies || f.colleges || f.job || f.openTo || f.gradYearMin || f.gradYearMax)}>
            <summary style={{ fontFamily: "var(--display)", fontSize: 18, color: "var(--text-3)" }}>More filters</summary>
            <form className="form" method="get" aria-label="More filters" style={{ gap: 10, paddingBottom: 6 }}>
              {keep.flatMap(([k, v]) => [v ?? []].flat().map((x, i) => <input key={`${k}${i}`} type="hidden" name={k} value={x} />))}
              <div className="chips" role="radiogroup" aria-label="Who">
                {[["", "Everyone"], ["alumni", "Alumni"], ["student", "Students"]].map(([v, l]) => (
                  <label key={v} className="chip radio">
                    <input type="radio" name="kind" value={v} defaultChecked={(kind ?? "") === v} className="sr-only" /> {l}
                    {facets && v && <span className="num xs" style={{ opacity: 0.7 }}>{facets.kinds[v] ?? 0}</span>}
                  </label>
                ))}
              </div>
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
              <button className="btn">Apply</button>
            </form>
          </details>
          {filtered && <Link href={view === "map" ? "/people?view=map" : "/people"} className="btn quiet sm" style={{ justifySelf: "start" }}>Clear all filters</Link>}
        </div>
      </aside>

      <section aria-labelledby="net-h">
        {requests.length > 0 && view === "list" && (
          <div className="card" style={{ marginBottom: 22 }}>
            <h2 className="card-h">Connection requests</h2>
            {requests.map((r) => (
              <div key={r.requester} className="person">
                <Avatar p={r.profile} size={30} />
                <div className="who"><div className="nm"><Link href={`/people/${r.profile.id}`}>{r.profile.name}</Link> <span className="yr">{yearMajor(r.profile)}</span></div><div className="sub">{[r.profile.headline, r.profile.company].filter(Boolean).join(" · ")}</div></div>
                <ConnectButton id={r.profile.id} status="pending_in" small />
              </div>
            ))}
          </div>
        )}

        <div className="page-head" style={{ alignItems: "center", marginBottom: 12 }}>
          <div className="row" style={{ alignItems: "baseline" }}>
            <h1 id="net-h" className="h2" style={{ fontWeight: 600, color: "#000" }}>The Directory</h1>
            <span className="sm muted num">{results.length >= (f.limit ?? 60) ? `First ${results.length}` : `${results.length} ${results.length === 1 ? "person" : "people"}`}</span>
          </div>
          <span className="grow" />
          {me && (
            <SendToAll params={sp} summary={summary} shown={results.length} events={inviteEvents} groups={inviteGroups} canMessage={me.kind !== "student"} />
          )}
          <nav className="view-toggle" aria-label="View">
            <Link href={build({ view: undefined })} aria-current={view === "list" ? "page" : undefined} aria-label="List view"><List size={18} /></Link>
            <Link href={build({ view: ["map"] })} aria-current={view === "map" ? "page" : undefined} aria-label="Map view"><MapPin size={17} /></Link>
          </nav>
        </div>

        {view === "map" ? (
          <div className="people-map">
            <PeopleMap cities={cityList} filterHref={filterHref} />
            {!cityList.length && <p className="card sm" style={{ position: "absolute", left: 16, top: 16 }}>No one with a city matches these filters.</p>}
          </div>
        ) : cards.length ? (
          <div className="pgrid">
            {cards.map((p) => (
              <Link key={p.id} href={`/people/${p.id}`} className="pcard">
                <span className="hd">
                  <Avatar p={p} size={22} />
                  <span className="ell">{p.name}</span>
                  <span className="yr num">{yearMajor(p)}</span>
                </span>
                <span className="bio">{p.headline || roleLine(p) || (p.city ? `Based in ${city(p.city)?.name ?? p.city}` : "")}</span>
                {p.reasons?.length ? <span className="reason">{p.reasons.slice(0, 2).join(" · ")}</span> : null}
                {p.interests.length > 0 && <span className="tags">{p.interests.slice(0, 4).map((t) => <span key={t} className="tag">{interestName(t)}</span>)}</span>}
              </Link>
            ))}
          </div>
        ) : (
          <div className="card"><Empty title="No one matches those filters">Try fewer filters, or search by company or interest instead of name.</Empty></div>
        )}
      </section>
    </main>
  );
}
