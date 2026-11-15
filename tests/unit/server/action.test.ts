import { describe, expect, it, vi } from "vitest";
import { check, read, run } from "@/lib/server/action";
import { createClient } from "@/lib/supabase/server";
import { fail, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("check", () => {
  it("returns data when there is no error", () => {
    expect(check(ok([1, 2]))).toEqual([1, 2]);
    expect(check(ok(null))).toBeNull();
  });

  it("throws the Supabase error message", () => {
    expect(() => check(fail("duplicate key value"))).toThrow("duplicate key value");
  });
});

describe("run", () => {
  it("is a no-op in demo mode and never creates a client", async () => {
    asPersona("demo");
    const fn = vi.fn();
    expect(await run(fn)).toEqual({ ok: true });
    expect(fn).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("returns No profile when my_profile_id is null", async () => {
    asPersona("noProfile");
    const fn = vi.fn();
    expect(await run(fn)).toEqual({ ok: false, error: "No profile" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("returns No profile when signed out", async () => {
    asPersona("signedOut");
    expect(await run(vi.fn())).toEqual({ ok: false, error: "No profile" });
  });

  it("returns No profile when my_profile_id itself errors", async () => {
    const { sb } = asPersona("student");
    sb.failRpc("my_profile_id", "JWT expired");
    expect(await run(vi.fn())).toEqual({ ok: false, error: "No profile" });
  });

  it("passes the client and the caller's profile id, and wraps the result", async () => {
    const { sb, me } = asPersona("alumni");
    const fn = vi.fn(async () => 42);
    expect(await run(fn)).toEqual({ ok: true, data: 42 });
    expect(fn).toHaveBeenCalledWith(sb, me);
  });

  it("keeps undefined data for void actions", async () => {
    asPersona("alumni");
    expect(await run(async () => undefined)).toEqual({ ok: true, data: undefined });
  });

  it("turns thrown errors into { ok: false, error }", async () => {
    asPersona("student");
    expect(await run(async () => check(fail("This event is full")))).toEqual({ ok: false, error: "This event is full" });
  });

  it("uses a generic message for non-Error throws", async () => {
    asPersona("student");
    expect(
      await run(async () => {
        throw "nope";
      }),
    ).toEqual({ ok: false, error: "Something went wrong" });
  });

  it("catches a failure to create the client", async () => {
    asPersona("student");
    vi.mocked(createClient).mockRejectedValueOnce(new Error("Supabase env vars are not set"));
    expect(await run(vi.fn())).toEqual({ ok: false, error: "Supabase env vars are not set" });
  });
});

describe("read", () => {
  it("returns the fallback in demo mode without a client", async () => {
    asPersona("demo");
    const fn = vi.fn();
    expect(await read(fn, ["fallback"])).toEqual(["fallback"]);
    expect(fn).not.toHaveBeenCalled();
  });

  it("runs the reader with the client in live mode", async () => {
    const { sb } = asPersona("student");
    expect(await read(async (c) => ((c as unknown) === sb ? "same" : "other"), "fallback")).toBe("same");
  });

  it("lets errors throw in live mode (for the error boundary)", async () => {
    asPersona("student");
    await expect(read(async () => check(fail("permission denied")), null)).rejects.toThrow("permission denied");
  });

  it("does not require a profile (signed-out reads still run)", async () => {
    asPersona("signedOut");
    expect(await read(async () => "ran", "fallback")).toBe("ran");
  });
});
