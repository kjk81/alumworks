"use client";

import { Map as MapGL, NavigationControl, type GeoJSONSource, type Map as MLMap, type MapLayerMouseEvent, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { fmt, nearestCity, streetViewUrl } from "@/lib/geo";
import type { City, Item } from "@/lib/types";

// Turbopack cannot bundle the module worker, so it is copied to /public/maplibre by `npm run copy:map`.
if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

// OpenFreeMap: free vector tiles with streets, buildings and place names down to street level, no API key.
const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const FONT = ["Noto Sans Bold"];
const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const COLORS = { event: "#F2552F", group: "#0B8F87", job: "#7C4DEB" };

type Props = {
  items: Item[];
  cities: City[];
  home: City;
  sel: string | null;
  focus: { id: string; n: number } | null;
  onPickAction: (id: string) => void;
  onLocateAction?: (code: string) => void;
};

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });

function diamond(): ImageData {
  const s = 30;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d")!;
  g.fillStyle = COLORS.job;
  g.strokeStyle = "#fff";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(s / 2, 3);
  g.lineTo(s - 3, s / 2);
  g.lineTo(s / 2, s - 3);
  g.lineTo(3, s / 2);
  g.closePath();
  g.stroke();
  g.fill();
  return g.getImageData(0, 0, s, s);
}

