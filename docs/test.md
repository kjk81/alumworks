# Testing

Vitest, two projects. Behavior reference: [backend.md](backend.md).

| Command | Runs |
|---|---|
| `npm test` | unit, watch mode |
| `npm run test:unit` | unit once (no network, no DB, ~2 s) |
| `npm run test:db` | Postgres integration tests (needs the container) |
| `npm run test:all` | both |
| `npm run test:coverage` | unit with v8 coverage |

## Unit (`tests/unit/`)

`tests/setup/unit.ts` mocks `@/lib/supabase/env` (`isLive`, demo by default), `@/lib/supabase/server`, `@/lib/server/admin`, `@supabase/ssr`, `next/navigation` (`redirect` throws `RedirectSignal`), and `node:dns/promises`. Mocks reset before each test; timers, globals, and env are restored after.

Helpers in `tests/support/`:
- `asPersona("demo" | "signedOut" | "noProfile" | "student" | "alumni" | "official")` makes the app see that caller and returns `{sb, admin, me}`. Both clients are `FakeSupabase` instances.
- `FakeSupabase` records every call. Script responses with `onRpc(name, ok(x) | fail(msg) | fn)` and `onTable(table, res | (q) => res | undefined)`; the newest handler wins, and `undefined` falls through to older ones. Inspect calls with `rpcCalls()`, `queries(table, action)`, `filterValue(q, op, col)`, and `timeline()`.
- `stubFetch(routes)` (with redirect support) and `stubDns(table)` handle the import pipeline. The `ics`, `html`, and `builders` helpers build feeds, event pages, and typed rows.

**Adding a server action:** add one entry to `REGISTRY` in `tests/unit/actions/contract.test.ts`, giving the call, the expected RPC or table write, and the response. The completeness check fails until you do. The registry then covers demo mode, the no-profile case, exact params for each persona, and error passthrough.

`tests/unit/contracts/sql-sync.test.ts` fails if `vocab.ts` drifts from the SQL check constraints, or if `supabase/setup.sql` is stale. Run `npm run seed:sql` after any migration or seed change.

## Database (`tests/db/`)

These run against the local `supabase/postgres:15.8.1.085` container:

```
docker run -d --name swarm-pg -e POSTGRES_PASSWORD=postgres -p 54329:5432 supabase/postgres:15.8.1.085 postgres -D /etc/postgresql
```

- **URL:** `SWARM_TEST_DB_URL` (default `postgres://postgres:postgres@localhost:54329/postgres`). Only localhost is accepted, because the global setup **drops everything in `public`** and then loads `supabase/setup.sql`.
- **Isolation:** each test runs in a transaction that's rolled back, and each statement runs in its own savepoint. A failed call doesn't break the rest of the test.
- **Parallel runs:** give each run its own container and port (for example 54330 and up). Files within one run are serial on purpose, because concurrent transactions on shared seed rows would block each other.

```ts
const h = setupDb();
const w = world(h);
const stu = await w.student({ interests: ["tennis"] }); // signs up via create_my_profile (@gatech.edu email)
const alum = await w.alumni({ city: "SFO" });           // student ID + last name + grad year
const aisha = await w.claim("aisha");                   // act as a seed profile (now receives notifications)
await stu.rpc("rsvp", { p_event: E.beltline, p_status: "going" }); // scalar RPC
await stu.rows("search_people", { p_q: "robotics" });              // set-returning RPC
await expect(stu.update("profiles", { kind: "alumni" }, { id: stu.id })).rejects.toThrow("permission denied");
```

Actors run as `authenticated` with their own `auth.uid()`, so RLS, column grants, and definer checks apply. `w.admin` is postgres and bypasses them; `w.anon` is the anon role. Seed ids and builders (`G`, `E`, `SEED`, `makeGroup`, `makeEvent`, `connect`, `rsvpMany`) are in `tests/db/support/fixtures.ts`.

Gotchas:
- `now()` is fixed per test (it's the transaction start), so rows created in one test share `created_at`. Set timestamps with `w.admin.update` when order matters.
- Seed profiles are unclaimed and never get notifications. Seed `member_count` and `going_count` are display values, so assert counters on rows you create.
- New actors get badge notifications at signup, so filter `notifications()` by `type`.
- `bigint` ids come back as strings. Wrap jsonb arrays in `json(v)`.
- RLS filters reads silently (assert counts). Writes it blocks raise `new row violates row-level security policy`, and revoked access raises `permission denied`.
