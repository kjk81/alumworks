/** The test database. Defaults to the local swarm-pg container; never a remote host (the suite drops every table in `public`). */
export function dbUrl(): string {
  const raw = process.env.SWARM_TEST_DB_URL ?? "postgres://postgres:postgres@localhost:54329/postgres";
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`SWARM_TEST_DB_URL must point at localhost (got ${host}): the DB tests reset the public schema.`);
  }
  return raw;
}
