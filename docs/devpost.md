# Inspiration

University alumni networks are large on paper and hard to use in practice. Students and graduates already share a school identity, but day-to-day connection is scattered across LinkedIn, email, group chats, and third-party event tools. Discovery depends on who you already know; opportunities and local communities are easy to miss.

Christopher Klaus’s **University Network** prompt asks how that shared connection can become real opportunity: students and alumni discovering the right people, accessing resources inside the network, and turning those relationships into impact outside the app.

We built **AlumWorks** as a concrete answer for **Georgia Tech**, with an eye toward other campuses. The hypothesis is that a **closed, school-scoped network**—combined with **structured identity** (student vs. alumni vs. official), **location-aware discovery**, and **lightweight paths to meet in person**—can move people from directory browsing to messaging, RSVPs, and recurring meetups more reliably than a generic professional graph.

Georgia Tech is our first deployment; the patterns (verification rules, audience targeting, map-based discovery, alumni-posted opportunities) are meant to transfer to any institution that already has a strong alumni base but weak tooling for local, intentional connection.

# The problem

| Angle (prompt) | Gap in the status quo |
|----------------|------------------------|
| Discover the right people | Search is global and noisy; “fellow alumni in my city” is a manual LinkedIn exercise. |
| Access resources | Jobs, mentorship, and introductions live in DMs and informal channels, not in a trust-bounded feed. |
| Real-world impact | Online connection rarely ships with time, place, and a low-friction RSVP. |

AlumWorks treats **networking** and **showing up together** as one product: find people and opportunities first; use groups, events, recurring meetups, and notifications to close the loop.

# What AlumWorks does

Judges can walk through the app in **demo mode** (sample data, role switcher in the top bar) or sign up against a live Supabase backend. The flows below map directly to the demo.

## Discover people

- **Directory search** with filters: college, city, job, company, interests, and student vs. alumni.
- **Map pins** for people, events, and groups (PostGIS-backed location queries).
- **Recommendations** with explicit reasons (shared interests, groups, mutual context—not opaque “you may know”).
- **Connections and messaging** with an inbox for threads, pending invites, and activity notifications.

## Access resources and opportunities

- **Posts**: discussions and “looking for people to do ___ with” (everyone); **opportunities and announcements** (alumni and official accounts only).
- **Audience controls**: broadcast to everyone, alumni-only, or student-only—so, for example, an internship post can target students without leaking to the open web.
- **Groups** with owners/admins; **events** with capacity, RSVPs, and invite links.
- **Calendar import**: subscribed Luma/Google ICS feeds and single event links, synced on a schedule so external meetups appear inside the network.

## Turn relationships into plans

- **Recurring meetup series** (weekly slots) with automatic roll-forward and reschedule handling for existing RSVPs.
- **Invites** to groups and events; **“happening soon”** nudges for events users care about.
- **Social proof on events**: who’s going, not just headcount—aligned with “find the right person at the right time.”

**Example paths for a demo walkthrough**

1. Student: filter directory by company/city → open profile → connect → message about a referral.
2. Alumni: post a student-only opportunity → student sees it in feed/inbox → replies or applies off-platform.
3. Any user: open map → join a nearby group or RSVP to a recurring series → receive a soon notification.

# How we built it

**Architecture.** Next.js 16 (App Router) UI with **server actions** for mutations and `src/lib/queries/*` for reads. **Supabase** provides auth, Postgres, **Row Level Security**, and security-definer RPCs for sensitive operations. **Realtime** supports messages and notifications. Deployed on **Vercel**; background work split between **pg_cron** (database) and **Vercel Cron** (calendar sync).

| Layer | Role |
|-------|------|
| Next.js 16 | App Router, server actions, demo mode when env is unset |
| PostgreSQL + PostGIS | Profiles, graph, posts, events; geo queries for map discovery |
| Supabase Auth + RLS | Per-role access; students cannot elevate to alumni in the database |
| pg_cron | Daily recurring-meetup generation; hourly “happening soon” notifications |
| Vercel Cron (`/api/cron`) | Daily calendar sync with a time budget so jobs finish within platform limits |

**Trust and identity (transferable to other schools)**

- **Students**: sign-in restricted to institutional email (e.g. `@gatech.edu`) via database enforcement.
- **Alumni**: any email plus self-reported student ID, last name, and graduation year; schema reserves `verified_at` for future verification.
- **Official** accounts (e.g. Alumni Relations): provisioned by admins; can target all audiences for announcements.

**Data model (high level).** Migrations cover reference data, profiles and connections, groups/events/recurring series, posts and reactions, inbox and notification side effects, then search/map/recommendations—documented in the repository README for reviewers who want implementation depth.

# Challenges

**Privacy vs. discoverability.** Meaningful local discovery requires location and profile visibility; we use discoverability flags and audience-scoped posts so users can participate without exposing everything to everyone.

**Recurring events.** Series that reschedule must move RSVPs coherently; rolling meetups forward on a schedule required coordinated SQL, cron jobs, and clear failure reporting when joins fail.

**Multiple roles, one product.** Students and alumni are peers in the UI; permissions differ by `kind` and by post type. Official accounts needed a separate onboarding path without forking the whole app.

**Calendar sync at cron scale.** Importing many ICS feeds in one run hit Vercel’s execution window; we prioritize least-recently-synced feeds and defer the rest to the next day—a practical constraint judges can relate to when shipping on hobby-tier infra.

# What we learned

- A **closed network** plus **visible school identity** is a simpler trust model than trying to replicate LinkedIn at campus scale.
- **Location and time** (map + events + nudges) matter as much as profiles for converting weak ties into meetups.
- **Inbox and notifications** are core product surface, not polish: invites, RSVP changes, and “soon” reminders are what make the graph feel alive.
- **Audience targeting** on opportunities is a small schema/product choice with outsized impact for student/alumni asymmetry—the heart of the University Network prompt.

# What's next

- **Verified alumni** beyond self-report, integrated with institutional records where available.
- **Richer recommendation explanations** and organizer tooling for official accounts (insights without exposing private DMs).
- **Deeper calendar and event partnerships** so the map reflects what alumni associations already run.
- **Second-campus pilot**: same RLS patterns and role model, swapped institutional email domain and branding—validating “model for other universities” without rebuilding the stack.

# Why it matters (Georgia Tech and beyond)

The bottleneck for many university networks is not lack of members but **friction**: finding the right peer, accessing opportunities inside the trust boundary, and agreeing on a time and place to act. AlumWorks encodes that pipeline in software—directory → opportunity → message → RSVP → recurring meetup—so the relationship can become impact.

Georgia Tech is the reference implementation; the design goal is a **reusable campus network layer** other schools can adopt with their own domains, verification, and alumni relations workflows.

# Try it

| Resource | Notes |
|----------|--------|
| Live demo | _[Add deployment URL]_ |
| Repository | _[Add GitHub URL]_ |
| Video | _[Add 2–3 min walkthrough: problem → map/directory → opportunity post → event RSVP]_ |

**Demo mode:** With no environment variables, `npm run dev` runs against **sample data**; use the **role switcher** to view student vs. alumni vs. official behavior without creating accounts.

**Live signup:** Students need an `@gatech.edu` email; alumni complete self-reported identity fields; see README for Supabase setup, pg_cron, and seed data.