export default function SwarmMap({ items, cities, home, sel, focus, onPickAction, onLocateAction }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const pick = useRef(onPickAction);
  useEffect(() => { pick.current = onPickAction; }, [onPickAction]);
  const [zoom, setZoom] = useState(2.8);
  const [sat, setSat] = useState(false);
  const [loc, setLoc] = useState<{ state: "idle" | "busy" | "ok" | "err"; msg: string }>({ state: "idle", msg: "" });
  const skipFly = useRef<string | null>(null);
  const cityRef = useRef(cities);
  const locate = useRef(onLocateAction);
  useEffect(() => { cityRef.current = cities; locate.current = onLocateAction; }, [cities, onLocateAction]);

  useEffect(() => {
    if (!el.current) return;
    const m = new MapGL({ container: el.current, style: STYLE, center: [home.lon, home.lat], zoom: 3, attributionControl: { compact: true } });
    map.current = m;
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("zoom", () => setZoom(m.getZoom()));
    m.on("load", () => {
      m.addImage("diamond", diamond());
      m.addSource("sat", { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" });
      m.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } });
      m.addSource("me", { type: "geojson", data: fc([]) });
      m.addSource("cities", { type: "geojson", data: fc([]) });
      m.addSource("items", { type: "geojson", data: fc([]) });
      m.addLayer({
        id: "city-halo", type: "circle", source: "cities", maxzoom: 5,
        paint: { "circle-color": "#F2552F", "circle-opacity": 0.22, "circle-radius": ["+", 14, ["*", 0.35, ["sqrt", ["get", "alumni"]]]] },
      });
      m.addLayer({
        id: "city-dot", type: "circle", source: "cities", maxzoom: 5,
        paint: { "circle-color": "#F2552F", "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["+", 6, ["*", 0.16, ["sqrt", ["get", "alumni"]]]] },
      });
      m.addLayer({
        id: "city-label", type: "symbol", source: "cities", maxzoom: 5,
        layout: { "text-field": ["get", "text"], "text-font": FONT, "text-size": 12, "text-offset": [0, 2.1], "text-anchor": "top", "text-allow-overlap": false },
        paint: { "text-color": "#1b2420", "text-halo-color": "#fff", "text-halo-width": 1.5 },
      });
      m.addLayer({
        id: "item-dot", type: "circle", source: "items", minzoom: 4.6, filter: ["!=", ["get", "kind"], "job"],
        paint: {
          "circle-radius": 8, "circle-stroke-color": "#fff", "circle-stroke-width": 2,
          "circle-color": ["match", ["get", "kind"], "event", COLORS.event, COLORS.group],
        },
      });
      m.addLayer({
        id: "item-job", type: "symbol", source: "items", minzoom: 4.6, filter: ["==", ["get", "kind"], "job"],
        layout: { "icon-image": "diamond", "icon-allow-overlap": true, "icon-size": 0.8 },
      });
      m.addLayer({
        id: "item-sel", type: "circle", source: "items", minzoom: 4.6, filter: ["==", ["get", "id"], ""],
        paint: { "circle-radius": 15, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#F2552F", "circle-stroke-width": 3 },
      });
      m.addLayer({
        id: "item-label", type: "symbol", source: "items", minzoom: 7,
        layout: { "text-field": ["get", "title"], "text-font": FONT, "text-size": 11, "text-offset": [0, 1.4], "text-anchor": "top", "text-max-width": 9 },
        paint: { "text-color": "#1b2420", "text-halo-color": "#fff", "text-halo-width": 1.5 },
      });
      m.addLayer({ id: "me-halo", type: "circle", source: "me", paint: { "circle-radius": 20, "circle-color": "#2F7BF6", "circle-opacity": 0.22 } });
      m.addLayer({ id: "me-dot", type: "circle", source: "me", paint: { "circle-radius": 8, "circle-color": "#2F7BF6", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
      m.on("click", "city-dot", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (f?.geometry.type === "Point") m.flyTo({ center: f.geometry.coordinates as [number, number], zoom: 6, duration: 900 });
      });
      for (const l of ["item-dot", "item-job"]) {
        m.on("click", l, (e: MapLayerMouseEvent) => {
          const id = e.features?.[0]?.properties?.id;
          if (id) pick.current(id);
        });
      }
      for (const l of ["city-dot", "item-dot", "item-job"]) {
        m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
      }
      setReady(true);
    });
    return () => {
      m.remove();
      map.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("cities") as GeoJSONSource).setData(
      fc(cities.map((c) => ({ type: "Feature", properties: { code: c.code, alumni: c.alumni, text: `${c.name}\n${fmt(c.alumni)}` }, geometry: { type: "Point", coordinates: [c.lon, c.lat] } }))),
    );
  }, [cities, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource("items") as GeoJSONSource).setData(
      fc(items.map((i) => ({ type: "Feature", properties: { id: i.id, kind: i.kind, title: i.title }, geometry: { type: "Point", coordinates: [i.lng, i.lat] } }))),
    );
  }, [items, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    m.setFilter("item-sel", ["==", ["get", "id"], sel ?? ""]);
  }, [sel, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    if (skipFly.current === home.code) { skipFly.current = null; return; }
    skipFly.current = null;
    m.flyTo({ center: [home.lon, home.lat], zoom: Math.max(m.getZoom(), 9), duration: 900 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.code, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    m.setLayoutProperty("sat", "visibility", sat ? "visible" : "none");
  }, [sat, ready]);

  // Ask the browser where the user is, drop a blue dot there, and make the nearest alumni city their home.
  const locateMe = (quiet = false) => {
    const m = map.current;
    if (!m || !ready) return;
    if (!("geolocation" in navigator)) { setLoc({ state: "err", msg: "This browser can't share location." }); return; }
    setLoc({ state: "busy", msg: "Finding you…" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const me = { lon: pos.coords.longitude, lat: pos.coords.latitude };
        (m.getSource("me") as GeoJSONSource).setData(fc([{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [me.lon, me.lat] } }]));
        const near = nearestCity(me, cityRef.current);
        if (near) { skipFly.current = near.city.code; locate.current?.(near.city.code); }
        m.flyTo({ center: [me.lon, me.lat], zoom: 13.5, duration: 1400 });
        setLoc({ state: "ok", msg: near ? (near.miles < 40 ? `You're in ${near.city.name}` : `Nearest hub: ${near.city.name} (${near.miles} mi)`) : "Located" });
      },
      (err) => setLoc({ state: quiet ? "idle" : "err", msg: quiet ? "" : err.code === 1 ? "Location is blocked. Allow it in the address bar." : "Couldn't get your location." }),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  // If the user already granted location, use it straight away without a prompt.
  useEffect(() => {
    if (!ready) return;
    let off = false;
    navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (!off && p.state === "granted") locateMe(true); }).catch(() => {});
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !focus) return;
    const it = items.find((i) => i.id === focus.id);
    if (it) m.flyTo({ center: [it.lng, it.lat], zoom: 8.5, duration: 1100 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n, ready]);

  const level = zoom < 4.6 ? "Cities" : zoom < 7 ? "Region" : zoom < 12 ? "Metro" : "Street level";
  const open = (url: string) => window.open(url, "_blank", "noopener");
  return (
    <div className="mapbox">
      <div ref={el} className="maplibregl-host" style={{ position: "absolute", inset: 0 }} role="img" aria-label="Map of alumni cities, events, groups and jobs" />
      <div className="lvl" style={{ bottom: "auto", top: 12 }}>{level}{loc.msg ? ` · ${loc.msg}` : ""}</div>
      <div className="mapctl" style={{ top: "auto", bottom: 12, right: 12, display: "flex", flexDirection: "row" }}>
        <button onClick={() => locateMe()} aria-label="Use my location" disabled={loc.state === "busy"} style={{ width: "auto", padding: "0 12px", fontSize: 12 }}>
          {loc.state === "busy" ? "Locating…" : "Use my location"}
        </button>
        <button onClick={() => setSat((v) => !v)} aria-pressed={sat} style={{ width: "auto", padding: "0 12px", fontSize: 12, ...(sat ? { background: "var(--accent)", color: "#fff" } : {}) }}>
          Satellite
        </button>
        <button
          onClick={() => { const c = map.current?.getCenter(); if (c) open(streetViewUrl(c.lat, c.lng)); }}
          aria-label="Open Street View at the map center"
          style={{ width: "auto", padding: "0 12px", fontSize: 12 }}
        >
          Street view
        </button>
        <button onClick={() => map.current?.flyTo({ center: [-98, 40], zoom: 2.8 })} aria-label="Reset view" style={{ width: "auto", padding: "0 12px", fontSize: 12 }}>
          Reset
        </button>
      </div>
    </div>
  );
}
