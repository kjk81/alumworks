import "server-only";
import { fetchPublic } from "./fetch";
import type { ImportedEvent } from "./ics";

/**
 * Reads a public event page (Luma, Eventbrite, Partiful, Meetup, ...) into an ImportedEvent.
 * Uses schema.org Event JSON-LD when present, otherwise OpenGraph tags (then the caller must supply a start time).
 */
export async function fetchEventLink(link: string): Promise<Partial<ImportedEvent> & { url: string }> {
  const { url, text: html } = await fetchPublic(link, {
    headers: { "user-agent": "AlumWorksBot/1.0 (+event import)", accept: "text/html" },
    maxBytes: 2_000_000,
  });
  return { ...fromOpenGraph(html), ...fromJsonLd(html), url };
}

type Json = Record<string, unknown>;

function fromJsonLd(html: string): Partial<ImportedEvent> {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const ev = findEvent(data);
    if (!ev) continue;
    const loc = (Array.isArray(ev.location) ? ev.location[0] : ev.location) as Json | string | undefined;
    const place = typeof loc === "object" && loc ? loc : undefined;
    const addr = place?.address;
    const address =
      typeof addr === "string"
        ? addr
        : addr && typeof addr === "object"
          ? ["streetAddress", "addressLocality", "addressRegion", "postalCode"].map((k) => (addr as Json)[k]).filter(Boolean).join(", ")
          : "";
    const geo = place?.geo as Json | undefined;
    const image = Array.isArray(ev.image) ? ev.image[0] : ev.image;
    const out: Partial<ImportedEvent> = {
      title: text(ev.name),
      description: text(ev.description).slice(0, 4000),
      startsAt: iso(ev.startDate),
      endsAt: iso(ev.endDate) ?? null,
      location: [typeof loc === "string" ? loc : text(place?.name), address].filter(Boolean).join(", "),
      coverUrl: typeof image === "string" ? image : text((image as Json | undefined)?.url) || null,
      lat: num(geo?.latitude),
      lng: num(geo?.longitude),
    };
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== "" && v !== undefined && v !== null));
  }
  return {};
}

function findEvent(d: unknown): Json | null {
  if (Array.isArray(d)) {
    for (const x of d) {
      const e = findEvent(x);
      if (e) return e;
    }
    return null;
  }
  if (!d || typeof d !== "object") return null;
  const o = d as Json;
  const t = o["@type"];
  if ((Array.isArray(t) ? t : [t]).some((x) => typeof x === "string" && /Event$/.test(x))) return o;
  return findEvent(o["@graph"]);
}

// content="..." or content='...': each quote style may contain the other.
const CONTENT = `content=(?:"([^"]*)"|'([^']*)')`;

function fromOpenGraph(html: string): Partial<ImportedEvent> {
  const meta = (p: string) => {
    const m =
      html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+${CONTENT}`, "i")) ??
      html.match(new RegExp(`<meta[^>]+${CONTENT}[^>]+(?:property|name)=["']${p}["']`, "i"));
    return m ? (m[1] ?? m[2]) : undefined;
  };
  const title = meta("og:title") ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return {
    ...(title && { title: decode(title).trim() }),
    ...(meta("og:description") && { description: decode(meta("og:description")!).slice(0, 4000) }),
    ...(meta("og:image") && { coverUrl: meta("og:image")! }),
    ...(iso(meta("event:start_time")) && { startsAt: iso(meta("event:start_time")) }),
  };
}

const text = (v: unknown) => (typeof v === "string" ? decode(v).trim() : "");
const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (v: unknown) => {
  if (typeof v !== "string" || !v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" };

/** One pass, so "&amp;lt;" becomes "&lt;" (not "<"). Unknown entities are left as written. */
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
