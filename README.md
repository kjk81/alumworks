# AlumWorks

Alumni network for Georgia Tech: discover alumni and students, events and groups on a map, recurring meetups, "looking for people to do ___ with" posts,
opportunities posted by alumni, invites, and an inbox with notifications.
Next.js 16 (App Router) + Supabase (Postgres, PostGIS, RLS) + Vercel.

## Run it

```bash
npm install
npm run dev
```

With no env vars the app runs in **demo mode** on sample data (role switcher in the top bar, nothing is saved).

## Go live with Supabase

1. Create a Supabase project.
2. Paste `supabase/setup.sql` into the SQL editor and run it. It contains every migration in `supabase/migrations/` followed by the seed
   (or run the migrations with `supabase db push`, then `supabase/seed.sql`).
3. Enable pg_cron (Database > Extensions), then run `supabase/cron.sql`. It schedules recurring-meetup generation (daily) and "happening soon"
   notifications (hourly). Without it, neither runs.
4. Auth > URL Configuration: add `http://localhost:3000/auth/callback` and your Vercel URL + `/auth/callback`.
5. Copy `.env.example` to `.env.local` and fill it in. `SUPABASE_SERVICE_ROLE_KEY` is only needed for event and calendar imports and `/api/cron`.

Who can sign up:
- **Students** sign in with an `@gatech.edu` email (enforced by a database trigger).
- **Alumni** sign in with any email and give their student ID, last name and graduation year (self-reported for now; `profile_private.verified_at` is where verification will go).
- **Official** accounts (Alumni Relations) are created by an admin in the database.

Who can post:
- Discussions and "looking for people" posts: everyone.
- Opportunities and announcements: alumni and official accounts.
- A post goes to everyone or to your own kind (alumni-only, student-only). Official accounts can target anyone.

Seed profiles are unclaimed sample people (`user_id` is null). They never receive notifications.

## Backend layout

- `supabase/migrations/`
  - `0001`: reference tables (cities, colleges, interests, badges) and shared trigger helpers.
  - `0002`: profiles and connections.
  - `0003`: groups, events, recurring series, and invites.
  - `0004`: posts, comments, and reactions.
  - `0005`: inbox, notifications, and every notification side effect.
  - `0006`: search, map pins, and recommendations.
  - `0007`: fixes on top (calendar ownership, https-only links, `join_groups` failure reporting, series reschedules).
- `src/app/actions/*`: server actions for mutations. Each one is a no-op in demo mode.
- `src/lib/queries/*`: server-side reads, such as directory search, map pins, recommendations, event social proof, and the inbox.
- `src/lib/models.ts`: database row types. `src/lib/types.ts` plus `src/lib/compat.ts` adapt them to the current UI.
- `src/lib/import/*`: ICS feed sync for Luma and Google calendars, single event-link import, and geocoding.

## Tests

```bash
npm run test:unit   # fast, no network or database
npm run test:db     # Postgres integration tests against the local swarm-pg container
npm run test:all
```

The DB tests wipe and reload the `public` schema of the database in `SWARM_TEST_DB_URL` (localhost only). See [docs/test.md](docs/test.md).

## Background jobs

- `supabase/cron.sql` (pg_cron, required): rolls recurring meetups forward daily and sends "happening soon" notifications hourly.
- `/api/cron` (Vercel Cron, daily, the most often the Hobby plan allows): syncs subscribed calendars, least recently attempted first. It stops
  starting new feeds after 45 seconds so it finishes inside the 60-second limit, and the rest go first the next day. Set `CRON_SECRET` on the project.

## Deploy to Vercel

Import the repo, add the env vars above, deploy. Re-run the Auth URL step with the production URL.

`npm run seed:sql` regenerates `supabase/seed.sql` and `supabase/setup.sql` from `src/lib/seed.ts` and the migrations.
