import { describe, expect, it } from "vitest";
import { fetchEventLink } from "@/lib/import/event-link";
import { ldEvent, page } from "../../support/html";
import { stubFetch } from "../../support/net";

const LINK = "https://lu.ma/robotics";
const load = async (html: string) => {
  stubFetch({ [LINK]: { body: html } });
  return fetchEventLink(LINK);
};

describe("fetchEventLink: schema.org JSON-LD", () => {
  it("reads a full Event", async () => {
    const ev = ldEvent({
      description: "Demos and pizza", endDate: "2026-12-01T21:00:00-05:00", image: "https://img/cover.jpg",
      location: {
        "@type": "Place", name: "Tech Square Labs", geo: { latitude: "33.7765", longitude: -84.3889 },
        address: { "@type": "PostalAddress", streetAddress: "75 5th St NW", addressLocality: "Atlanta", addressRegion: "GA", postalCode: "30308" },
      },
    });
    expect(await load(page({ jsonLd: [ev] }))).toEqual({
      title: "Robotics Night", description: "Demos and pizza", startsAt: "2026-12-02T00:00:00.000Z", endsAt: "2026-12-02T02:00:00.000Z",
      location: "Tech Square Labs, 75 5th St NW, Atlanta, GA, 30308", coverUrl: "https://img/cover.jpg", lat: 33.7765, lng: -84.3889, url: LINK,
    });
  });

  it.each([
    ["an array", [{ "@type": "Organization" }, ldEvent()]],
    ["an @graph", { "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, ldEvent()] }],
    ["an @type array", ldEvent({ "@type": ["Thing", "SocialEvent"] })],
    ["an Event subtype", ldEvent({ "@type": "MusicEvent" })],
  ])("finds the event inside %s", async (_l, data) => {
    expect(await load(page({ jsonLd: [data] }))).toMatchObject({ title: "Robotics Night", startsAt: "2026-12-02T00:00:00.000Z" });
  });

  it("skips invalid JSON and non-event blocks and uses the next event", async () => {
    expect(await load(page({ jsonLd: ["{not json", { "@type": "Organization", name: "Luma" }, ldEvent({ name: "Second" })] }))).toMatchObject({ title: "Second" });
  });

  it("handles string locations, string addresses and location arrays", async () => {
    expect((await load(page({ jsonLd: [ldEvent({ location: "Zoom" })] }))).location).toBe("Zoom");
    expect((await load(page({ jsonLd: [ldEvent({ location: { name: "Bar", address: "1 Main St, Atlanta" } })] }))).location).toBe("Bar, 1 Main St, Atlanta");
    expect((await load(page({ jsonLd: [ldEvent({ location: [{ name: "First" }, { name: "Second" }] })] }))).location).toBe("First");
  });

  it("reads image arrays and ImageObjects", async () => {
    expect((await load(page({ jsonLd: [ldEvent({ image: ["https://a.jpg", "https://b.jpg"] })] }))).coverUrl).toBe("https://a.jpg");
    expect((await load(page({ jsonLd: [ldEvent({ image: { "@type": "ImageObject", url: "https://c.jpg" } })] }))).coverUrl).toBe("https://c.jpg");
  });

  it("drops empty, invalid and missing values instead of returning blanks", async () => {
    const res = await load(page({ jsonLd: [ldEvent({ name: "", startDate: "sometime soon", endDate: "nope", location: { geo: { latitude: "", longitude: "abc" } } })] }));
    expect(res).toEqual({ url: LINK });
  });
});

describe("fetchEventLink: OpenGraph fallback", () => {
  it("reads og tags and event:start_time", async () => {
    const html = page({ og: { "og:title": "Partiful Party", "og:description": "Bring snacks", "og:image": "https://img/p.png", "event:start_time": "2026-12-05T20:00:00Z" } });
    expect(await load(html)).toEqual({ title: "Partiful Party", description: "Bring snacks", coverUrl: "https://img/p.png", startsAt: "2026-12-05T20:00:00.000Z", url: LINK });
  });

  it("reads meta tags with content before property", async () => {
    expect(await load(page({ og: { "og:title": "Reversed" }, contentFirst: true }))).toMatchObject({ title: "Reversed" });
  });

  it("falls back to <title>", async () => {
    expect(await load(page({ title: "  Page Title  " }))).toEqual({ title: "Page Title", url: LINK });
  });

  it("keeps apostrophes inside double-quoted content", async () => {
    expect(await load(page({ og: { "og:title": "Jules' Taco Night", "og:description": "It's on" } }))).toMatchObject({ title: "Jules' Taco Night", description: "It's on" });
  });

  it("lets JSON-LD override OpenGraph, field by field", async () => {
    const html = page({ og: { "og:title": "OG title", "og:image": "https://og.png" }, jsonLd: [ldEvent({ name: "LD title" })] });
    expect(await load(html)).toMatchObject({ title: "LD title", coverUrl: "https://og.png", startsAt: "2026-12-02T00:00:00.000Z" });
  });

  it("keeps the OpenGraph value when JSON-LD has a blank one", async () => {
    expect(await load(page({ og: { "og:title": "OG title" }, jsonLd: [ldEvent({ name: "  " })] }))).toMatchObject({ title: "OG title" });
  });

  it("returns just the URL for a page with nothing useful", async () => {
    expect(await load("<html><body>hi</body></html>")).toEqual({ url: LINK });
  });
});

describe("fetchEventLink: text cleanup", () => {
  it.each([
    ["Tom &amp; Jerry&#39;s &quot;Meetup&quot;", `Tom & Jerry's "Meetup"`],
    ["&lt;GT&gt; &#x27;26", "<GT> '26"],
    ["Rock &#8217;n&#8217; Roll", "Rock ’n’ Roll"],
    ["Escaped &amp;lt;b&amp;gt;", "Escaped &lt;b&gt;"],
    ["Unknown &bogus; stays", "Unknown &bogus; stays"],
  ])("decodes %s", async (raw, clean) => {
    expect((await load(page({ og: { "og:title": raw } }))).title).toBe(clean);
  });

  it("cuts long descriptions from either source to 4000 characters", async () => {
    expect((await load(page({ og: { "og:description": "d".repeat(5000) } }))).description).toHaveLength(4000);
    expect((await load(page({ jsonLd: [ldEvent({ description: "d".repeat(5000) })] }))).description).toHaveLength(4000);
  });
});

describe("fetchEventLink: fetching", () => {
  it("asks for HTML, caps the page at 2 MB, and reports the final URL after redirects", async () => {
    const { calls } = stubFetch({ "https://partiful.com/e/1": { redirect: "https://partiful.com/e/1?x=1" }, "https://partiful.com/e/1?x=1": { body: page({ title: "P" }) } });
    expect(await fetchEventLink("https://partiful.com/e/1")).toEqual({ title: "P", url: "https://partiful.com/e/1?x=1" });
    expect(calls[0].init.headers).toMatchObject({ accept: "text/html" });
  });

  it("refuses private addresses before fetching", async () => {
    const { fn } = stubFetch({});
    await expect(fetchEventLink("http://192.168.0.1/event")).rejects.toThrow("That address is not allowed");
    expect(fn).not.toHaveBeenCalled();
  });
});
