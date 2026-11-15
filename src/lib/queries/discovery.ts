import "server-only";
import { check, read } from "@/lib/server/action";
import type { BadgeRow, CityRow, CityStats, CollegeRow, InterestRow, Pin, SearchHit } from "@/lib/models";
import { CITIES, COLLEGES, INTERESTS } from "@/lib/seed";

/** Search by words across people, groups, upcoming events and posts. */
export function searchAll(q: string, types?: SearchHit["type"][], limit = 20) {
  return read(
    async (sb) => check(await sb.rpc("search_all", { p_q: q, p_types: types ?? null, p_lim: limit })) as SearchHit[],
    [] as SearchHit[],
  );
}

export type Bbox = { minLat: number; minLng: number; maxLat: number; maxLng: number };

/** Search by map: event, group and opportunity pins inside the viewport. */
export function mapPins(
  box: Bbox,
  opts: { kinds?: Pin["kind"][]; from?: string; to?: string; tags?: string[]; q?: string; limit?: number } = {},
) {
  return read(
    async (sb) =>
      check(
        await sb.rpc("map_pins", {
          p_min_lat: box.minLat, p_min_lng: box.minLng, p_max_lat: box.maxLat, p_max_lng: box.maxLng,
          p_kinds: opts.kinds ?? ["event", "group"], ...(opts.from && { p_from: opts.from }), ...(opts.to && { p_to: opts.to }),
          p_tags: opts.tags ?? null, p_q: opts.q ?? null, p_lim: opts.limit ?? 500,
        }),
      ) as Pin[],
    [] as Pin[],
  );
}

/** Alumni/student clusters per city, with upcoming event and group counts. */
export function cityStats() {
  return read(async (sb) => check(await sb.from("city_stats").select("*")) as CityStats[], [] as CityStats[]);
}

export type Vocabulary = { cities: CityRow[]; colleges: CollegeRow[]; interests: InterestRow[]; badges: BadgeRow[] };

/** Lookup tables for forms and filters. */
export function vocabulary() {
  return read<Vocabulary>(
    async (sb) => {
      const [cities, colleges, interests, badges] = await Promise.all([
        sb.from("cities").select("code,name,lon,lat,tz").order("name").returns<CityRow[]>(),
        sb.from("colleges").select("*").order("name").returns<CollegeRow[]>(),
        sb.from("interests").select("*").order("label").returns<InterestRow[]>(),
        sb.from("badges").select("*").returns<BadgeRow[]>(),
      ]);
      return { cities: check(cities) ?? [], colleges: check(colleges) ?? [], interests: check(interests) ?? [], badges: check(badges) ?? [] };
    },
    { cities: CITIES.map(({ code, name, lon, lat, tz }) => ({ code, name, lon, lat, tz })), colleges: COLLEGES, interests: INTERESTS, badges: [] },
  );
}
