import { Clock, GraduationCap, MapPin, Search, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PillSelect } from "@/components/app/auto-submit";
import { ImportButton, NewEventButton } from "@/components/app/create";
import { EventCard, type EventCardData } from "@/components/app/event-card";
import { Empty, Faces } from "@/components/app/kit";
import { MiniMap } from "@/components/app/mini-map";
import type { EventProof } from "@/lib/models";
import { vocabulary } from "@/lib/queries/discovery";
import { groupNames, myEvents, recommendEvents, upcomingEvents } from "@/lib/queries/events";
import { getMe } from "@/lib/queries/people";
import { addDays, localYmd } from "@/lib/time";
import { clockTz, nextOfSeries, one, whenParts, type SearchParams } from "@/lib/ui";

export const metadata: Metadata = { title: "Events" };

type Card = EventCardData & { city: string | null; lat: number | null; lng: number | null; group_id: string | null; proof: EventProof | null; going: boolean };

const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default async function EventsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = one(sp.tab) ?? "";
  const q = one(sp.q);
  const tag = one(sp.tag);
  const [me, vocab, going] = await Promise.all([getMe(), vocabulary(), myEvents()]);
  const city = one(sp.city) ?? (sp.city === undefined ? (me?.city ?? "ATL") : undefined);
  const here = vocab.cities.find((c) => c.code === city);
  const tzHere = here?.tz ?? "America/New_York";
  const tz = (c: string | null) => vocab.cities.find((x) => x.code === c)?.tz ?? tzHere;
  const goingIds = new Map(going.map((g) => [g.event.id, g.status]));

  let cards: Card[];
  if (tab === "mine") {
    cards = going.map(({ event: e, status }) => ({ ...e, faces: [], proof: null, going: status === "going" }));
  } else if (tab === "foryou") {
    const recs = await recommendEvents(20);
    cards = recs.map((e) => ({ ...e, faces: e.proof?.preview ?? [], going: goingIds.get(e.id) === "going" }));
  } else {
    const list = nextOfSeries(await upcomingEvents({ q, city, tags: tag ? [tag] : undefined, limit: 40, radiusKm: city ? 80 : 20000 }));
    cards = list.map((e) => ({ ...e, faces: e.proof?.preview ?? [], going: goingIds.get(e.id) === "going" }));
  }
  const hosts = await groupNames(cards.map((c) => c.group_id));
  for (const c of cards) c.host = c.group_id ? hosts[c.group_id] : null;

  // Day buckets in the viewer's city: Today, Tomorrow, This week, Later.
  const today = localYmd(new Date(), tzHere);
  const bucket = (iso: string) => {
    const d = localYmd(new Date(iso), tzHere);
    if (d < today) return "Earlier";
    if (d === today) return "Today";
    if (d === addDays(today, 1)) return "Tomorrow";
    if (d < addDays(today, 7)) return "This Week";
    return "Later";
  };
  const groups: { label: string; items: Card[] }[] = [];
  for (const c of cards) {
    const label = bucket(c.starts_at);
    const g = groups.find((x) => x.label === label) ?? (groups.push({ label, items: [] }), groups[groups.length - 1]!);
    g.items.push(c);
  }
  const dayNote = (label: string, first: Card) => {
    const w = whenParts(first.starts_at, tzHere);
    const date = `${cap(w.mon)} ${w.day}`;
    return label === "Today" || label === "Tomorrow" ? `${cap(w.dow)}, ${date}` : label === "This Week" ? `Upcoming: ${date}` : `From ${date}`;
  };

  // "Yellow Jackets attending" across the events on screen.
  const faces = [...new Map(cards.flatMap((c) => c.proof?.preview ?? []).map((p) => [p.id, p])).values()];
  const totals = cards.reduce((t, c) => ({ alumni: t.alumni + (c.proof?.alumni_going ?? 0), students: t.students + (c.proof?.students_going ?? 0), going: t.going + c.going_count }), { alumni: 0, students: 0, going: 0 });
  const pts = cards.filter((c) => c.lat != null && c.lng != null && (!here || Math.abs(c.lat! - here.lat) < 0.6 && Math.abs(c.lng! - here.lon) < 0.6)).slice(0, 9);
  const center = here ? { lng: here.lon, lat: here.lat } : pts[0] ? { lng: pts[0].lng!, lat: pts[0].lat! } : { lng: -84.396, lat: 33.776 };

  const params = new URLSearchParams(Object.entries({ tab, q, tag, city: city ?? "" }).filter(([, v]) => v) as [string, string][]);
  const mapHref = here ? `/map?city=${here.code}` : "/map";

  return (
    <main className="page">
      <header className="events-head">
        <span className="pre">What’s happening in</span>
        <h1>{here?.name ?? "Everywhere"}</h1>
        <span className="clock"><Clock size={14} aria-hidden /> <span className="num">{clockTz(new Date().toISOString(), tzHere)}</span></span>
        <p>See who’s going before you commit. Then hop on. Import a calendar once and its events stay here, synced daily.</p>
      </header>

      <form className="events-filter" method="get" role="search" aria-label="Filter events">
        <label className="search-pill">
          <Search size={14} aria-hidden />
          <input name="q" defaultValue={q} placeholder="Search events, topics, hosts" aria-label="Search events" />
        </label>
        <div className="pills">
          <PillSelect name="tab" value={tab} label="Which events" options={[["", "All events"], ["foryou", "For you"], ["mine", `Your plans${going.length ? ` (${going.length})` : ""}`]]} />
          <PillSelect name="tag" value={tag ?? ""} label="Topic" options={[["", "Topic"], ...vocab.interests.map((i) => [i.slug, i.label] as [string, string])]} />
          <PillSelect name="city" value={city ?? ""} label="Location" options={[["", "Everywhere"], ...vocab.cities.map((c) => [c.code, c.name] as [string, string])]} />
        </div>
        <button type="submit" hidden>Search</button>
        <span className="grow" />
        {me && (
          <span className="row">
            <ImportButton cities={vocab.cities} myCity={me.city} />
            <NewEventButton cities={vocab.cities} myCity={me.city} myKind={me.kind} label="Submit Event" />
          </span>
        )}
      </form>

      <div className="events-layout">
        <section aria-label="Events by day">
          {groups.length ? (
            <div className="timeline">
              {groups.map((g) => (
                <section key={g.label} className="tl-group" aria-label={g.label}>
                  <h2 className="tl-day"><b>{g.label}</b> <span>{dayNote(g.label, g.items[0]!)}</span></h2>
                  {g.items.map((c) => <EventCard key={c.id} e={c} tz={tz(c.city)} going={c.going} />)}
                </section>
              ))}
            </div>
          ) : (
            <div className="card">
              {tab === "mine" ? <Empty title="No plans yet">Hop on something from <Link className="u" href="/events">All events</Link>.</Empty>
                : tab === "foryou" ? <Empty title="Nothing to recommend yet">Add interests and a city to your profile, or join a few groups.</Empty>
                : <Empty title={q || tag ? "No events match" : "Nothing on the calendar"}>{params.size > 1 ? <><Link className="u" href="/events?city=">Clear filters</Link>, host one, or import an event you’re already going to.</> : "Host one, or import an event you’re already going to."}</Empty>}
            </div>
          )}
        </section>

        <aside className="sticky" style={{ display: "grid", gap: 15 }}>
          <section className="card side-card" aria-labelledby="yj-h">
            <h2 id="yj-h" className="ttl"><UsersRound size={20} aria-hidden /> Yellow Jackets Attending</h2>
            {totals.going ? (
              <>
                <Faces faces={faces} total={totals.going} size="md" max={7} />
                <div className="stat-pill">
                  <span><GraduationCap size={15} aria-hidden /> <span className="num">{totals.alumni}</span> Alumni</span>
                  <span><GraduationCap size={15} aria-hidden /> <span className="num">{totals.students}</span> Students</span>
                </div>
              </>
            ) : <p className="sm muted">No RSVPs yet for these events.</p>}
          </section>
          <section className="card side-card" aria-labelledby="ac-h">
            <h2 id="ac-h" className="ttl"><MapPin size={20} aria-hidden /> Events Around Campus</h2>
            <MiniMap center={center} zoom={9} points={pts.map((c) => ({ lng: c.lng!, lat: c.lat! }))} href={mapHref} />
          </section>
        </aside>
      </div>
    </main>
  );
}
