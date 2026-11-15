import type { Metadata } from "next";
import { cityStats } from "@/lib/queries/discovery";
import { getMe } from "@/lib/queries/people";
import { MapView } from "./map-view";

export const metadata: Metadata = { title: "Map" };

export default async function MapPage() {
  const [me, cities] = await Promise.all([getMe(), cityStats()]);
  const home = cities.find((c) => c.code === me?.city) ?? cities.find((c) => c.code === "ATL") ?? { lon: -84.39, lat: 33.77 };
  return <MapView cities={cities} home={{ lon: home.lon, lat: home.lat }} />;
}
