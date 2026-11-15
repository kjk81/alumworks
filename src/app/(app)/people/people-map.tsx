"use client";

import { LngLatBounds, Map as MapGL, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { MAP_STYLE, tintMap } from "@/lib/map-style";

if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

export type CityPeople = { code: string; name: string; lon: number; lat: number; people: { id: string; name: string }[]; total: number };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Directory results on a map: one numbered marker per city, sized by how many people match. */
export function PeopleMap({ cities, filterHref }: { cities: CityPeople[]; filterHref: Record<string, string> }) {
  const el = useRef<HTMLDivElement>(null);
  const key = JSON.stringify({ cities, filterHref });

  useEffect(() => {
    if (!el.current) return;
    const { cities: list, filterHref: hrefs } = JSON.parse(key) as { cities: CityPeople[]; filterHref: Record<string, string> };
    const first = list[0];
    const m = new MapGL({ container: el.current, style: MAP_STYLE, center: first ? [first.lon, first.lat] : [-84.396, 33.776], zoom: first ? 10 : 12, attributionControl: { compact: true } });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.on("style.load", () => tintMap(m));
    if (list.length > 1) {
      const b = new LngLatBounds();
      list.forEach((c) => b.extend([c.lon, c.lat]));
      m.fitBounds(b, { padding: 80, maxZoom: 11, duration: 0 });
    }
    for (const c of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mk";
      btn.textContent = String(c.total);
      btn.setAttribute("aria-label", `${c.total} ${c.total === 1 ? "person" : "people"} in ${c.name}`);
      const names = c.people.slice(0, 6).map((p) => `<li><a class="u" href="/people/${esc(p.id)}">${esc(p.name)}</a></li>`).join("");
      const more = c.total > 6 ? `<li class="muted">and ${c.total - 6} more</li>` : "";
      const popup = new Popup({ offset: 24, closeButton: false, maxWidth: "260px" }).setHTML(
        `<b style="font-family:var(--display);font-weight:500;font-size:17px">${esc(c.name)}</b><ul style="margin:6px 0 8px;display:grid;gap:3px;font-size:13.5px">${names}${more}</ul><a class="btn sm" href="${esc(hrefs[c.code] ?? "/people")}">Show in list</a>`,
      );
      new Marker({ element: btn, anchor: "bottom" }).setLngLat([c.lon, c.lat]).setPopup(popup).addTo(m);
    }
    return () => m.remove();
  }, [key]);

  return <div ref={el} className="map" role="region" aria-label="Map of people by city" />;
}
