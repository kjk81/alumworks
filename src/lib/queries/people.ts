import "server-only";
import { check, read, type Sb } from "@/lib/server/action";
import type { BadgeRow, ConnectionStatus, Facets, GroupRow, PersonHit, ProfileRow, Suggestion } from "@/lib/models";
import { many, one } from "@/lib/ui";
import type { ProfileKind } from "@/lib/vocab";

export type PeopleFilters = {
  q?: string;
  kinds?: ProfileKind[]; // students vs alumni
  cities?: string[];
  colleges?: string[]; // GT college codes ("school")
  majors?: string[];
  companies?: string[];
  job?: string; // matches job title / headline
  interests?: string[];
  openTo?: string[];
  gradYearMin?: number;
  gradYearMax?: number;
  near?: { lat: number; lng: number; radiusKm?: number };
  sort?: "relevance" | "name" | "grad_year" | "distance";
  limit?: number;
  offset?: number;
};

export type Params = Record<string, string | string[] | undefined>;

/** The Directory's URL filters, shared by the page and "Send to all" so both see the same people. */
export function peopleFilters(sp: Params): PeopleFilters {
  const kind = one(sp.kind) as ProfileKind | undefined;
  const year = (v: string | string[] | undefined) => (one(v) && Number.isFinite(Number(one(v))) ? Number(one(v)) : undefined);
  return {
    q: one(sp.q),
    kinds: kind ? [kind] : undefined,
    cities: many(sp.city),
    colleges: many(sp.college),
    majors: many(sp.major),
    companies: many(sp.company),
    job: one(sp.job),
    interests: many(sp.interest),
    openTo: many(sp.open),
    gradYearMin: year(sp.from),
    gradYearMax: year(sp.to),
    sort: (one(sp.sort) as PeopleFilters["sort"]) ?? undefined,
  };
}

/** Directory search: words + filters (school, location, job, company, interests, class year, students/alumni). */
export function searchPeople(f: PeopleFilters = {}) {
  return read((sb) => searchPeopleWith(sb, f), [] as PersonHit[]);
}

export async function searchPeopleWith(sb: Sb, f: PeopleFilters) {
  return check(
    await sb.rpc("search_people", {
      p_q: f.q ?? null, p_kinds: f.kinds ?? null, p_cities: f.cities ?? null, p_colleges: f.colleges ?? null,
      p_majors: f.majors ?? null, p_companies: f.companies ?? null, p_job: f.job ?? null, p_interests: f.interests ?? null,
      p_open_to: f.openTo ?? null, p_grad_year_min: f.gradYearMin ?? null, p_grad_year_max: f.gradYearMax ?? null,
      p_near_lat: f.near?.lat ?? null, p_near_lng: f.near?.lng ?? null, p_radius_km: f.near ? (f.near.radiusKm ?? 50) : null,
      p_sort: f.sort ?? "relevance", p_lim: f.limit ?? 30, p_off: f.offset ?? 0,
    }),
  ) as PersonHit[];
}

/** Option lists and counts for directory filter dropdowns. */
export function directoryFacets() {
  return read(async (sb) => check(await sb.rpc("directory_facets")) as Facets, null as Facets | null);
}

/** "People you should meet", with human-readable reasons. kinds picks students and/or alumni. */
export function suggestPeople(kinds?: ProfileKind[], limit = 20) {
  return read(
    async (sb) => check(await sb.rpc("suggest_people", { p_kinds: kinds ?? null, p_lim: limit })) as Suggestion[],
    [] as Suggestion[],
  );
}

export type ProfileDetail = {
  profile: ProfileRow;
  badges: (BadgeRow & { awarded_at: string })[];
  groups: Pick<GroupRow, "id" | "name" | "topic" | "city" | "member_count">[];
  connection: ConnectionStatus;
  isMe: boolean;
};

