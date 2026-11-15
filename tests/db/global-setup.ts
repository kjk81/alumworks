// Once per `vitest --project db` run: wipe `public` and load supabase/setup.sql (every migration + the seed).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { dbUrl } from "./support/url";

const RESET = `
do $$
declare r record;
begin
  for r in select table_name from information_schema.views where table_schema = 'public' loop
    execute format('drop view if exists public.%I cascade', r.table_name);
  end loop;
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  for r in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;`;

export default async function setup() {
  const url = dbUrl();
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(
      `Cannot reach the test database at ${url} (${(e as Error).message}). Start the swarm-pg container ` +
        "(supabase/postgres:15.8.1.085 on port 54329) or set SWARM_TEST_DB_URL.",
    );
  }
  try {
    await client.query(RESET);
    await client.query(readFileSync(resolve(import.meta.dirname, "../../supabase/setup.sql"), "utf8"));
  } catch (e) {
    throw new Error(`Loading supabase/setup.sql failed: ${(e as Error).message}`);
  } finally {
    await client.end();
  }
}
