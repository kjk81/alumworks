import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_REDIRECTS = 5;

const PRIVATE_V4 = [
  /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^(22[4-9]|2[3-5]\d)\./, // multicast, reserved, broadcast
];
const PRIVATE_V6 = [/^::1?$/, /^f[cd][0-9a-f]{2}:/i, /^fe[89ab][0-9a-f]:/i, /^ff[0-9a-f]{2}:/i];

/** The IPv4 address inside an IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible (::a.b.c.d) IPv6 address, in either notation. */
function embeddedV4(addr: string): string | null {
  const dotted = /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
  if (dotted) return dotted[1];
  const hex = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(addr);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function isPrivate(addr: string): boolean {
  const v4 = isIP(addr) === 4 ? addr : embeddedV4(addr);
  return v4 ? PRIVATE_V4.some((re) => re.test(v4)) : PRIVATE_V6.some((re) => re.test(addr));
}

async function assertPublic(url: URL) {
  if (!/^https?:$/.test(url.protocol)) throw new Error("Only http(s) links are supported");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("That address is not allowed");
  }
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length || addrs.some(isPrivate)) throw new Error("That address is not allowed");
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(size, maxBytes));
  let at = 0;
  for (const c of chunks) {
    buf.set(c.subarray(0, buf.length - at), at);
    at += c.byteLength;
    if (at >= buf.length) break;
  }
  return new TextDecoder().decode(buf);
}

/**
 * Fetches a user-supplied URL, refusing anything that resolves to a private or loopback address.
 * Redirects are followed by hand so every hop is checked. Reads at most `maxBytes` of the body.
 */
export async function fetchPublic(raw: string, init: RequestInit & { maxBytes?: number } = {}): Promise<{ url: string; text: string }> {
  const { maxBytes = 5_000_000, ...rest } = init;
  const signal = rest.signal ?? AbortSignal.timeout(10_000);
  let url = new URL(raw.trim().replace(/^webcal:/i, "https:"));
  for (let hops = 0; ; hops++) {
    await assertPublic(url);
    const res = await fetch(url, { ...rest, signal, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (location) {
      await res.body?.cancel().catch(() => {});
      if (hops >= MAX_REDIRECTS) throw new Error("Too many redirects");
      url = new URL(location, url);
      continue;
    }
    if (!res.ok) throw new Error(`Could not open that link (${res.status})`);
    return { url: url.toString(), text: await readCapped(res, maxBytes) };
  }
}
