# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Georgia Tech students and alumni, equally. A student wants to find an alum at a company they're curious about, get a referral, or land a mentor. An alum wants to hire from Tech, meet the other Jackets in their industry or new city, and find a group to belong to. Both arrive with a concrete intent ("who works at Helio Robotics?", "anyone want to play chess this week?") and often on a phone.

## Product Purpose

Swarm is Georgia Tech's alumni network, in two jobs, in this order:

1. **Networking (primary).** Find fellow Jackets by school, city, job, company, interests and class year; connect; message; see opportunities (jobs, internships, referrals, mentorship) posted by alumni; join alumni groups.
2. **Showing up in person (secondary).** Groups, recurring meetups, events with signup lists, and "looking for people to do ___ with" posts turn those connections into plans with a time and a place.

Success is connections made (requests accepted, threads started, opportunities answered) and those connections showing up together.

## Positioning

Think Harvard's alumni network, but cool: the reach and credibility of an institutional alumni directory, without the stiffness. A closed network of one school's students and alumni where the directory is alive: people show what they're open to (mentoring, coffee, hiring, referrals), suggestions come with real reasons (shared interests, groups, mutual connections), and social proof is specific ("10 alumni are headed to X at 3:30"). Outside events (Luma, Google Calendar) are pulled in so the network sees what's already happening.

## Operating Context

- Sign-up: students with an `@gatech.edu` email (enforced in the database); alumni with any email plus student ID, last name and graduation year (self-reported for now). Official Alumni Relations accounts are created by an admin.
- Onboarding recommends groups to join (Substack / GroupMe style) based on interests and city.
- Posts: discussions and "looking for people" posts by anyone; opportunities and announcements by alumni and official accounts. Audience can be everyone, alumni-only or student-only.
- Inbox: direct threads, notifications (invites, RSVPs, event moves and cancellations, "happening soon"), and pending invites to groups and events.
- Background jobs: pg_cron rolls recurring meetups forward and sends "happening soon" notifications; a daily Vercel cron syncs subscribed calendars.

## Capabilities and Constraints

- Stack: Next.js 16 App Router (`proxy.ts` instead of middleware) and Supabase (Postgres, PostGIS, RLS, security-definer RPCs, realtime on messages and notifications). Server actions in `src/app/actions/*`, reads in `src/lib/queries/*`.
- Discovery filters: school/college, city/location, job, company, interests, and student vs. alumni. Full-text and fuzzy word search. Map pins for people, events and groups.
- Groups with owners/admins, recurring series (weekly slots with RSVPs that move when rescheduled), events with capacity, invites and invite links, Luma/ICS and single event-link import.
- Recommendations: suggested people with reasons, recommended groups and events.
- Badges and casual, fun profiles (socials, interests, "currently" fields).
- All user-supplied links must be https.
- Undecided: mascot and its use; real verification of alumni identity.
- Current use is a demo. Polish where people look; don't build for scale.

## Brand Commitments

- Name: Swarm (a Georgia Tech Yellow Jackets reference). Strong theming and a mascot are planned; the mascot asset does not exist yet.
- Reference point (craft and credibility, not look): Harvard's alumni network, made cool.

## Evidence on Hand

- Sample people, groups, events and posts in `src/lib/seed.ts`, loaded into the database by `supabase/seed.sql`. Seed profiles are unclaimed sample people.
- No real users, testimonials, attendance numbers or press. Do not invent member counts or outcomes beyond what the database returns.

## Product Principles

1. People first. Every screen should end in a next step with a person: connect, message, apply, or show up together.
2. Show who, not just what: who's hiring, who's going, who you have in common. Specific social proof beats totals.
3. Students and alumni are peers; filters distinguish them, the interface doesn't rank them.
4. Low-commitment first steps: join, RSVP, or say "I'm in" in one tap; reversible.
5. Trust the closed network: real names and the school connection are the safety model, so make them visible.
