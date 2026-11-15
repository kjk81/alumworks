// Shared vocabulary for the database enums (mirrors the check constraints in supabase/migrations).

export const PROFILE_KINDS = ["student", "alumni", "official"] as const;
export const AUDIENCES = ["all", "student", "alumni"] as const;
export const POST_KINDS = ["opportunity", "discussion", "lfg", "announcement"] as const;
export const OPP_TYPES = ["full-time", "internship", "co-op", "part-time", "contract", "mentorship", "referral", "volunteer", "other"] as const;
export const REACTIONS = ["like", "in", "interested"] as const;
export const RSVP = ["going", "maybe", "none"] as const;
export const EVENT_VISIBILITY = ["public", "group", "private"] as const;
export const JOIN_POLICIES = ["open", "invite"] as const;

/** open_to slugs. Students read these as "looking for", alumni as "offering". */
export const OPEN_TO: Record<string, string> = {
  mentoring: "Mentoring",
  coffee: "Coffee",
  hiring: "Hiring",
  referrals: "Referrals",
  investing: "Investing",
  internship: "Internship",
  "co-op": "Co-op",
  "full-time": "Full-time",
};

export type ProfileKind = (typeof PROFILE_KINDS)[number];
export type Audience = (typeof AUDIENCES)[number];
export type PostKind = (typeof POST_KINDS)[number];
export type OppType = (typeof OPP_TYPES)[number];
export type Reaction = (typeof REACTIONS)[number];
export type RsvpStatus = (typeof RSVP)[number];
export type EventVisibility = (typeof EVENT_VISIBILITY)[number];
export type JoinPolicy = (typeof JOIN_POLICIES)[number];

/** Same rule as public.slugify(): "Board games" -> "board-games". */
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Fallback label for a slug that isn't in the interests table. */
export const unslug = (s: string) => {
  const t = s.replace(/-/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
