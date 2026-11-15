"use client";

import { Map as MapGL, Marker, setWorkerUrl } from "maplibre-gl";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { MAP_STYLE, tintMap } from "@/lib/map-style";

if (typeof window !== "undefined") setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

type Point = { lng: number; lat: number; label?: string };

/** A small, non-interactive map preview with numbered markers and a link to the full map. */
export function MiniMap({ center, points, href, label = "View on Map", zoom = 13, height }: { center: { lng: number; lat: number }; points: Point[]; href: string; label?: string; zoom?: number; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(points);

  useEffect(() => {
    if (!el.current) return;
    const pts = JSON.parse(key) as Point[];
    const m = new MapGL({ container: el.current, style: MAP_STYLE, center: [center.lng, center.lat], zoom, interactive: false, attributionControl: false });
    m.on("style.load", () => tintMap(m));
    for (const [i, p] of pts.entries()) {
      const dot = document.createElement("span");
      dot.className = "mk";
      dot.style.cssText = "min-width:20px;height:20px;font-size:11px;border-width:2px;padding:0 5px;cursor:default";
      dot.textContent = p.label ?? String(i + 1);
      new Marker({ element: dot, anchor: "bottom" }).setLngLat([p.lng, p.lat]).addTo(m);
    }
    return () => m.remove();
  }, [center.lng, center.lat, zoom, key]);

  return (
    <div className="mini-map" style={height ? { height } : undefined}>
      <div ref={el} className="map" aria-hidden />
      <Link href={href} className="go">{label} <ArrowUpRight size={11} strokeWidth={2.5} aria-hidden /></Link>
    </div>
  );
}
