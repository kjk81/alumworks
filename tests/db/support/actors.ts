// Simulated Supabase callers against the real schema. An Actor runs every statement as the `authenticated` role
// with its own auth.uid(), so RLS, column grants and security-definer checks apply exactly as through PostgREST.
//
//   const w = world(h);
//   const alice = await w.alumni({ first_name: "Alice", interests: ["tennis"] });
//   await alice.rpc("connect", { p_other: "priya" });                   // scalar RPC -> value
//   const hits = await alice.rows("search_people", { p_q: "robotics" }); // set-returning RPC -> rows
//   await alice.update("profiles", { headline: "Hi" }, { id: alice.id }); // RLS-filtered: returns updated rows
import { randomUUID } from "node:crypto";
import type { Db } from "./db";

type Identity = { role: "authenticated"; userId: string } | { role: "anon" } | null;
export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Column filters: a value means `=`, an array means `= any(...)`, null means `is null`. */
export type Where = Record<string, unknown>;

const IDENT = /^[a-z_][a-z0-9_]*$/;
const ident = (s: string) => {
  if (!IDENT.test(s)) throw new Error(`Not a plain identifier: ${s}`);
  return `"${s}"`;
};

/** Pass jsonb values (especially JSON arrays, which pg would otherwise send as Postgres arrays). */
export const json = (v: unknown) => ({ toPostgres: () => JSON.stringify(v) });

function whereSql(where: Where, params: unknown[]) {
  const parts = Object.entries(where).map(([k, v]) => {
    if (v === null) return `${ident(k)} is null`;
    params.push(v);
    return Array.isArray(v) ? `${ident(k)} = any($${params.length})` : `${ident(k)} = $${params.length}`;
  });
  return parts.length ? ` where ${parts.join(" and ")}` : "";
}

export class Caller {
  constructor(protected readonly h: { db: Db }, private readonly identity: Identity) {}

  /** Raw SQL as this caller. */
  async sql<R extends Row = Row>(text: string, params: unknown[] = []): Promise<R[]> {
    await this.h.db.become(this.identity);
    return (await this.h.db.query<R>(text, params)).rows;
  }

  private call(fn: string, args: Record<string, unknown>) {
    const keys = Object.keys(args);
    const list = keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(", ");
    return { expr: `public.${ident(fn)}(${list})`, params: keys.map((k) => args[k]) };
  }

  /** Scalar RPC (text, boolean, int, jsonb; void comes back as ""). Args use the SQL parameter names: `{ p_event: "i0" }`. */
  async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { expr, params } = this.call(fn, args);
    const [row] = await this.sql<{ v: T }>(`select ${expr} as v`, params);
    return row.v;
  }

  /** Set-returning RPC (`returns table` / `setof`). */
  async rows<R extends Row = Row>(fn: string, args: Record<string, unknown> = {}): Promise<R[]> {
    const { expr, params } = this.call(fn, args);
    return this.sql<R>(`select * from ${expr}`, params);
  }

  async select<R extends Row = Row>(table: string, where: Where = {}, opts: { columns?: string; order?: string } = {}): Promise<R[]> {
    const params: unknown[] = [];
    const order = opts.order ? ` order by ${opts.order}` : "";
    return this.sql<R>(`select ${opts.columns ?? "*"} from public.${ident(table)}${whereSql(where, params)}${order}`, params);
  }

  async one<R extends Row = Row>(table: string, where: Where): Promise<R | undefined> {
    return (await this.select<R>(table, where))[0];
  }

  async count(table: string, where: Where = {}): Promise<number> {
    const params: unknown[] = [];
    const [row] = await this.sql<{ n: number }>(`select count(*)::int as n from public.${ident(table)}${whereSql(where, params)}`, params);
    return row.n;
  }

  /** Inserts one or more rows. `returning: false` for tables the caller may write but not read back. */
  async insert<R extends Row = Row>(table: string, rows: Row | Row[], opts: { returning?: boolean } = {}): Promise<R[]> {
    const list = Array.isArray(rows) ? rows : [rows];
    const cols = Object.keys(list[0]);
    const params: unknown[] = [];
    const values = list.map((r) => `(${cols.map((c) => (params.push(r[c]), `$${params.length}`)).join(", ")})`).join(", ");
    const ret = opts.returning === false ? "" : " returning *";
    return this.sql<R>(`insert into public.${ident(table)} (${cols.map(ident).join(", ")}) values ${values}${ret}`, params);
  }

  /** Returns the rows actually updated (RLS silently filters the rest). */
  async update<R extends Row = Row>(table: string, patch: Row, where: Where): Promise<R[]> {
    const params: unknown[] = [];
    const set = Object.entries(patch).map(([k, v]) => (params.push(v), `${ident(k)} = $${params.length}`)).join(", ");
    return this.sql<R>(`update public.${ident(table)} set ${set}${whereSql(where, params)} returning *`, params);
  }

  /** Returns the rows actually deleted. */
  async delete<R extends Row = Row>(table: string, where: Where): Promise<R[]> {
    const params: unknown[] = [];
    return this.sql<R>(`delete from public.${ident(table)}${whereSql(where, params)} returning *`, params);
  }
}

