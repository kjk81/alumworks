// Seed ids (from src/lib/seed.ts, the same data as supabase/seed.sql) and scenario builders.
// Every seed profile is unclaimed (user_id null), so seed people never receive notifications; use world.claim() for that.
import { ATTENDEES, EVENTS, GROUP_MEMBERS, GROUPS, PEOPLE, POSTS, SERIES } from "@/lib/seed";
import type { Actor, Row } from "./actors";

export const SEED = {
  official: "ar",
  alumni: PEOPLE.filter((p) => p.kind === "alumni").map((p) => p.id),
  students: PEOPLE.filter((p) => p.kind === "student").map((p) => p.id),
  people: PEOPLE,
  groups: GROUPS,
  events: EVENTS,
  series: SERIES,
  posts: POSTS,
  groupMembers: GROUP_MEMBERS,
  attendees: ATTENDEES,
};

/** Seed groups. Owners: tennis/pickleball aisha, climbing s1, nycRunning/nycChess omar, austinBoardGames jules. */
export const G = {
  tennis: "i3", // ATL; members ben, s3, omar; chat tg-i3 with two messages; series s-tennis
  climbing: "i4", // ATL; members s4, nina; series s-climb
  bayFounders: "i7", // SFO; owner lena
  nycRunning: "i10", // NYC; member lena; series s-run
  pnwHikers: "i13", // SEA; owner priya; member mei
  austinBoardGames: "i16", // AUS; series s-games
  bostonRowing: "i18", // BOS; no owner
  pickleball: "i35", // ATL; members s3, s5; series s-pickle
  nycChess: "i36", // NYC; series s-chess
} as const;

/** Seed one-off events (days from today at local time). Display going_count is overwritten by the seed. */
export const E = {
  beltline: "i0", // ATL +5d 18:30, host ar; going s1, s2, s5, aisha
  foundersFireside: "i1", // ATL +16d, host lena
  resumeReview: "i2", // ATL +18d, host aisha; going s4, s6
  bayRobotics: "i5", // SFO +6d, no host
  seattleMixer: "i11", // SEA +5d, host dana; going priya, mei
  virginiaSocial: "i19", // DCA +28d, host marcus; going ben; lfg post p3
} as const;

export const inDays = (n: number, from = Date.now()) => new Date(from + n * 864e5).toISOString();

export async function makeGroup(owner: Actor, o: Row = {}): Promise<string> {
  return owner.rpc<string>("create_group", { p_name: "Test Group", p_city: "ATL", ...o });
}

export async function makeEvent(host: Actor, o: Row = {}): Promise<string> {
  return host.rpc<string>("create_event", { p_title: "Test Event", p_starts_at: inDays(3), p_city: "ATL", ...o });
}

/** Mutual connection (a requests, b accepts). */
export async function connect(a: Actor, b: Actor | string) {
  if (typeof b === "string") throw new Error("connect() needs two actors; seed profiles can't accept (use world.claim)");
  await a.rpc("connect", { p_other: b.id });
  await b.rpc("connect", { p_other: a.id });
}

export async function rsvpMany(event: string, actors: Actor[], status: "going" | "maybe" | "none" = "going") {
  for (const a of actors) await a.rpc("rsvp", { p_event: event, p_status: status });
}
