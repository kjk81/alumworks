// Event-page builder for event-link import tests.

export type PageSpec = {
  title?: string;
  og?: Record<string, string>;
  /** Put content= before property= on meta tags. */
  contentFirst?: boolean;
  /** Each entry becomes one <script type="application/ld+json">; strings are inserted verbatim (for invalid JSON). */
  jsonLd?: unknown[];
};

export function page({ title, og = {}, contentFirst = false, jsonLd = [] }: PageSpec = {}): string {
  const metas = Object.entries(og).map(([p, v]) =>
    contentFirst ? `<meta content="${v}" property="${p}">` : `<meta property="${p}" content="${v}">`,
  );
  const scripts = jsonLd.map((j) => `<script type="application/ld+json">${typeof j === "string" ? j : JSON.stringify(j)}</script>`);
  return `<!doctype html><html><head>${title !== undefined ? `<title>${title}</title>` : ""}${metas.join("")}${scripts.join("")}</head><body></body></html>`;
}

export const ldEvent = (o: Record<string, unknown> = {}) => ({
  "@context": "https://schema.org",
  "@type": "Event",
  name: "Robotics Night",
  startDate: "2026-12-01T19:00:00-05:00",
  ...o,
});
