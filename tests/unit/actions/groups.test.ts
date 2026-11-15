import { describe, expect, it } from "vitest";
import { createGroup, joinGroup } from "@/app/actions/groups";
import { filterValue, ok } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("createGroup", () => {
  it("maps every field and looks up the new group's chat", async () => {
    const { sb } = asPersona("alumni");
    sb.onRpc("create_group", ok("chess-atl")).onTable("threads", ok({ id: "tg-chess-atl" }));
    const res = await createGroup({
      id: "chess-atl", name: "Chess ATL", description: "Weekly blitz", topic: "chess", tags: ["chess", "social"], city: "ATL", lat: 33.7, lng: -84.4,
      audience: "alumni", joinPolicy: "invite", coverUrl: "https://img",
    });
    expect(res).toEqual({ ok: true, data: { id: "chess-atl", threadId: "tg-chess-atl" } });
    expect(sb.rpcCalls("create_group")[0].args).toEqual({
      p_name: "Chess ATL", p_description: "Weekly blitz", p_topic: "chess", p_tags: ["chess", "social"], p_city: "ATL", p_lat: 33.7, p_lng: -84.4,
      p_audience: "alumni", p_join_policy: "invite", p_cover_url: "https://img", p_id: "chess-atl",
    });
    expect(filterValue(sb.queries("threads")[0], "eq", "group_id")).toBe("chess-atl");
  });

  it("returns a null thread id when the chat doesn't exist yet", async () => {
    const { sb } = asPersona("alumni");
    sb.onRpc("create_group", ok("g1"));
    expect(await createGroup({ name: "x" })).toEqual({ ok: true, data: { id: "g1", threadId: null } });
  });
});

describe("joinGroup", () => {
  it("doesn't look up the chat when joining fails", async () => {
    const { sb } = asPersona("student");
    sb.failRpc("join_group", "This group is invite-only");
    expect(await joinGroup("i3")).toEqual({ ok: false, error: "This group is invite-only" });
    expect(sb.queries("threads")).toHaveLength(0);
  });

  it("returns the chat even when already a member (join_group returned false)", async () => {
    const { sb } = asPersona("student");
    sb.onRpc("join_group", ok(false)).onTable("threads", ok({ id: "tg-i3" }));
    expect(await joinGroup("i3")).toEqual({ ok: true, data: "tg-i3" });
  });
});
