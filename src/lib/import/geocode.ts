import "server-only";
import type { Admin } from "@/lib/server/admin";

type Point = { lat: number; lng: number };

/**
 * Address -> coordinates via OpenStreetMap Nominatim, cached in public.geocode_cache (misses are cached too).
 * Nominatim allows ~1 request/second, so callers geocode sequentially; `budget` caps network lookups per run.
 */
export async function geocode(admin: Admin, query: string, budget?: { n: number }): Promise<Point | null> {
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  if (q.length < 4 || /^(online|virtual|zoom|tbd|tba)\b/.test(q) || /^https?:/.test(q)) return null;

  const { data: hit } = await admin.from("geocode_cache").select("lat,lng").eq("query", q).maybeSingle();
  if (hit) return hit.lat == null ? null : { lat: hit.lat, lng: hit.lng };
  if (budget) {
    if (budget.n <= 0) return null;
    budget.n--;
  }

  let point: Point | null = null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { "user-agent": process.env.GEOCODER_USER_AGENT ?? "SwarmAlumni/1.0 (event import)" },
      signal: AbortSignal.timeout(8_000),
    });
    await new Promise((r) => setTimeout(r, 1100));
    if (!res.ok) return null; // rate limited or down: transient, don't cache
    const [first] = (await res.json()) as { lat: string; lon: string }[];
    const [lat, lng] = [Number(first?.lat), Number(first?.lon)];
    if (first && first.lat !== "" && first.lon !== "" && Number.isFinite(lat) && Number.isFinite(lng)) point = { lat, lng };
  } catch {
    return null; // transient: don't cache
  }
  await admin.from("geocode_cache").upsert({ query: q, lat: point?.lat ?? null, lng: point?.lng ?? null });
  return point;
}
