import { describe, expect, it, vi } from "vitest";
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { getRedirectUrl, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "@/proxy";
import { asPersona } from "../../support/personas";

const req = (path: string, cookies: Record<string, string> = {}) =>
  new NextRequest(`https://swarm.test${path}`, {
    headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
  });

const passedThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy: login gate", () => {
  it("passes everything through in demo mode without touching Supabase", async () => {
    asPersona("demo");
    expect(passedThrough(await proxy(req("/feed")))).toBe(true);
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it.each(["/", "/feed"])("sends a signed-out visitor on %s to plain /login", async (path) => {
    asPersona("signedOut");
    expect(getRedirectUrl(await proxy(req(path)))).toBe("https://swarm.test/login");
  });

  it.each(["/people?q=robotics", "/invite/tok123", "/onboarding", "/api/other", "/loginx", "/authors", "/api/cronjob"])(
    "sends a signed-out visitor on %s to /login with ?next= so they land back there",
    async (path) => {
      asPersona("signedOut");
      const to = new URL(getRedirectUrl(await proxy(req(path)))!);
      expect(to.origin + to.pathname).toBe("https://swarm.test/login");
      expect([...to.searchParams.keys()]).toEqual(["next"]);
      expect(to.searchParams.get("next")).toBe(path);
    },
  );

  it.each(["/login", "/login/", "/login?error=link", "/auth/callback?code=x", "/api/cron"])("lets a signed-out visitor reach %s", async (path) => {
    asPersona("signedOut");
    const res = await proxy(req(path));
    expect(getRedirectUrl(res)).toBeNull();
    expect(passedThrough(res)).toBe(true);
  });

  it.each(["student", "noProfile"] as const)("lets a signed-in %s through anywhere (onboarding is enforced by pages)", async (who) => {
    asPersona(who);
    expect(passedThrough(await proxy(req("/feed")))).toBe(true);
  });

  it("builds the client from the public env and checks the user with getUser (not getSession)", async () => {
    const { sb } = asPersona("student");
    const getUser = vi.spyOn(sb.auth, "getUser");
    await proxy(req("/feed"));
    expect(vi.mocked(createServerClient).mock.calls[0].slice(0, 2)).toEqual(["https://project.supabase.test", "publishable-key"]);
    expect(getUser).toHaveBeenCalledOnce();
  });
});

describe("proxy: session cookies", () => {
  type CookieApi = { getAll(): { name: string; value: string }[]; setAll(l: { name: string; value: string; options?: object }[]): void };
  /** Stands in for @supabase/ssr refreshing the session: reads the cookies, then writes `refreshed`. */
  function refreshingClient(refreshed: { name: string; value: string; options?: object }[], seen: { name: string; value: string }[][]) {
    const { sb } = asPersona("student");
    vi.mocked(createServerClient).mockImplementation(((_u: string, _k: string, opts: { cookies: CookieApi }) => {
      sb.auth.getUser = async () => {
        seen.push(opts.cookies.getAll());
        opts.cookies.setAll(refreshed);
        return { data: { user: sb.user }, error: null } as never;
      };
      return sb;
    }) as never);
  }

  it("reads the request cookies and writes refreshed ones onto the response", async () => {
    const seen: { name: string; value: string }[][] = [];
    refreshingClient([{ name: "sb-access", value: "new", options: { httpOnly: true, path: "/" } }], seen);
    const res = await proxy(req("/feed", { "sb-access": "old" }));
    expect(seen[0]).toEqual([{ name: "sb-access", value: "old" }]);
    expect(res.cookies.get("sb-access")).toMatchObject({ value: "new", httpOnly: true, path: "/" });
    expect(res.headers.get("x-middleware-request-cookie")).toContain("sb-access=new");
  });

  it("keeps cookies set across multiple setAll calls", async () => {
    const seen: { name: string; value: string }[][] = [];
    refreshingClient([{ name: "a", value: "1" }, { name: "b", value: "2" }], seen);
    const res = await proxy(req("/feed"));
    expect(res.cookies.get("a")?.value).toBe("1");
    expect(res.cookies.get("b")?.value).toBe("2");
  });
});

describe("proxy: matcher", () => {
  it.each(["/", "/feed", "/login", "/auth/callback", "/api/cron", "/directory/abc", "/maplibre/maplibre-gl-worker.mjs"])("runs on %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it.each(["/_next/static/chunk.js", "/_next/image?url=x", "/favicon.ico", "/logo.svg", "/img/a.png", "/a.jpg", "/a.jpeg", "/a.gif", "/a.webp", "/icon.ico"])(
    "skips static asset %s",
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
    },
  );
});