/** A signed-in user. `id` is their profile id (null until they have one). */
export class Actor extends Caller {
  constructor(h: { db: Db }, readonly userId: string, readonly email: string, public id: string, readonly kind: string | null) {
    super(h, { role: "authenticated", userId });
  }
  /** Their notifications, newest first (read as themselves, through RLS). */
  notifications(where: Where = {}) {
    return this.select("notifications", where, { order: "id desc" });
  }
  badges() {
    return this.select("profile_badges", { profile_id: this.id }, { columns: "badge", order: "badge" }).then((r) => r.map((x) => x.badge as string));
  }
}

/** create_my_profile params (without the p_ prefix); anything else is applied afterwards with an admin update. */
export type ProfileOpts = {
  first_name?: string; last_name?: string; grad_year?: number | null; student_id?: string | null; city?: string | null;
  college?: string | null; major?: string; headline?: string; job_title?: string; company?: string; interests?: string[];
  email?: string;
} & Row;

const CREATE_KEYS = ["first_name", "last_name", "grad_year", "student_id", "city", "college", "major", "headline", "job_title", "company", "interests"];
let seq = 0;

export function world(h: { db: Db }) {
  const admin = new Caller(h, null);
  const anon = new Caller(h, { role: "anon" });

  /** A signed-in auth user with no profile yet. */
  async function user(email = `user${++seq}-${randomUUID().slice(0, 8)}@example.test`): Promise<Actor> {
    const id = randomUUID();
    await admin.sql("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    return new Actor(h, id, email, null as unknown as string, null);
  }

  async function signUp(kind: "student" | "alumni", defaults: ProfileOpts, o: ProfileOpts): Promise<Actor> {
    const all = { ...defaults, ...o };
    const u = await user(all.email);
    const args: Row = { p_kind: kind };
    const extra: Row = {};
    for (const [k, v] of Object.entries(all)) {
      if (k === "email") continue;
      if (CREATE_KEYS.includes(k)) args[`p_${k}`] = v;
      else extra[k] = v;
    }
    const id = await u.rpc<string>("create_my_profile", args);
    if (Object.keys(extra).length) await admin.update("profiles", extra, { id });
    return new Actor(h, u.userId, u.email, id, kind);
  }

  return {
    admin,
    anon,
    user,
    /** A current student (@gatech.edu email) in Atlanta. */
    student(o: ProfileOpts = {}) {
      const n = ++seq;
      return signUp("student", { email: `stu${n}-${randomUUID().slice(0, 8)}@gatech.edu`, first_name: "Test", last_name: `Student${n}`, city: "ATL", grad_year: 2028, college: "computing", major: "Computer Science" }, o);
    },
    /** A graduate (student ID, last name, past grad year) in Atlanta. */
    alumni(o: ProfileOpts = {}) {
      const n = ++seq;
      return signUp("alumni", { first_name: "Test", last_name: `Alum${n}`, city: "ATL", grad_year: 2015, student_id: String(903000000 + n), college: "computing", major: "Computer Science" }, o);
    },
    /** An official account (Alumni Relations style). These can't sign up, so they're inserted as admin. */
    async official(o: Row = {}): Promise<Actor> {
      const u = await user(`official${++seq}@gatech.edu`);
      const [p] = await admin.insert("profiles", { user_id: u.userId, kind: "official", first_name: "Official", ...o });
      return new Actor(h, u.userId, u.email, p.id, "official");
    },
    /** Signs in as a seed profile (e.g. "aisha"). Claimed profiles receive notifications; unclaimed ones never do. */
    async claim(profileId: string): Promise<Actor> {
      const u = await user(`${profileId}-${randomUUID().slice(0, 8)}@gatech.edu`);
      const [p] = await admin.update("profiles", { user_id: u.userId }, { id: profileId });
      if (!p) throw new Error(`No seed profile ${profileId}`);
      return new Actor(h, u.userId, u.email, profileId, p.kind);
    },
  };
}

export type World = ReturnType<typeof world>;
