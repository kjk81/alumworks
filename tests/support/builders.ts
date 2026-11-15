// Typed row factories. Defaults are valid rows; pass only what the test cares about.
import type { CityRow, EventRow, GroupRow, InviteRow, NotificationRow, PostRow, ProfileRow } from "@/lib/models";

const T0 = "2026-11-15T12:00:00.000Z";

export const profileRow = (o: Partial<ProfileRow> = {}): ProfileRow => {
  const first = o.first_name ?? "Riley";
  const last = o.last_name ?? "Chen";
  return {
    id: "p1", user_id: null, kind: "alumni", first_name: first, last_name: last, name: `${first} ${last}`.trim(), pronouns: "", avatar_url: null,
    headline: "", bio: "", job_title: "", company: "", industry: "", city: "ATL", college: "computing", major: "Computer Science", degree: "",
    grad_year: 2020, interests: [], open_to: [], down_for: [], availability: [], prompts: [], hometown: "", socials: {}, discoverable: true,
    verified_at: null, onboarded_at: null, created_at: T0, ...o,
  };
};

export const groupRow = (o: Partial<GroupRow> = {}): GroupRow => ({
  id: "g1", name: "Run Club", description: "", topic: "running", tags: [], city: "ATL", lat: 33.75, lng: -84.39, audience: "all", join_policy: "open",
  cover_url: null, created_by: "p1", member_count: 1, created_at: T0, ...o,
});

export const eventRow = (o: Partial<EventRow> = {}): EventRow => ({
  id: "e1", title: "Beltline Run", description: "", starts_at: "2026-11-20T23:30:00.000Z", ends_at: null, venue_name: "", address: "", city: "ATL",
  lat: 33.75, lng: -84.39, group_id: null, host_id: "p1", series_id: null, audience: "all", visibility: "public", capacity: null, tags: [],
  cover_url: null, source: "swarm", external_url: null, external_uid: null, calendar_id: null, going_count: 1, maybe_count: 0, cancelled_at: null, ...o,
});

export const postRow = (o: Partial<PostRow> = {}): PostRow => ({
  id: "post1", author_id: "p1", kind: "discussion", title: "Hello", body: "", audience: "all", city: null, group_id: null, event_id: null,
  opp_type: null, company: null, location_text: null, remote: false, apply_url: null, expires_at: null, activity: null, happens_at: null,
  like_count: 0, comment_count: 0, in_count: 0, interested_count: 0, created_at: T0, ...o,
});

export const notificationRow = (o: Partial<NotificationRow> = {}): NotificationRow => ({
  id: 1, profile_id: "p1", type: "post", title: "New post", body: "", icon: "bell", actor_id: null, event_id: null, group_id: null, post_id: null,
  thread_id: null, invite_id: null, link: null, is_new: true, created_at: T0, ...o,
});

export const inviteRow = (o: Partial<InviteRow> = {}): InviteRow => ({
  id: "inv1", inviter_id: "p1", invitee_id: "p2", token: null, event_id: "e1", group_id: null, message: "", status: "pending", expires_at: null,
  created_at: T0, ...o,
});

export const ATL: CityRow = { code: "ATL", name: "Atlanta", lon: -84.39, lat: 33.75, tz: "America/New_York" };
export const SFO: CityRow = { code: "SFO", name: "Bay Area", lon: -122.3, lat: 37.7, tz: "America/Los_Angeles" };
export const cityMap = (...rows: CityRow[]) => new Map(rows.map((c) => [c.code, c]));