export function getProfile(id: string) {
  return read(async (sb) => {
    const [p, badges, groups, me] = await Promise.all([
      sb.from("profiles").select("*").eq("id", id).maybeSingle(),
      sb.from("profile_badges").select("awarded_at, badge:badges(*)").eq("profile_id", id),
      sb.from("group_members").select("group:groups(id,name,topic,city,member_count)").eq("profile_id", id),
      sb.rpc("my_profile_id"),
    ]);
    const profile = check(p) as ProfileRow | null;
    if (!profile) return null;
    const myId = me.data as string | null;
    let connection: ConnectionStatus = "none";
    if (myId && myId !== id) {
      const c = check(
        await sb.from("connections").select("requester,status").in("requester", [myId, id]).in("addressee", [myId, id]).maybeSingle(),
      ) as { requester: string; status: string } | null;
      if (c) connection = c.status === "accepted" ? "accepted" : c.requester === myId ? "pending_out" : "pending_in";
    }
    /* eslint-disable @typescript-eslint/no-explicit-any */
    return {
      profile,
      badges: (check(badges) as any[]).map((b) => ({ ...b.badge, awarded_at: b.awarded_at })),
      groups: (check(groups) as any[]).map((g) => g.group).filter(Boolean),
      connection,
      isMe: myId === id,
    } satisfies ProfileDetail;
    /* eslint-enable @typescript-eslint/no-explicit-any */
  }, null as ProfileDetail | null);
}

/** The signed-in user's profile, or null (signed out, no profile yet, or demo mode). */
export function getMe() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return null;
    return check(await sb.from("profiles").select("*").eq("id", me).maybeSingle()) as ProfileRow | null;
  }, null as ProfileRow | null);
}

export type PersonCard = Pick<ProfileRow, "id" | "name" | "kind" | "avatar_url" | "grad_year" | "job_title" | "company" | "headline" | "major">;

/** Name cards for authors, commenters and thread members. */
export function peopleByIds(ids: string[]) {
  return read(async (sb) => {
    const uniq = [...new Set(ids)].filter(Boolean);
    if (!uniq.length) return {} as Record<string, PersonCard>;
    const rows = check(
      await sb.from("profiles").select("id,name,kind,avatar_url,grad_year,job_title,company,headline,major").in("id", uniq),
    ) as PersonCard[];
    return Object.fromEntries(rows.map((r) => [r.id, r]));
  }, {} as Record<string, PersonCard>);
}

/** The signed-in user's connection status with everyone they have a connection row with, keyed by profile id. */
export function myConnectionStatuses() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return {} as Record<string, ConnectionStatus>;
    const rows = check(
      await sb.from("connections").select("requester,addressee,status").or(`requester.eq.${me},addressee.eq.${me}`),
    ) as { requester: string; addressee: string; status: string }[];
    const out: Record<string, ConnectionStatus> = {};
    for (const c of rows) {
      if (c.status !== "accepted" && c.status !== "pending") continue;
      const other = c.requester === me ? c.addressee : c.requester;
      out[other] = c.status === "accepted" ? "accepted" : c.requester === me ? "pending_out" : "pending_in";
    }
    return out;
  }, {} as Record<string, ConnectionStatus>);
}

export type ProfileConnections = { total: number; mutual: number; preview: { id: string; name: string; avatar_url: string | null; kind: ProfileKind }[] };

/** Someone's connection count, how many you share, and a few faces. */
export function profileConnections(id: string) {
  return read(
    async (sb) => (check(await sb.rpc("profile_connections", { p_profile: id })) as ProfileConnections | null) ?? { total: 0, mutual: 0, preview: [] },
    { total: 0, mutual: 0, preview: [] } as ProfileConnections,
  );
}

/** Incoming connection requests for the signed-in user. */
export function connectionRequests() {
  return read(async (sb) => {
    const me = check(await sb.rpc("my_profile_id")) as string | null;
    if (!me) return [];
    return check(
      await sb.from("connections").select("requester, created_at, profile:profiles!connections_requester_fkey(id,name,headline,company,avatar_url,kind,grad_year,major,interests)")
        .eq("addressee", me).eq("status", "pending").order("created_at", { ascending: false }),
    );
  }, [] as unknown[]);
}
