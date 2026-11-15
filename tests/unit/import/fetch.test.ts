import { describe, expect, it } from "vitest";
import { fetchPublic } from "@/lib/import/fetch";
import { stubDns, stubFetch } from "../../support/net";

const PUBLIC = "https://events.example.com/feed.ics";

describe("fetchPublic: what it accepts", () => {
  it("returns the final URL and the body", async () => {
    stubFetch({ [PUBLIC]: { body: "BEGIN:VCALENDAR" } });
    expect(await fetchPublic(PUBLIC)).toEqual({ url: PUBLIC, text: "BEGIN:VCALENDAR" });
  });

  it("rewrites webcal: to https: and trims whitespace", async () => {
    const { calls } = stubFetch({ [PUBLIC]: { body: "ok" } });
    await fetchPublic("  webcal://events.example.com/feed.ics  ");
    expect(calls[0].url).toBe(PUBLIC);
  });

  it("passes caller headers through and applies a timeout signal", async () => {
    const { calls } = stubFetch({ [PUBLIC]: { body: "ok" } });
    await fetchPublic(PUBLIC, { headers: { accept: "text/calendar" } });
    expect(calls[0].init.headers).toEqual({ accept: "text/calendar" });
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(["http://8.8.8.8/", "http://172.15.255.255/", "http://172.32.0.1/", "http://100.63.255.255/", "http://100.128.0.1/", "http://[2606:4700::1111]/"])(
    "allows the public address %s",
    async (url) => {
      stubFetch({ [url]: { body: "ok" } });
      await expect(fetchPublic(url)).resolves.toMatchObject({ text: "ok" });
    },
  );

  it("caps the body at maxBytes", async () => {
    stubFetch({ [PUBLIC]: { body: "x".repeat(10_000) } });
    expect((await fetchPublic(PUBLIC, { maxBytes: 1000 })).text).toHaveLength(1000);
  });

  it("stops reading a huge body once maxBytes is reached", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        c.enqueue(new Uint8Array(64 * 1024).fill(97));
      },
    });
    stubFetch({ [PUBLIC]: () => new Response(endless) });
    const { text } = await fetchPublic(PUBLIC, { maxBytes: 100_000 });
    expect(text).toHaveLength(100_000);
    expect(pulled).toBeLessThan(10);
  });
});

