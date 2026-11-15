import { describe, expect, it } from "vitest";
import { connectionRequests, directoryFacets, getProfile, searchPeople, suggestPeople } from "@/lib/queries/people";
import { createClient } from "@/lib/supabase/server";
import { profileRow } from "../../support/builders";
import { fail, filterValue, ok, type Query } from "../../support/fake-supabase";
import { asPersona } from "../../support/personas";

describe("searchPeople", () => {
  it("sends nulls for every unset filter and the default paging", async () => {
    const { sb } = asPersona("student");
    await searchPeople();
    expect(sb.rpcCalls("search_people")[0].args).toEqual({
      p_q: null, p_kinds: null, p_cities: null, p_colleges: null, p_majors: null, p_companies: null, p_job: null, p_interests: null,
      p_open_to: null, p_grad_year_min: null, p_grad_year_max: null, p_near_lat: null, p_near_lng: null, p_radius_km: null,
      p_sort: "relevance", p_lim: 30, p_off: 0,
    });
  });

  it("maps every directory filter (school, location, job, company, interests, class year, kind)", async () => {
    const { sb } = asPersona("student");
    await searchPeople({
      q: "robotics", kinds: ["alumni"], cities: ["SEA"], colleges: ["computing"], majors: ["Computer Science"], companies: ["Helio Robotics"],
      job: "engineer", interests: ["hiking"], openTo: ["mentoring"], gradYearMin: 2010, gradYearMax: 2020, sort: "grad_year", limit: 10, offset: 20,
    });
    expect(sb.rpcCalls("search_people")[0].args).toMatchObject({
      p_q: "robotics", p_kinds: ["alumni"], p_cities: ["SEA"], p_colleges: ["computing"], p_majors: ["Computer Science"],
      p_companies: ["Helio Robotics"], p_job: "engineer", p_interests: ["hiking"], p_open_to: ["mentoring"], p_grad_year_min: 2010,
      p_grad_year_max: 2020, p_sort: "grad_year", p_lim: 10, p_off: 20,
    });
  });

  it("defaults the radius to 50 km only when searching near a point", async () => {
    const { sb } = asPersona("student");
    await searchPeople({ near: { lat: 33.7, lng: -84.4 } });
    await searchPeople({ near: { lat: 33.7, lng: -84.4, radiusKm: 5 } });
    const [a, b] = sb.rpcCalls("search_people").map((c) => c.args);
    expect(a).toMatchObject({ p_near_lat: 33.7, p_near_lng: -84.4, p_radius_km: 50 });
    expect(b).toMatchObject({ p_radius_km: 5 });
  });

  it("keeps grad year 0 bounds and offset 0 instead of treating them as unset", async () => {
    const { sb } = asPersona("student");
    await searchPeople({ gradYearMin: 0, offset: 0, near: { lat: 0, lng: 0 } });
    expect(sb.rpcCalls("search_people")[0].args).toMatchObject({ p_grad_year_min: 0, p_off: 0, p_near_lat: 0, p_near_lng: 0 });
  });

  it("returns [] in demo mode and throws database errors in live mode", async () => {
    asPersona("demo");
    expect(await searchPeople({ q: "x" })).toEqual([]);
    const { sb } = asPersona("alumni");
    sb.failRpc("search_people", "canceling statement due to statement timeout");
    await expect(searchPeople()).rejects.toThrow("statement timeout");
  });
});

describe("directoryFacets / suggestPeople", () => {
  it("returns facets, or null in demo mode", async () => {
    const facets = { kinds: { alumni: 3 }, cities: [], colleges: [], companies: [], majors: [], interests: [], grad_years: { min: 2010, max: 2020 } };
    const { sb } = asPersona("alumni");
    sb.onRpc("directory_facets", ok(facets));
    expect(await directoryFacets()).toEqual(facets);
    asPersona("demo");
    expect(await directoryFacets()).toBeNull();
  });

  it("asks for students, alumni or both, with a limit", async () => {
    const { sb } = asPersona("student");
    await suggestPeople(["alumni"], 5);
    await suggestPeople();
    expect(sb.rpcCalls("suggest_people").map((c) => c.args)).toEqual([
      { p_kinds: ["alumni"], p_lim: 5 },
      { p_kinds: null, p_lim: 20 },
    ]);
  });
});

