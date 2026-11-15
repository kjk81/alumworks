import type { Metadata } from "next";
import Link from "next/link";
import { ImportButton, NewEventButton } from "@/components/app/create";
import { Empty, EventLine, proofLine, Seats } from "@/components/app/kit";
import { vocabulary } from "@/lib/queries/discovery";
import { myEvents, recommendEvents, upcomingEvents } from "@/lib/queries/events";
import { getMe } from "@/lib/queries/people";
import { nextOfSeries, one, type SearchParams } from "@/lib/ui";

export const metadata: Metadata = { title: "Events" };

/** The proof line minus its leading "N going", which the row already shows. */
function ProofExtra({ line }: { line: string }) {
  const rest = line.split(" · ").slice(1).join(" · ");
  return rest ? <div className="reason">{rest}</div> : null;
}

const TABS = [["", "Coming up"], ["foryou", "For you"], ["mine", "Your plans"]] as const;

export default async function EventsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = one(sp.tab) ?? "";
  const q = one(sp.q);
  const city = one(sp.city);
  const [me, vocab, going] = await Promise.all([getMe(), vocabulary(), myEvents()]);
  const tz = (c: string | null) => vocab.cities.find((x) => x.code === c)?.tz;
  const goingIds = new Map(going.map((g) => [g.event.id, g.status]));
  const href = (t: string) => (t ? `/events?tab=${t}` : "/events");

  let body: React.ReactNode;
  if (tab === "mine") {
    body = going.length
      ? going.map(({ event: e, status }) => <EventLine key={e.id} e={e} tz={tz(e.city)} mine sub={<div className="reason">{status === "going" ? "You’re going" : "Maybe"}</div>} />)
      : <Empty title="No plans yet">Hop on something from <Link className="u" href="/events">Coming up</Link>.</Empty>;
  } else if (tab === "foryou") {
    const recs = await recommendEvents(20);
    body = recs.length
      ? recs.map((e) => (
          <EventLine key={e.id} e={e} tz={tz(e.city)} mine={goingIds.has(e.id)} sub={<div className="reason">{e.reasons.join(" · ")}</div>}>
            <Seats faces={e.proof?.preview} count={e.going_count} me={goingIds.get(e.id) === "going"} max={4} />
          </EventLine>
        ))
      : <Empty title="Nothing to recommend yet">Add interests and a city to your profile, or join a few groups.</Empty>;
  } else {
    const list = nextOfSeries(await upcomingEvents({ q, city, limit: 60, radiusKm: city ? 80 : 20000 }));
    body = list.length
      ? list.map((e) => (
          <EventLine key={e.id} e={e} tz={tz(e.city)} mine={goingIds.has(e.id)} sub={<ProofExtra line={proofLine(e.proof, e.going_count)} />}>
            <Seats faces={e.proof?.preview} count={e.going_count} me={goingIds.get(e.id) === "going"} max={4} />
          </EventLine>
        ))
      : <Empty title={q || city ? "No events match" : "Nothing on the calendar"}>Host one, or import an event you’re already going to.</Empty>;
  }

  return (
    <main className="page cols-2">
      <section>
        <div className="page-head">
          <div><h1 className="h1">Events</h1><p className="muted">See who’s going before you commit. Then hop on.</p></div>
          {me && (
            <div className="row">
              <ImportButton cities={vocab.cities} myCity={me.city} />
              <NewEventButton cities={vocab.cities} myCity={me.city} myKind={me.kind} />
            </div>
          )}
        </div>
        <nav className="tabs" aria-label="Which events">
          {TABS.map(([t, l]) => <Link key={t} href={href(t)} aria-current={tab === t ? "page" : undefined}>{l}{t === "mine" && going.length ? ` · ${going.length}` : ""}</Link>)}
        </nav>
        {body}
      </section>
      <aside className="sticky">
        {!tab && (
          <form className="panel form" method="get" aria-label="Search events">
            <label className="fl">Search<input className="field" name="q" defaultValue={q} placeholder="Run club, career fair…" /></label>
            <label className="fl">City
              <select className="field" name="city" defaultValue={city ?? ""}>
                <option value="">Everywhere</option>
                {vocab.cities.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </label>
            <button className="btn">Search</button>
          </form>
        )}
        <div className="panel">
          <h2 className="h3">Got a calendar already?</h2>
          <p className="sm" style={{ marginTop: 6 }}>Import a Luma or Google calendar once and its events stay synced daily. Import a single link and you’re marked going.</p>
        </div>
      </aside>
    </main>
  );
}