describe("fetchPublic: what it refuses", () => {
  it.each(["ftp://example.com/x", "file:///etc/passwd", "data:text/plain,hi", "javascript:alert(1)", "gopher://example.com/"])(
    "refuses the non-http link %s",
    async (url) => {
      const { fn } = stubFetch({});
      await expect(fetchPublic(url)).rejects.toThrow("Only http(s) links are supported");
      expect(fn).not.toHaveBeenCalled();
    },
  );

  it("throws on a malformed URL", async () => {
    await expect(fetchPublic("not a url")).rejects.toThrow();
  });

  it.each(["http://localhost/", "http://LOCALHOST:3000/", "http://printer.local/", "http://metadata.google.internal/", "http://localhost./"])(
    "refuses the internal host name %s",
    async (url) => {
      stubDns({ "localhost.": ["127.0.0.1"] });
      const { fn } = stubFetch({});
      await expect(fetchPublic(url)).rejects.toThrow("That address is not allowed");
      expect(fn).not.toHaveBeenCalled();
    },
  );

  it.each([
    "http://127.0.0.1/", "http://127.1.2.3/", "http://10.0.0.1/", "http://192.168.1.1/", "http://172.16.0.1/", "http://172.31.255.255/",
    "http://169.254.169.254/latest/meta-data", "http://0.0.0.0/", "http://100.64.0.1/", "http://100.127.255.255/", "http://224.0.0.1/",
    "http://255.255.255.255/",
    // URL parsing normalizes these to 127.0.0.1
    "http://2130706433/", "http://0x7f.1/", "http://017700000001/",
    "http://[::1]/", "http://[::]/", "http://[fc00::1]/", "http://[fd12:3456::1]/", "http://[fe80::1]/", "http://[febf::1]/", "http://[ff02::1]/",
    // IPv4-mapped IPv6: URL turns these into the hex form (::ffff:7f00:1), which must still be caught
    "http://[::ffff:127.0.0.1]/", "http://[::ffff:10.0.0.1]/", "http://[::ffff:172.16.0.1]/", "http://[::ffff:192.168.0.1]/",
    "http://[::ffff:169.254.169.254]/", "http://[::ffff:100.64.0.1]/", "http://[::ffff:7f00:1]/", "http://[::127.0.0.1]/",
  ])("refuses the private address %s", async (url) => {
    const { fn } = stubFetch({});
    await expect(fetchPublic(url)).rejects.toThrow("That address is not allowed");
    expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    ["a private A record", ["10.1.2.3"]],
    ["a mapped AAAA record", ["::ffff:127.0.0.1"]],
    ["public and private records mixed (rebinding bait)", ["93.184.216.34", "192.168.0.10"]],
    ["no records at all", []],
  ])("refuses a host that resolves to %s", async (_label, addrs) => {
    stubDns({ "sneaky.example.com": addrs });
    const { fn } = stubFetch({});
    await expect(fetchPublic("https://sneaky.example.com/")).rejects.toThrow("That address is not allowed");
    expect(fn).not.toHaveBeenCalled();
  });

  it("propagates DNS failures", async () => {
    stubDns({}, { strict: true });
    await expect(fetchPublic("https://nope.invalid/")).rejects.toThrow("ENOTFOUND");
  });

  it.each([404, 500, 403])("reports HTTP %i", async (status) => {
    stubFetch({ [PUBLIC]: { status } });
    await expect(fetchPublic(PUBLIC)).rejects.toThrow(`Could not open that link (${status})`);
  });
});

describe("fetchPublic: redirects", () => {
  it("follows a redirect to a public host and reports the final URL", async () => {
    stubFetch({ "https://lu.ma/e": { redirect: "https://luma.com/e" }, "https://luma.com/e": { body: "page" } });
    expect(await fetchPublic("https://lu.ma/e")).toEqual({ url: "https://luma.com/e", text: "page" });
  });

  it("resolves relative Location headers", async () => {
    stubFetch({ "https://example.com/a": { redirect: "/b" }, "https://example.com/b": { body: "b" } });
    expect(await fetchPublic("https://example.com/a")).toEqual({ url: "https://example.com/b", text: "b" });
  });

  it("re-checks every redirect target and refuses a hop to a private address", async () => {
    const { calls } = stubFetch({
      "https://example.com/open-redirect": { redirect: "http://169.254.169.254/latest/meta-data" },
      "http://169.254.169.254/latest/meta-data": { body: "SECRET" },
    });
    await expect(fetchPublic("https://example.com/open-redirect")).rejects.toThrow("That address is not allowed");
    expect(calls.map((c) => c.url)).not.toContain("http://169.254.169.254/latest/meta-data");
  });

  it("refuses a redirect to a host that resolves privately", async () => {
    stubDns({ "internal.example.com": ["10.0.0.5"] });
    stubFetch({ "https://example.com/r": { redirect: "https://internal.example.com/" }, "https://internal.example.com/": { body: "x" } });
    await expect(fetchPublic("https://example.com/r")).rejects.toThrow("That address is not allowed");
  });

  it("refuses a redirect to a non-http scheme", async () => {
    stubFetch({ "https://example.com/r": { redirect: "file:///etc/passwd" } });
    await expect(fetchPublic("https://example.com/r")).rejects.toThrow("Only http(s) links are supported");
  });

  it("gives up on redirect loops", async () => {
    stubFetch({ "https://example.com/a": { redirect: "/b" }, "https://example.com/b": { redirect: "/a" } });
    await expect(fetchPublic("https://example.com/a")).rejects.toThrow("Too many redirects");
  });
});
