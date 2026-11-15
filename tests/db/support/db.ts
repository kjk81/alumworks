// One connection per test file. Each test runs in a transaction that is rolled back, and every statement runs in
// its own savepoint, so a failing call doesn't poison the rest of the test:
//   await expect(alice.rpc("rsvp", { p_event: "nope", p_status: "going" })).rejects.toThrow("Event not found");
//
// now() is the transaction start time, so it is the same for every statement in a test. Rows created in one test
// share created_at / joined_at; set timestamps explicitly (as admin) when a test depends on their order.
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { dbUrl } from "./url";

// `date` columns as "YYYY-MM-DD" strings, not JS Dates at the test machine's local midnight.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export type Params = unknown[];

export class Db {
  private n = 0;
  constructor(readonly client: pg.Client) {}

  /** Runs `sql` inside a savepoint; on error the savepoint is rolled back and the error rethrown. */
  async query<R extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: Params = []): Promise<pg.QueryResult<R>> {
    const sp = `sp_${++this.n}`;
    await this.client.query(`savepoint ${sp}`);
    try {
      const res = await this.client.query<R>(sql, params);
      await this.client.query(`release savepoint ${sp}`);
      return res;
    } catch (e) {
      await this.client.query(`rollback to savepoint ${sp}`);
      throw e;
    }
  }

  /** Sets who the next statements run as: a Supabase user (`authenticated`), `anon`, or the superuser (null). */
  async become(as: { role: "authenticated"; userId: string } | { role: "anon" } | null) {
    await this.client.query("reset role");
    const sub = as?.role === "authenticated" ? as.userId : "";
    const claims = as ? JSON.stringify({ sub: sub || undefined, role: as.role }) : "";
    await this.client.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [sub, claims]);
    if (as) await this.client.query(`set local role ${as.role}`);
  }
}

/**
 * Call at the top of a DB test file. Returns a handle whose `.db` is valid inside tests and hooks.
 * Each test gets a fresh transaction on the freshly seeded schema.
 */
export function setupDb() {
  const handle = {} as { db: Db };
  let client: pg.Client;
  beforeAll(async () => {
    client = new pg.Client({ connectionString: dbUrl() });
    await client.connect();
    handle.db = new Db(client);
  });
  beforeEach(async () => {
    await client.query("begin");
  });
  afterEach(async () => {
    await client.query("rollback");
  });
  afterAll(async () => {
    await client?.end();
  });
  return handle;
}