describe("getProfile", () => {
  const priya = profileRow({ id: "priya", first_name: "Priya", last_name: "Raman" });

  function world(persona: "student" | "signedOut", connection: { requester: string; status: string } | null) {
    const w = asPersona(persona);
    w.sb
      .onTable("profiles", ok(priya))
      .onTable("profile_badges", ok([{ awarded_at: "2026-01-01", badge: { code: "alum", name: "GT Alum", icon: "cap", description: "d" } }]))
      .onTable("group_members", ok([{ group: { id: "i3", name: "GT Tennis", topic: "tennis", city: "ATL", member_count: 14 } }, { group: null }]))
      .onTable("connections", ok(connection));
    return w;
  }

  it("returns null for an unknown profile", async () => {
    const { sb } = asPersona("student");
    sb.onTable("profiles", ok(null));
    expect(await getProfile("ghost")).toBeNull();
  });

  it("flattens badges and groups and drops groups hidden by RLS", async () => {
    world("student", null);
    const res = await getProfile("priya");
    expect(res?.badges).toEqual([{ code: "alum", name: "GT Alum", icon: "cap", description: "d", awarded_at: "2026-01-01" }]);
    expect(res?.groups).toEqual([{ id: "i3", name: "GT Tennis", topic: "tennis", city: "ATL", member_count: 14 }]);
  });

  it.each([
    [null, "none"],
    [{ requester: "p-stu", status: "pending" }, "pending_out"],
    [{ requester: "priya", status: "pending" }, "pending_in"],
    [{ requester: "priya", status: "accepted" }, "accepted"],
    [{ requester: "p-stu", status: "accepted" }, "accepted"],
  ])("derives the connection state from %o as %s", async (row, state) => {
    world("student", row);
    expect((await getProfile("priya"))?.connection).toBe(state);
  });

  it("looks up the connection in both directions", async () => {
    const { sb } = world("student", null);
    await getProfile("priya");
    const q = sb.queries("connections")[0] as Query;
    expect(filterValue(q, "in", "requester")).toEqual(["p-stu", "priya"]);
    expect(filterValue(q, "in", "addressee")).toEqual(["p-stu", "priya"]);
  });

  it("skips the connection lookup for your own profile and flags isMe", async () => {
    const { sb } = world("student", null);
    const res = await getProfile("p-stu");
    expect(res).toMatchObject({ isMe: true, connection: "none" });
    expect(sb.queries("connections")).toHaveLength(0);
  });

  it("skips the connection lookup when the viewer has no profile", async () => {
    const { sb } = world("signedOut", null);
    expect(await getProfile("priya")).toMatchObject({ isMe: false, connection: "none" });
    expect(sb.queries("connections")).toHaveLength(0);
  });

  it("throws when a sub-query fails", async () => {
    const { sb } = world("student", null);
    sb.onTable("profile_badges", fail("permission denied"));
    await expect(getProfile("priya")).rejects.toThrow("permission denied");
  });

  it("is null in demo mode", async () => {
    asPersona("demo");
    expect(await getProfile("priya")).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("connectionRequests", () => {
  it("lists incoming pending requests newest first", async () => {
    const { sb } = asPersona("alumni");
    sb.onTable("connections", ok([{ requester: "s1" }]));
    expect(await connectionRequests()).toEqual([{ requester: "s1" }]);
    const q = sb.queries("connections")[0];
    expect(filterValue(q, "eq", "addressee")).toBe("p-alum");
    expect(filterValue(q, "eq", "status")).toBe("pending");
    expect(q.modifiers).toContainEqual({ op: "order", args: ["created_at", { ascending: false }] });
  });

  it("is empty without a profile, without querying", async () => {
    const { sb } = asPersona("noProfile");
    expect(await connectionRequests()).toEqual([]);
    expect(sb.queries()).toHaveLength(0);
  });
});
