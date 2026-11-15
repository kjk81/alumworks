import type { Metadata } from "next";
import type { EventCardData } from "@/components/app/event-card";
import { cityStats } from "@/lib/queries/discovery";
import { groupNames, myEvents, upcomingEvents } from "@/lib/queries/events";
import { getMe } from "@/lib/queries/people";
import { nextOfSeries, one, type SearchParams } from "@/lib/ui";
import { MapView } from "./map-view";

export const metadata: Metadata = { title: "Map" };

export default async function MapPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const [me, cities, going] = await Promise.all([getMe(), cityStats(), myEvents()]);
  const home = cities.find((c) => c.code === (one(sp.city) ?? me?.city)) ?? cities.find((c) => c.code === "ATL");
  const center = home ? { lon: home.lon, lat: home.lat } : { lon: -84.39, lat: 33.77 };
  // Full cards for upcoming events anywhere; pins in view are matched to these by id.
  const events = nextOfSeries(await upcomingEvents({ limit: 200, radiusKm: 20000 }));
  const hosts = await groupNames(events.map((e) => e.group_id));
  const details: Record<string, EventCardData & { city: string | null }> = Object.fromEntries(
    events.map((e) => [e.id, { ...e, faces: e.proof?.preview ?? [], host: e.group_id ? hosts[e.group_id] : null }]),
  );
  return (
    <MapView
      cities={cities}
      home={center}
      cityName={home?.name ?? "your area"}
      details={details}
      goingIds={going.filter((g) => g.status === "going").map((g) => g.event.id)}
    />
  );
}
