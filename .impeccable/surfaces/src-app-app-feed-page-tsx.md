---
version: 1
slug: "src-app-app-feed-page-tsx"
primary_target: "src/app/(app)/feed/page.tsx"
related_targets: ["src/app/(app)/layout.tsx","src/app/globals.css"]
---

# Swarm app shell (feed home)

Scope: the whole signed-in app (feed, people, opportunities, groups, events, map, inbox, profile, invite, onboarding, login). Mode: operate. Build path: code-led.

Audience and job: GT students and alumni. Networking first (find people, connect, message, answer opportunities, join groups), showing up second (events, recurring meetups, "looking for people" posts). Feed is the homepage; map is a secondary tab. Every backend action is reachable from the UI.

## Direction contract

THESIS: Swarm rides like the Ramblin' Wreck: a gold-enamel top bar, white body, black pinstripes. The feed is a running list of what Jackets are offering and asking, ruled by double pinstripes, not a stack of rounded cards. It refuses the LinkedIn grey-card feed.

OWN-WORLD: Wreck gold #EAAA00 owns the header, primary buttons and your own commitments. Black ink, white ground, warm-gold tint for avatars and selected states. Double black pinstripe (1px, 2px gap, 1px) divides posts and sections. Each post kind owns one hue in its label: opportunity blue, looking-for-people green, discussion ink, announcement deep gold. Josefin Sans caps, tracked, for labels and wordmark; Work Sans for everything you read. Square-ish 6px corners, 1.5px ink outlines on secondary buttons, Lucide icons.

STORY: You land on the feed, see who is hiring, asking and heading out, connect or message in one click, hop on a plan, and drift to people, groups and the map when you want more.

FIRST VIEWPORT: Gold header (wordmark left, Feed / People / Opportunities / Groups / Events / Map / Inbox, search right, bell and you). Three columns under the pinstripe: left 250px you plus your groups and what you're open to; center feed with the composer on top and posts below; right 340px people to meet with reasons and Connect, then this week's plans. Primary action: the composer and each post's own action.

FORM: Ramblin' Wreck enamel and pinstripe, signature move "Hop on": looking-for-people posts and events show filled seats (faces) plus a gold Hop on button that drops your face into the next seat. Position 7 of 7 on the third hand. seed:b5bb190b3217d0f3. Raises: one hue per post kind (from the acetate manual), one alert colour reserved for moved or cancelled (from the gate board), hierarchy by scale contrast (from the type specimen).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Mascot asset does not exist yet; no stand-in illustration.
- Demo mode (no Supabase env) shows empty states; the local Supabase stack is the test bed.
