"use client";

import { GeolocateControl, Map as MapGL, NavigationControl, setWorkerUrl, type GeoJSONSource, type Map as MLMap, type MapLayerMouseEvent } from "maplibre-gl";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { pinsIn } from "@/app/(app)/reads";
import type { CityStats, Pin } from "@/lib/models";
import { streetViewUrl } from "@/lib/geo";
import { whenLine } from "@/lib/ui";

// Turbopack cannot bundle the module worker, so it is copied to /public/maplibre by `npm run copy:map`.
if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const FONT = ["Noto Sans Bold"];
const COLOR: Record<Pin["kind"], string> = { event: "#1d7a4f", group: "#151515", opportunity: "#1f4fb4" };
const LABEL: Record<Pin["kind"], string> = { event: "Events", group: "Groups", opportunity: "Opportunities" };
const KINDS: Pin["kind"][] = ["event", "group", "opportunity"];
const CITY_ZOOM = 5;

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const cityFeatures = (cities: CityStats[]) =>
  fc(cities.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: { code: c.code, n: c.alumni + c.students, text: `${c.name} · ${c.alumni + c.students}` } })));
const href = (p: Pin) => (p.kind === "event" ? `/events/${p.id}` : p.kind === "group" ? `/groups/${p.id}` : `/posts/${p.id}`);
const sub = (p: Pin, cities: CityStats[]) => {
  const city = cities.find((c) => c.code === p.city);
  if (p.kind === "event") return [p.starts_at && whenLine(p.starts_at, city?.tz), `${p.count} going`].filter(Boolean).join(" · ");
  if (p.kind === "group") return `${p.count} members`;
  return city?.name ?? "";
};

