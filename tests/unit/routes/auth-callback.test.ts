import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl } from "next/experimental/testing/server";
import { GET } from "@/app/auth/callback/route";
import { asPersona } from "../../support/personas";

const callback = (query: string) => GET(new NextRequest(`https://swarm.test/auth/callback${query}`));

describe("GET /auth/callback", () => {
  it("exchanges the code for a session and lands on /feed", async () => {
    const { sb } = asPersona("noProfile");
    expect(getRedirectUrl(await callback("?code=abc123"))).toBe("https://swarm.test/feed");
    expect(sb.rpcCalls("auth.exchangeCodeForSession")[0].args).toEqual({ code: "abc123" });
  });

  it("sends an expired or reused code back to /login?error=link", async () => {
    const { sb } = asPersona("noProfile");
    sb.exchangeError = { message: "invalid flow state" };
    expect(getRedirectUrl(await callback("?code=stale"))).toBe("https://swarm.test/login?error=link");
  });

  it.each(["", "?code=", "?error=access_denied"])("treats a callback without a code (%s) as a bad link", async (q) => {
    const { sb } = asPersona("signedOut");
    expect(getRedirectUrl(await callback(q))).toBe("https://swarm.test/login?error=link");
    expect(sb.rpcCalls("auth.exchangeCodeForSession")).toHaveLength(0);
  });

  it("never exchanges in demo mode", async () => {
    const { sb } = asPersona("demo");
    expect(getRedirectUrl(await callback("?code=abc"))).toBe("https://swarm.test/login?error=link");
    expect(sb.log).toHaveLength(0);
  });

  it("ignores a `next` parameter instead of redirecting off-site", async () => {
    asPersona("noProfile");
    expect(getRedirectUrl(await callback("?code=abc&next=https://evil.example"))).toBe("https://swarm.test/feed");
  });
});
