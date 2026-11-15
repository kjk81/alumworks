import type { Map as MLMap } from "maplibre-gl";

export const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

const LAND = "#e3e9f5";
const WATER = "#b9cbec";
const PARK = "#d6e0f1";
const BUILDING = "#c9d4ea";
const ROAD = "#ffffff";
const LABEL = "#5f6f94";

/** Recolors the Positron base map into the cool blue monochrome of the Buzz mockups. */
export function tintMap(m: MLMap) {
  for (const l of m.getStyle().layers) {
    const id = l.id.toLowerCase();
    try {
      if (l.type === "background") m.setPaintProperty(l.id, "background-color", LAND);
      else if (l.type === "fill") {
        const color = /water|ocean|lake|river/.test(id) ? WATER : /building/.test(id) ? BUILDING : /park|wood|grass|landcover|landuse|cemetery|pitch/.test(id) ? PARK : LAND;
        m.setPaintProperty(l.id, "fill-color", color);
        if (/building/.test(id)) m.setPaintProperty(l.id, "fill-outline-color", "#b3c1de");
      } else if (l.type === "line") {
        if (/water|river|stream|canal/.test(id)) m.setPaintProperty(l.id, "line-color", WATER);
        else if (/boundary|admin/.test(id)) m.setPaintProperty(l.id, "line-color", "#a9b7d6");
        else if (/rail|transit/.test(id)) m.setPaintProperty(l.id, "line-color", "#c3cde3");
        else m.setPaintProperty(l.id, "line-color", ROAD);
      } else if (l.type === "symbol") {
        m.setPaintProperty(l.id, "text-color", LABEL);
        m.setPaintProperty(l.id, "text-halo-color", "rgba(255,255,255,0.85)");
      }
    } catch {
      // Some layers use data-driven properties that cannot be overridden; leave them as they are.
    }
  }
}
