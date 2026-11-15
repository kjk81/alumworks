# Swarm

Alumni network for Georgia Tech: events and groups on a map, a directory, instant interest chats, Send-to-all posts, recruiter access, and a swipe feed.
Next.js 16 (App Router) + Supabase + Vercel.

## Run it

```bash
npm install
npm run dev
```

With no env vars the app runs in **demo mode** on sample data (role switcher in the top bar, nothing is saved).

## Go live with Supabase

1. Create a Supabase project.
2. Run, in order, in the SQL editor (or `supabase db push`): `supabase/migrations/0001_init.sql`, `0002_groups_and_labels.sql`, then `supabase/seed.sql`.
3. Auth > URL Configuration: add `http://localhost:3000/auth/callback` and your Vercel URL + `/auth/callback`.
4. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
5. Realtime is already enabled for `messages` and `notifications` by the migration.

Students must sign in with an `@gatech.edu` email (enforced by a database trigger). Seed profiles are unclaimed sample people.

## Deploy to Vercel

Import the repo (root directory `app` if it is nested), add the two env vars above, deploy. Re-run step 3 with the production URL.

`npm run seed:sql` regenerates `supabase/seed.sql` from `src/lib/seed.ts`.
