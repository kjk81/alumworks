"use client";

import { GeolocateControl, Map as MapGL, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource, type Map as MLMap, type MapLayerMouseEvent } from "maplibre-gl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { pinsIn } from "@/app/(app)/reads";
import { EventCard, type EventCardData } from "@/components/app/event-card";
import type { CityStats, Pin } from "@/lib/models";
import { streetViewUrl } from "@/lib/geo";
import { MAP_STYLE, tintMap } from "@/lib/map-style";
import { whenLine } from "@/lib/ui";

// Turbopack cannot bundle the module worker, so it is copied to /public/maplibre by `npm run copy:map`.
if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const FONT = ["Noto Sans Bold"];
const LABEL: Record<Pin["kind"], string> = { event: "Events", group: "Groups", opportunity: "Opportunities" };
const KINDS: Pin["kind"][] = ["event", "group", "opportunity"];
const CITY_ZOOM = 5;
const MAX_MARKERS = 60;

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

type Props = {
  cities: CityStats[];
  home: { lon: number; lat: number };
  cityName: string;
  details: Record<string, EventCardData & { city: string | null }>;
  goingIds: string[];
};

export function MapView({ cities, home, cityName, details, goingIds }: Props) {
  const router = useRouter();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const [kinds, setKinds] = useState<Pin["kind"][]>(["event"]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [zoom, setZoom] = useState(10);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [sel, setSel] = useState<string | null>(null);
  const [sat, setSat] = useState(false);
  const [locErr, setLocErr] = useState<string | null>(null);
  const [near, setNear] = useState(cityName);
  const kindsRef = useRef(kinds);
  const citiesRef = useRef(cities);
  const seq = useRef(0);
  const going = new Set(goingIds);

  const load = useCallback(async () => {
    const m = map.current;
    if (!m) return;
    const c = m.getCenter();
    const closest = [...citiesRef.current].sort((a, b) => Math.hypot(a.lon - c.lng, a.lat - c.lat) - Math.hypot(b.lon - c.lng, b.lat - c.lat))[0];
    if (closest && Math.hypot(closest.lon - c.lng, closest.lat - c.lat) < 1.5) setNear(closest.name);
    if (m.getZoom() < CITY_ZOOM) return setPins([]);
    const b = m.getBounds();
    const n = ++seq.current;
    try {
      const r = await pinsIn({ minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() }, kindsRef.current);
      if (n !== seq.current) return;
      setPins(r.sort((x, y) => (x.starts_at ?? "~").localeCompare(y.starts_at ?? "~")));
      setState("ok");
    } catch {
      if (n === seq.current) setState("error");
    }
  }, []);

  useEffect(() => {
    if (!el.current) return;
    const m = new MapGL({ container: el.current, style: MAP_STYLE, center: [home.lon, home.lat], zoom: 10, attributionControl: { compact: true } });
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
      tintMap(m);
      m.addSource("cities", { type: "geojson", data: cityFeatures(citiesRef.current) });
      m.addSource("sat", { type: "raster", tileSize: 256, maxzoom: 19, tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], attribution: "Imagery © Esri" });
      // Satellite sits under the labels so street names stay readable.
      const firstLabel = m.getStyle().layers.find((l) => l.type === "symbol")?.id;
      m.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } }, firstLabel);
      m.addLayer({ id: "city", type: "circle", source: "cities", maxzoom: CITY_ZOOM, paint: { "circle-color": "#789FFE", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3, "circle-radius": ["+", 6, ["*", 0.5, ["sqrt", ["get", "n"]]]] } });
      m.addLayer({ id: "city-label", type: "symbol", source: "cities", maxzoom: CITY_ZOOM, layout: { "text-field": ["get", "text"], "text-font": FONT, "text-size": 12, "text-offset": [0, 1.8], "text-anchor": "top" }, paint: { "text-color": "#29243A", "text-halo-color": "#fff", "text-halo-width": 1.5 } });
      m.on("click", "city", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f?.geometry.type === "Point") m.flyTo({ center: f.geometry.coordinates as [number, number], zoom: 12, duration: 900 });
      });
      m.on("mouseenter", "city", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "city", () => { m.getCanvas().style.cursor = ""; });
      load();
    });
    m.on("error", (e) => { if (/style|source/i.test(String(e.error?.message))) setState("error"); });
    return () => { clearTimeout(t); markers.current.forEach((k) => k.remove()); m.remove(); map.current = null; };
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

  // Numbered markers match the numbers on the list cards.
  useEffect(() => {
    const m = map.current;
    markers.current.forEach((k) => k.remove());
    markers.current = [];
    if (!m) return;
    pins.slice(0, MAX_MARKERS).forEach((p, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `mk ${p.kind !== "event" ? p.kind : ""} ${sel === p.id ? "sel" : ""}`;
      b.textContent = String(i + 1);
      b.setAttribute("aria-label", `${i + 1}. ${p.title}`);
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        setSel(p.id);
        document.getElementById(`pin-${p.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
      markers.current.push(new Marker({ element: b, anchor: "bottom", offset: [0, -6] }).setLngLat([p.lng, p.lat]).addTo(m));
    });
  }, [pins, sel]);

  useEffect(() => {
    const m = map.current;
    if (m?.getLayer("sat")) m.setLayoutProperty("sat", "visibility", sat ? "visible" : "none");
  }, [sat, state]);

  const focus = (p: Pin) => {
    setSel(p.id);
    map.current?.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), 14), duration: 600 });
  };
  const toggle = (k: Pin["kind"]) => setKinds((l) => (l.includes(k) ? (l.length > 1 ? l.filter((x) => x !== k) : l) : [...l, k]));
  const zoomedOut = zoom < CITY_ZOOM;
  const onlyEvents = kinds.length === 1 && kinds[0] === "event";
  const back = () => (window.history.length > 1 ? router.back() : router.push("/events"));

  return (
    <main className="page">
      <div className="map-wrap">
        <aside className="map-side" aria-labelledby="map-h">
          <button type="button" className="back link" style={{ color: "var(--text-1)" }} onClick={back}><ChevronLeft size={14} aria-hidden /> Back</button>
          <h1 id="map-h">{zoomedOut ? "Jackets by city" : onlyEvents ? `Events in ${near}` : `Around ${near}`}</h1>
          {locErr && <p className="alert sm" style={{ margin: "0 0 10px" }}>{locErr}</p>}
          {zoomedOut ? (
            <div style={{ padding: "0 4px" }}>
              <p className="sm muted" style={{ margin: "0 0 6px" }}>Pick a city to see what’s happening there.</p>
              {cities.map((c) => (
                <button key={c.code} type="button" className="row-link" style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid var(--line)", font: "inherit", textAlign: "left", cursor: "pointer" }} onClick={() => map.current?.flyTo({ center: [c.lon, c.lat], zoom: 12, duration: 900 })}>
                  <span>{c.name} <span className="muted xs num">{c.alumni} alumni · {c.upcoming_events} events</span></span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              ))}
            </div>
          ) : state === "error" ? (
            <p className="alert sm">Couldn’t load the map data. Move the map to try again.</p>
          ) : (
            <div className="list">
              {state === "loading" && <p className="sm muted">Loading…</p>}
              {pins.map((p, i) => {
                const d = p.kind === "event" ? details[p.id] : undefined;
                const tz = cities.find((c) => c.code === (d?.city ?? p.city))?.tz;
                const num = i < MAX_MARKERS ? i + 1 : undefined;
                if (d) return (
                  <div key={`${p.kind}-${p.id}`} onClick={() => focus(p)}>
                    <EventCard id={`pin-${p.id}`} e={d} tz={tz} num={num} coverLeft compact sel={sel === p.id} going={going.has(p.id)} />
                  </div>
                );
                return (
                  <div key={`${p.kind}-${p.id}`} id={`pin-${p.id}`} className={`card ${sel === p.id ? "sel" : ""}`} style={sel === p.id ? { boxShadow: "0 0 0 2px var(--blue)" } : undefined}>
                    <button type="button" className="link" style={{ color: "var(--text-3)", fontSize: 12 }} onClick={() => focus(p)}>
                      {num != null && <span className="num-badge" style={{ display: "inline-grid", placeItems: "center", minWidth: 20, height: 20, borderRadius: 999, background: p.kind === "group" ? "var(--plum)" : p.kind === "opportunity" ? "#3d8a6a" : "var(--blue)", color: "#fff", marginRight: 6, fontWeight: 600 }}>{num}</span>}
                      {LABEL[p.kind].replace(/s$/, "")}
                    </button>
                    <div><Link href={href(p)} className="h3">{p.title}</Link></div>
                    <div className="xs muted">{sub(p, cities)}</div>
                    {sel === p.id && <a className="xs u" href={streetViewUrl(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">Street View ↗</a>}
                  </div>
                );
              })}
              {state === "ok" && !pins.length && <p className="sm muted">Nothing here yet. Zoom out, or host the first event.</p>}
            </div>
          )}
        </aside>
        <div className="map-pane map-tint">
          <div ref={el} className="map" role="region" aria-label="Map of events, groups and opportunities" />
          <div className="map-tools" role="group" aria-label="Show on map">
            {KINDS.map((k) => (
              <button key={k} type="button" className={`chip ${kinds.includes(k) ? "on" : ""}`} aria-pressed={kinds.includes(k)} onClick={() => toggle(k)}>{LABEL[k]}</button>
            ))}
            <button type="button" className={`chip ${sat ? "on" : ""}`} aria-pressed={sat} onClick={() => setSat((v) => !v)}>Satellite</button>
          </div>
        </div>
      </div>
    </main>
  );
}
