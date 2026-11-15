import { describe, expect, it } from "vitest";
import { isLive } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { FakeSupabase, fail, filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("FakeSupabase", () => {
  it("records rpc calls and returns scripted responses", async () => {
    const sb = new FakeSupabase().onRpc("connect", (args) => ok(args?.p_other === "x" ? "pending" : "accepted"));
    expect(await sb.rpc("connect", { p_other: "x" })).toEqual({ data: "pending", error: null });
    expect(await sb.rpc("unknown")).toEqual({ data: null, error: null });
    expect(sb.rpcCalls("connect")).toEqual([{ name: "connect", args: { p_other: "x" } }]);
  });

  it("records chained queries with filters, modifiers and the mutation payload", async () => {
    const sb = new FakeSupabase();
    await sb.from("posts").update({ title: "t" }).eq("id", "p1").select("id").single();
    const [q] = sb.queries("posts");
    expect(q).toMatchObject({ action: "update", payload: { title: "t" }, columns: "id", single: "single" });
    expect(filterValue(q, "eq", "id")).toBe("p1");
  });

  it("defaults selects to [] and single selects to null", async () => {
    const sb = new FakeSupabase();
    expect((await sb.from("a").select("*")).data).toEqual([]);
    expect((await sb.from("a").select("*").maybeSingle()).data).toBeNull();
  });

  it("tries table handlers newest first and falls through on undefined", async () => {
    const sb = new FakeSupabase()
      .onTable("t", ok(["general"]))
      .onTable("t", (q) => (q.action === "insert" ? fail("dup") : undefined));
    expect((await sb.from("t").insert({})).error?.message).toBe("dup");
    expect((await sb.from("t").select()).data).toEqual(["general"]);
  });

  it("keeps a timeline across rpc and table calls", async () => {
    const sb = new FakeSupabase();
    await sb.rpc("a");
    await sb.from("t").delete().eq("id", 1);
    expect(sb.timeline()).toEqual(["rpc:a", "delete:t"]);
  });
});

describe("personas", () => {
  it("defaults to demo mode between tests", () => {
    expect(isLive()).toBe(false);
  });

  it("wires the server client to the persona", async () => {
    const { sb, me } = asPersona("alumni");
    expect(isLive()).toBe(true);
    expect(await createClient()).toBe(sb);
    expect((await sb.rpc("my_profile_id")).data).toBe(me);
  });
});
