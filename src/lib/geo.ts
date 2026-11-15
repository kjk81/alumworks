import type { City } from "./types";

const rad = (d: number) => (d * Math.PI) / 180;

export function miles(a: Pick<City, "lon" | "lat">, b: Pick<City, "lon" | "lat">) {
  const x =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(3959 * 2 * Math.asin(Math.sqrt(x)));
}

export function distText(d: number) {
  return d < 30 ? "Nearby" : `${d.toLocaleString()} mi`;
}

/** Opens Google Street View at a point. Uses the public pano deep link, so no API key is needed. */
export const streetViewUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;

export function nearestCity<T extends Pick<City, "lon" | "lat">>(from: Pick<City, "lon" | "lat">, cities: T[]) {
  let best: T | undefined;
  let d = Infinity;
  for (const c of cities) {
    const m = miles(from, c);
    if (m < d) { d = m; best = c; }
  }
  return best ? { city: best, miles: d } : null;
}

export const fmt =(n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n));
