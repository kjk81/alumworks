// Network stubs for the import pipeline: a fetch route table (with redirects) and a DNS table.
// node:dns/promises is mocked globally in tests/setup/unit.ts; stubDns() scripts it.
import { lookup } from "node:dns/promises";
import { vi } from "vitest";

export type Route =
  | Response
  | { status?: number; body?: string; headers?: Record<string, string> }
  | { redirect: string; status?: number }
  | ((url: string, init: RequestInit) => Response | Promise<Response>);

export type FetchCall = { url: string; init: RequestInit };

const isRedirect = (r: Route): r is { redirect: string; status?: number } => typeof r === "object" && "redirect" in r;

function toResponse(r: Exclude<Route, { redirect: string } | ((...a: never[]) => unknown)>): Response {
  if (r instanceof Response) return r;
  return new Response(r.body ?? "", { status: r.status ?? 200, headers: r.headers });
}

const withUrl = (res: Response, url: string) => {
  Object.defineProperty(res, "url", { value: url });
  return res;
};

/**
 * Replaces global fetch. Unknown URLs get a 404. Redirect routes honor init.redirect like undici does:
 * "manual" returns the 3xx with a Location header; "follow" (the default) follows it and sets res.url.
 */
export function stubFetch(routes: Record<string, Route>) {
  const calls: FetchCall[] = [];
  const handle = async (url: string, init: RequestInit, hops = 0): Promise<Response> => {
    const route = routes[url];
    if (!route) return withUrl(new Response("not found", { status: 404 }), url);
    if (typeof route === "function") return withUrl(await route(url, init), url);
    if (isRedirect(route)) {
      const target = new URL(route.redirect, url).toString();
      if (init.redirect === "manual") return withUrl(new Response(null, { status: route.status ?? 302, headers: { location: route.redirect } }), url);
      if (hops > 20) throw new TypeError("fetch failed: redirect count exceeded");
      calls.push({ url: target, init });
      return handle(target, init, hops + 1);
    }
    return withUrl(toResponse(route), url);
  };
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : input.toString();
    calls.push({ url, init });
    return handle(url, init);
  });
  vi.stubGlobal("fetch", fn);
  return { fn, calls };
}

/** Scripts DNS: host -> addresses. Unlisted hosts resolve to a public address unless `strict`. */
export function stubDns(table: Record<string, string[] | Error>, { strict = false } = {}) {
  vi.mocked(lookup).mockImplementation((async (host: string) => {
    const hit = table[host];
    if (hit instanceof Error) throw hit;
    if (hit) return hit.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
    if (strict) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return [{ address: "93.184.216.34", family: 4 }];
  }) as never);
  return vi.mocked(lookup);
}