export function MapView({ cities, home }: { cities: CityStats[]; home: { lon: number; lat: number } }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [kinds, setKinds] = useState<Pin["kind"][]>(KINDS);
  const [pins, setPins] = useState<Pin[]>([]);
  const [zoom, setZoom] = useState(9);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [sel, setSel] = useState<string | null>(null);
  const [sat, setSat] = useState(false);
  const [locErr, setLocErr] = useState<string | null>(null);
  const kindsRef = useRef(kinds);
  const citiesRef = useRef(cities);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const m = map.current;
    if (!m || m.getZoom() < CITY_ZOOM) return setPins([]);
    const b = m.getBounds();
    const n = ++seq.current;
    try {
      const r = await pinsIn({ minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() }, kindsRef.current);
      if (n !== seq.current) return;
      setPins(r);
      setState("ok");
    } catch {
      if (n === seq.current) setState("error");
    }
  }, []);

  useEffect(() => {
    if (!el.current) return;
    const m = new MapGL({ container: el.current, style: STYLE, center: [home.lon, home.lat], zoom: 9, attributionControl: { compact: true } });
    map.current = m;
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    const geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 14 }, showAccuracyCircle: false });
    geo.on("error", (e) => setLocErr(e.code === 1 ? "Location is blocked. Allow it in your browser to centre the map on you." : "Couldn’t find your location."));
    geo.on("geolocate", () => setLocErr(null));
    m.addControl(geo, "top-right");
    let t: ReturnType<typeof setTimeout>;
    m.on("moveend", () => { clearTimeout(t); t = setTimeout(load, 180); });
    m.on("zoom", () => setZoom(m.getZoom()));
    m.on("load", () => {
      m.addSource("cities", { type: "geojson", data: cityFeatures(citiesRef.current) });
      m.addSource("pins", { type: "geojson", data: fc([]) });
      m.addSource("sat", { type: "raster", tileSize: 256, maxzoom: 19, tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], attribution: "Imagery © Esri" });
      // Satellite sits under the labels so street names stay readable.
      const firstLabel = m.getStyle().layers.find((l) => l.type === "symbol")?.id;
      m.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } }, firstLabel);
      m.addLayer({ id: "city", type: "circle", source: "cities", maxzoom: CITY_ZOOM, paint: { "circle-color": "#EAAA00", "circle-stroke-color": "#151515", "circle-stroke-width": 2, "circle-radius": ["+", 6, ["*", 0.5, ["sqrt", ["get", "n"]]]] } });
      m.addLayer({ id: "city-label", type: "symbol", source: "cities", maxzoom: CITY_ZOOM, layout: { "text-field": ["get", "text"], "text-font": FONT, "text-size": 12, "text-offset": [0, 1.8], "text-anchor": "top" }, paint: { "text-color": "#151515", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
      m.addLayer({ id: "pin", type: "circle", source: "pins", minzoom: CITY_ZOOM, paint: { "circle-radius": ["case", ["get", "sel"], 11, 7], "circle-color": ["get", "color"], "circle-stroke-color": ["case", ["get", "sel"], "#EAAA00", "#fff"], "circle-stroke-width": ["case", ["get", "sel"], 4, 2] } });
      m.addLayer({ id: "pin-label", type: "symbol", source: "pins", minzoom: 11, layout: { "text-field": ["get", "title"], "text-font": FONT, "text-size": 11, "text-offset": [0, 1.3], "text-anchor": "top", "text-max-width": 9 }, paint: { "text-color": "#151515", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
      m.on("click", "city", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f?.geometry.type === "Point") m.flyTo({ center: f.geometry.coordinates as [number, number], zoom: 10, duration: 900 });
      });
      m.on("click", "pin", (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (id) {
          setSel(id);
          document.getElementById(`pin-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      });
      for (const l of ["city", "pin"]) {
        m.on("mouseenter", l, () => { m.getCanvas().style.cursor = "pointer"; });
        m.on("mouseleave", l, () => { m.getCanvas().style.cursor = ""; });
      }
      load();
    });
    m.on("error", (e) => { if (/style|source/i.test(String(e.error?.message))) setState("error"); });
    return () => { clearTimeout(t); m.remove(); map.current = null; };
  }, [home.lat, home.lon, load]);

  // Every router.refresh() sends a new cities array; update the layer in place so the view keeps its position.
  useEffect(() => {
    citiesRef.current = cities;
    (map.current?.getSource("cities") as GeoJSONSource | undefined)?.setData(cityFeatures(cities));
  }, [cities]);

  useEffect(() => {
    kindsRef.current = kinds;
    load();
  }, [kinds, load]);

  useEffect(() => {
    const src = map.current?.getSource("pins") as GeoJSONSource | undefined;
    src?.setData(fc(pins.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] }, properties: { id: p.id, title: p.title, color: COLOR[p.kind], sel: p.id === sel } }))));
  }, [pins, sel]);

  useEffect(() => {
    const m = map.current;
    if (m?.getLayer("sat")) m.setLayoutProperty("sat", "visibility", sat ? "visible" : "none");
  }, [sat, state]);

  const focus = (p: Pin) => {
    setSel(p.id);
    map.current?.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), 12), duration: 600 });
  };
  const toggle = (k: Pin["kind"]) => setKinds((l) => (l.includes(k) ? (l.length > 1 ? l.filter((x) => x !== k) : l) : [...l, k]));
  const zoomedOut = zoom < CITY_ZOOM;

  return (
    <main className="page">
      <div className="map-wrap">
      <div ref={el} className="map" role="region" aria-label="Map of events, groups and opportunities" />
      <aside className="map-side">
        <div className="chips" role="group" aria-label="Show on map">
          {KINDS.map((k) => (
            <button key={k} type="button" className={`chip ${kinds.includes(k) ? "on" : ""}`} aria-pressed={kinds.includes(k)} onClick={() => toggle(k)}>
              <span className="dot" style={{ background: COLOR[k] }} aria-hidden /> {LABEL[k]}
            </button>
          ))}
          <button type="button" className={`chip ${sat ? "on" : ""}`} aria-pressed={sat} onClick={() => setSat((v) => !v)}>Satellite</button>
        </div>
        {locErr && <p className="alert sm" style={{ marginTop: 10 }}>{locErr}</p>}
        {zoomedOut ? (
          <>
            <p className="sm muted" style={{ margin: "14px 0 6px" }}>Pick a city to see what’s happening there.</p>
            {cities.map((c) => (
              <button key={c.code} type="button" className="list-link" style={{ width: "100%", textAlign: "left" }} onClick={() => map.current?.flyTo({ center: [c.lon, c.lat], zoom: 10, duration: 900 })}>
                <span>{c.name}</span>
                <span className="muted xs num">{c.alumni} alumni · {c.upcoming_events} events</span>
              </button>
            ))}
          </>
        ) : state === "error" ? (
          <p className="alert sm" style={{ marginTop: 14 }}>Couldn’t load the map data. Move the map to try again.</p>
        ) : (
          <>
            <p className="sm muted num" style={{ margin: "14px 0 6px" }}>{state === "loading" ? "Loading…" : `${pins.length} in view`}</p>
            {pins.map((p) => (
              <div key={`${p.kind}-${p.id}`} id={`pin-${p.id}`} className={`map-row ${sel === p.id ? "on" : ""}`}>
                <button type="button" className="map-row-b" onClick={() => focus(p)} aria-label={`Show ${p.title} on the map`}>
                  <span className="dot" style={{ background: COLOR[p.kind] }} aria-hidden />
                </button>
                <div style={{ minWidth: 0 }}>
                  <Link href={href(p)} className="nm">{p.title}</Link>
                  <div className="xs muted">{sub(p, cities)}</div>
                  {sel === p.id && (
                    <a className="xs" href={streetViewUrl(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">Street View ↗</a>
                  )}
                </div>
              </div>
            ))}
            {state === "ok" && !pins.length && <p className="sm muted">Nothing here yet. Zoom out, or host the first event.</p>}
          </>
        )}
      </aside>
      </div>
    </main>
  );
}
