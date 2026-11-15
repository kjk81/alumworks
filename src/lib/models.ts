// Database row and RPC result shapes (snake_case, as returned by Supabase).
// src/lib/types.ts is the current UI's view model; new UI should build on these.
import type { Audience, EventVisibility, JoinPolicy, OppType, PostKind, ProfileKind, Reaction } from "./vocab";

export type Prompt = { q: string; a: string };

export type CityRow = { code: string; name: string; lon: number; lat: number; tz: string };
export type CityStats = CityRow & { alumni: number; students: number; upcoming_events: number; groups: number };
export type InterestRow = { slug: string; label: string; category: string; icon: string };
export type CollegeRow = { code: string; name: string };
export type BadgeRow = { code: string; name: string; icon: string; description: string };

export type ProfileRow = {
  id: string;
  user_id: string | null;
  kind: ProfileKind;
  first_name: string;
  last_name: string;
  name: string;
  pronouns: string;
  avatar_url: string | null;
  headline: string;
  bio: string;
  job_title: string;
  company: string;
  industry: string;
  city: string | null;
  college: string | null;
  major: string;
  degree: string;
  grad_year: number | null;
  interests: string[];
  open_to: string[];
  down_for: string[];
  availability: string[];
  prompts: Prompt[];
  hometown: string;
  socials: Record<string, string>;
  discoverable: boolean;
  verified_at: string | null;
  onboarded_at: string | null;
  created_at: string;
};

export type GroupRow = {
  id: string;
  name: string;
  description: string;
  topic: string | null;
  tags: string[];
  city: string | null;
  lat: number | null;
  lng: number | null;
  audience: Audience;
  join_policy: JoinPolicy;
  cover_url: string | null;
  created_by: string | null;
  member_count: number;
  created_at: string;
};

export type EventRow = {
  id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string | null;
  venue_name: string;
  address: string;
  city: string | null;
  lat: number | null;
  lng: number | null;
  group_id: string | null;
  host_id: string | null;
  series_id: string | null;
  audience: Audience;
  visibility: EventVisibility;
  capacity: number | null;
  tags: string[];
  cover_url: string | null;
  source: "swarm" | "ics" | "link";
  external_url: string | null;
  external_uid: string | null;
  calendar_id: string | null;
  going_count: number;
  maybe_count: number;
  cancelled_at: string | null;
};

export type PostRow = {
  id: string;
  author_id: string;
  kind: PostKind;
  title: string;
  body: string;
  audience: Audience;
  city: string | null;
  group_id: string | null;
  event_id: string | null;
  opp_type: OppType | null;
  company: string | null;
  location_text: string | null;
  remote: boolean;
  apply_url: string | null;
  expires_at: string | null;
  activity: string | null;
  happens_at: string | null;
  like_count: number;
  comment_count: number;
  in_count: number;
  interested_count: number;
  created_at: string;
  /** Who hopped on an lfg post, attached by the posts queries (not a column). */
  joiners?: PostJoiner[];
};

export type PostJoiner = { id: string; name: string; avatar_url: string | null; kind: string };

export type CommentRow = { id: number; post_id: string; author_id: string; parent_id: number | null; body: string; created_at: string };

export type InviteRow = {
  id: string;
  inviter_id: string;
  invitee_id: string | null;
  token: string | null;
  event_id: string | null;
  group_id: string | null;
  message: string;
  status: "pending" | "accepted" | "declined";
  expires_at: string | null;
  created_at: string;
};

export type NotificationRow = {
  id: number;
  profile_id: string;
  type: string;
  title: string;
  body: string;
  icon: "mail" | "cal" | "users" | "send" | "bell";
  actor_id: string | null;
  event_id: string | null;
  group_id: string | null;
  post_id: string | null;
  thread_id: string | null;
  invite_id: string | null;
  link: string | null;
  is_new: boolean;
  created_at: string;
};

export type ConnectionStatus = "none" | "pending_out" | "pending_in" | "accepted";

// ---------- RPC results ----------
export type PersonHit = {
  id: string;
  name: string;
  kind: ProfileKind;
  headline: string;
  job_title: string;
  company: string;
  city: string | null;
  college: string | null;
  major: string;
  grad_year: number | null;
  avatar_url: string | null;
  interests: string[];
  open_to: string[];
  shared_interests: number;
  distance_km: number | null;
  rank: number;
};

export type Suggestion = Omit<PersonHit, "open_to" | "shared_interests" | "distance_km" | "rank"> & {
  score: number;
  shared_interests: string[];
  shared_groups: number;
  mutual_connections: number;
  reasons: string[];
};

export type Facets = {
  kinds: Record<string, number>;
  cities: { code: string; n: number }[];
  colleges: { code: string; n: number }[];
  companies: { name: string; n: number }[];
  majors: { name: string; n: number }[];
  interests: { slug: string; n: number }[];
  grad_years: { min: number | null; max: number | null };
};

export type SearchHit = {
  type: "person" | "group" | "event" | "post";
  id: string;
  title: string;
  subtitle: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  starts_at: string | null;
  rank: number;
};

export type Pin = {
  kind: "event" | "group" | "opportunity";
  id: string;
  title: string;
  lat: number;
  lng: number;
  city: string | null;
  starts_at: string | null;
  count: number;
  tags: string[];
  source: string;
};

/** "10 alumni are headed to X": counts plus a few faces (connections first). */
export type EventProof = {
  going: number;
  maybe: number;
  alumni_going: number;
  students_going: number;
  connections_going: number;
  group_mates_going: number;
  me: "going" | "maybe" | null;
  preview: { id: string; name: string; avatar_url: string | null; kind: ProfileKind; connection: boolean }[];
};

export type UpcomingEvent = Pick<
  EventRow,
  | "id" | "title" | "starts_at" | "ends_at" | "venue_name" | "address" | "city" | "lat" | "lng" | "group_id" | "source"
  | "external_url" | "tags" | "cover_url" | "going_count"
> & { series_id: string | null; distance_km: number | null; proof: EventProof | null };

export type GroupRec = Pick<GroupRow, "id" | "name" | "description" | "topic" | "tags" | "city" | "member_count" | "join_policy" | "audience"> & {
  score: number;
  friends: number;
  reasons: string[];
};

/** join_groups(): how many were joined, and why the rest failed (already-a-member is neither). */
export type JoinGroupsResult = { joined: number; failed: { group_id: string; error: string }[] };

export type EventRec = Pick<EventRow, "id" | "title" | "starts_at" | "city" | "lat" | "lng" | "group_id" | "tags" | "going_count"> & {
  score: number;
  reasons: string[];
  proof: EventProof | null;
};

export type InvitePreview = { event_id: string | null; group_id: string | null; title: string; starts_at: string | null; inviter_name: string; expired: boolean };

export type Reacted = { post_id: string; kind: Reaction };
