// Single source of truth for demo data, in database shape (models.ts).
// Demo mode maps it through compat.ts; `npm run seed:sql` turns it into supabase/seed.sql.
// Times are relative ("5 days from now at 6:30 PM local"), so the seed never goes stale.
import { toEventItem, toGroupItem, toJobItem, toPerson, toPost, type Cities, type PersonSrc, type PostSrc } from "./compat";
import type { CityRow, CollegeRow, InterestRow } from "./models";
import { addDays, atLocal, localYmd, weekdayOf } from "./time";
import type { Notif, Snapshot, Thread } from "./types";
import type { Audience, OppType, PostKind } from "./vocab";

// ---------- vocabulary ----------
const C = (code: string, name: string, lon: number, lat: number, tz: string, alumni: number) => ({ code, name, lon, lat, tz, alumni });

/** `alumni` is a display estimate for demo mode only; live mode counts real profiles (city_stats). */
export const CITIES: (CityRow & { alumni: number })[] = [
  C("ATL", "Atlanta", -84.39, 33.75, "America/New_York", 3400),
  C("SFO", "Bay Area", -122.3, 37.7, "America/Los_Angeles", 2100),
  C("NYC", "New York", -74.0, 40.71, "America/New_York", 1800),
  C("SEA", "Seattle", -122.33, 47.6, "America/Los_Angeles", 900),
  C("LAX", "Los Angeles", -118.24, 34.05, "America/Los_Angeles", 640),
  C("AUS", "Austin", -97.74, 30.27, "America/Chicago", 700),
  C("DCA", "Arlington, VA", -77.1, 38.88, "America/New_York", 600),
  C("CHI", "Chicago", -87.63, 41.88, "America/Chicago", 520),
  C("BOS", "Boston", -71.06, 42.36, "America/New_York", 450),
  C("CLT", "Charlotte", -80.84, 35.23, "America/New_York", 420),
  C("DEN", "Denver", -104.99, 39.74, "America/Denver", 380),
  C("TOR", "Toronto", -79.38, 43.65, "America/Toronto", 310),
  C("MIA", "Miami", -80.19, 25.77, "America/New_York", 260),
  C("VAN", "Vancouver", -123.12, 49.28, "America/Vancouver", 190),
];
const CITY_MAP: Cities = new Map(CITIES.map((c) => [c.code, c]));
const city = (code: string) => CITY_MAP.get(code)!;

export const COLLEGES: CollegeRow[] = [
  { code: "computing", name: "College of Computing" },
  { code: "engineering", name: "College of Engineering" },
  { code: "sciences", name: "College of Sciences" },
  { code: "business", name: "Scheller College of Business" },
  { code: "design", name: "College of Design" },
  { code: "liberal-arts", name: "Ivan Allen College of Liberal Arts" },
];

const I = (slug: string, label: string, category: string, icon: string): InterestRow => ({ slug, label, category, icon });
export const INTERESTS: InterestRow[] = [
  I("tennis", "Tennis", "sport", "🎾"),
  I("pickleball", "Pickleball", "sport", "🏓"),
  I("running", "Running", "sport", "🏃"),
  I("climbing", "Climbing", "sport", "🧗"),
  I("hiking", "Hiking", "sport", "🥾"),
  I("rowing", "Rowing", "sport", "🚣"),
  I("surf", "Surf", "sport", "🏄"),
  I("basketball", "Basketball", "sport", "🏀"),
  I("soccer", "Soccer", "sport", "⚽"),
  I("cycling", "Cycling", "sport", "🚴"),
  I("board-games", "Board games", "hobby", "🎲"),
  I("chess", "Chess", "hobby", "♟️"),
  I("photography", "Photography", "hobby", "📷"),
  I("music", "Music", "hobby", "🎸"),
  I("gaming", "Gaming", "hobby", "🎮"),
  I("food", "Food", "social", "🌮"),
  I("coffee", "Coffee", "social", "☕"),
  I("social", "Social", "social", "🎉"),
  I("game-day", "Game day", "social", "🐝"),
  I("founders", "Founders", "career", "🚀"),
  I("career", "Career", "career", "💼"),
  I("finance", "Finance", "career", "📈"),
  I("design", "Design", "career", "🎨"),
  I("policy", "Policy", "career", "🏛️"),
  I("robotics", "Robotics", "passion", "🤖"),
  I("volunteering", "Volunteering", "passion", "🤝"),
];
const LABELS = new Map(INTERESTS.map((i) => [i.slug, i.label]));

// ---------- people ----------
export type SeedProfile = PersonSrc & { college: string | null; down_for: string[] };

const prompt = (q: string, a: string) => (q ? [{ q, a }] : []);
const A = (id: string, name: string, job: string, co: string, c: string, yr: number, maj: string, college: string, int: string[], open: string[], q: string, a: string, down: string[] = []): SeedProfile => {
  const [first_name, ...rest] = name.split(" ");
  return { id, kind: "alumni", first_name, last_name: rest.join(" "), headline: "", job_title: job, company: co, city: c, grad_year: yr, major: maj, college, interests: int, open_to: open, prompts: prompt(q, a), down_for: down };
};
const S = (id: string, name: string, c: string, yr: number, maj: string, college: string, int: string[], open: string[], q: string, a: string, down: string[] = []): SeedProfile => ({
  ...A(id, name, "", "", c, yr, maj, college, int, open, q, a, down),
  kind: "student",
});

export const PEOPLE: SeedProfile[] = [
  { id: "ar", kind: "official", first_name: "Alumni Relations", last_name: "", headline: "Official account", job_title: "", company: "", city: "ATL", grad_year: null, major: "", college: null, interests: [], open_to: [], prompts: [], down_for: [] },
  A("priya", "Priya Raman", "Perception Lead", "Helio Robotics", "SEA", 2018, "Computer Science", "computing", ["robotics", "tennis", "hiking"], ["mentoring", "coffee"], "Best GT memory", "Finishing a robotics demo at 3 AM and watching it work on the first try.", ["hiking", "tennis"]),
  A("dana", "Dana Whitfield", "Talent Partner", "Helio Robotics", "SEA", 2012, "Industrial Engineering", "engineering", ["running", "food"], ["hiring", "referrals"], "Hot take", "Your portfolio matters more than your GPA."),
  A("marcus", "Marcus Bell", "Policy Analyst", "Northwind Labs", "DCA", 2015, "Public Policy", "liberal-arts", ["board-games", "hiking", "policy"], ["mentoring"], "Two truths and a lie", "I have visited 31 national parks. I never failed a class. I once won a hot dog contest.", ["board-games", "social"]),
  A("sam", "Sam Ortiz", "Engineering Manager", "Brightloop", "TOR", 2013, "Computer Science", "computing", ["climbing", "founders"], ["hiring", "coffee"], "I will always reply to", "A short message that says exactly what you want to learn."),
  A("lena", "Lena Park", "Founder and CEO", "Cobalt Health", "SFO", 2016, "Biomedical Engineering", "engineering", ["founders", "running"], ["mentoring", "investing"], "Best advice I got", "Ship the ugly version on Friday.", ["running"]),
  A("omar", "Omar Haddad", "Quant Researcher", "Meridian Capital", "NYC", 2017, "Mathematics", "sciences", ["board-games", "tennis", "finance"], ["coffee"], "Ask me about", "Why most backtests lie, and how to catch them.", ["tennis", "chess"]),
  A("jules", "Jules Moreau", "Product Designer", "Brightloop", "AUS", 2020, "Industrial Design", "design", ["food", "photography", "design"], ["mentoring"], "Best GT memory", "Studio all-nighters with takeout on the floor.", ["food"]),
  A("nina", "Nina Kowalski", "Hardware Engineer", "Orbital Works", "DEN", 2019, "Electrical Engineering", "engineering", ["climbing", "hiking"], ["coffee", "hiring"], "Two truths and a lie", "I soldered my first board at 11. I hate mountains. I speak three languages.", ["climbing"]),
  A("theo", "Theo Grant", "Data Scientist", "Cobalt Health", "BOS", 2021, "Computer Science", "computing", ["running", "robotics"], ["mentoring"], "Hot take", "Clean data beats a clever model."),
  A("aisha", "Aisha Bello", "Staff Engineer", "Northwind Labs", "ATL", 2011, "Computer Science", "computing", ["tennis", "founders", "pickleball"], ["mentoring", "hiring", "referrals"], "Ask me about", "Growing from junior to staff without switching companies.", ["tennis", "pickleball"]),
  A("ben", "Ben Carter", "Associate", "Meridian Capital", "CLT", 2014, "Business Administration", "business", ["tennis", "food", "finance"], ["coffee"], "I will always reply to", "Anyone asking about Charlotte restaurants.", ["food", "game-day"]),
  A("mei", "Mei Lin", "Research Scientist", "Helio Robotics", "VAN", 2020, "Computer Science", "computing", ["robotics", "hiking"], ["mentoring", "coffee"], "Best advice I got", "Read the appendix. The real experiments live there."),
  A("carlos", "Carlos Vega", "Founder", "Tidewater Labs", "MIA", 2018, "Computer Science", "computing", ["founders", "surf"], ["investing", "coffee"], "Hot take", "Your first ten customers are your real cofounders.", ["surf"]),
  A("hana", "Hana Sato", "Producer", "Lumen Studios", "LAX", 2016, "Digital Media", "liberal-arts", ["photography", "food"], ["mentoring"], "Best GT memory", "Filming a short on North Avenue at sunrise."),
  S("s1", "Riley Chen", "ATL", 2027, "Computer Science", "computing", ["robotics", "climbing"], ["internship", "mentoring"], "Best project", "A rover that maps dorm hallways. It still gets lost.", ["climbing"]),
  S("s2", "Amara Okafor", "ATL", 2027, "Industrial Engineering", "engineering", ["running", "founders"], ["internship"], "Ask me about", "Optimizing campus shuttle routes with real ridership data.", ["running"]),
  S("s3", "Kai Nakamura", "ATL", 2028, "Electrical Engineering", "engineering", ["tennis", "robotics"], ["co-op", "mentoring"], "Two truths and a lie", "I built a drone at 15. I hate coffee. I ran a marathon.", ["tennis"]),
  S("s4", "Sofia Reyes", "ATL", 2027, "Computer Science", "computing", ["board-games", "hiking"], ["full-time"], "Best project", "A study-group matcher that 400 students actually used.", ["board-games"]),
  S("s5", "Ethan Brooks", "ATL", 2028, "Business Administration", "business", ["food", "founders"], ["internship", "mentoring"], "Hot take", "Talk to ten customers before writing one line of code.", ["food", "game-day"]),
  S("s6", "Mina Kapoor", "ATL", 2029, "Biomedical Engineering", "engineering", ["hiking", "running"], ["mentoring"], "Ask me about", "Why wearable sensors disagree with each other.", ["hiking"]),
];

export const DEMO_ME_PROFILE: SeedProfile = S("me", "Jordan Lee", "ATL", 2028, "Computer Science", "computing", ["robotics", "tennis", "founders", "climbing"], ["internship", "mentoring"], "Best project", "A rover that maps dorm hallways. It still gets lost.", ["tennis", "climbing"]);

// ---------- groups and one-off events ----------
// [city, title, count (members or going), interest slug, events only: [days from today, local "HH:MM"], host/owner]
type Raw = [string, string, number, string, ([number, string] | null)?, string?];
// Events and groups share one id space (i0, i1, ...) so links from the prototype stay stable.
const RAW: Raw[] = [
  ["ATL", "GT Alumni Night on the Beltline", 212, "social", [5, "18:30"], "ar"],
  ["ATL", "Founders Fireside: Tech Square to Series A", 96, "founders", [16, "19:00"], "lena"],
  ["ATL", "Resume Review Night with Alumni", 148, "career", [18, "18:00"], "aisha"],
  ["ATL", "GT Tennis · Atlanta", 14, "tennis", null, "aisha"],
  ["ATL", "Atlanta Climbing Crew", 48, "climbing", null, "s1"],
  ["SFO", "Bay Area Robotics Meetup", 188, "robotics", [6, "16:00"]],
  ["SFO", "Yellow Jacket Brunch, Mission", 74, "social", [7, "11:00"]],
  ["SFO", "Bay Area Founders", 321, "founders", null, "lena"],
  ["NYC", "Finance Alumni Panel", 132, "career", [8, "18:30"], "omar"],
  ["NYC", "Rooftop Mixer, Brooklyn", 167, "social", [5, "19:00"]],
  ["NYC", "NYC Running Club", 86, "running", null, "omar"],
  ["SEA", "Seattle GT Mixer", 124, "social", [5, "18:30"], "dana"],
  ["SEA", "Cloud Careers Coffee", 41, "career", [20, "10:00"]],
  ["SEA", "PNW Hikers", 102, "hiking", null, "priya"],
  ["AUS", "Taco Night, East Austin", 88, "food", [10, "18:00"], "jules"],
  ["AUS", "Hardware Hack Night", 57, "robotics", [19, "19:00"]],
  ["AUS", "Austin Board Games", 39, "board-games", null, "jules"],
  ["BOS", "Biotech x GT Panel", 63, "career", [18, "18:00"], "theo"],
  ["BOS", "Boston Rowing", 27, "rowing", null],
  ["DCA", "Virginia Alumni Holiday Social", 109, "social", [28, "15:00"], "marcus"],
  ["DCA", "Policy and Tech Breakfast", 38, "career", [5, "08:00"]],
  ["DCA", "DMV Tech Policy", 64, "policy", null, "marcus"],
  ["CHI", "Chicago Winter Warm-up", 72, "social", [21, "14:00"]],
  ["CHI", "Chicago Foodies", 58, "food", null],
  ["LAX", "LA Creative Tech Night", 96, "career", [5, "19:00"], "hana"],
  ["LAX", "LA Surf and Code", 33, "surf", null],
  ["DEN", "Ski Trip Planning Night", 52, "social", [15, "18:00"], "nina"],
  ["DEN", "Denver Climbers", 41, "climbing", null, "nina"],
  ["CLT", "Banking Breakfast", 44, "career", [10, "08:00"], "ben"],
  ["CLT", "Carolinas Alumni", 120, "social", null, "ben"],
  ["MIA", "Startup Sunset", 49, "founders", [20, "18:00"], "carlos"],
  ["TOR", "Toronto GT Meetup", 58, "social", [7, "14:00"], "sam"],
  ["TOR", "Canadian Jackets", 201, "social", null, "sam"],
  ["VAN", "Coffee and Careers", 33, "career", [6, "10:00"], "mei"],
  ["VAN", "Pacific Jackets", 76, "hiking", null, "mei"],
  ["ATL", "GT Pickleball · Atlanta", 22, "pickleball", null, "aisha"],
  ["NYC", "NYC Chess Club", 31, "chess", null, "omar"],
];

export type SeedGroup = { id: string; name: string; topic: string; city: string; lat: number; lng: number; member_count: number; created_by: string | null };
export type SeedEvent = { id: string; title: string; city: string; lat: number; lng: number; tags: string[]; going_count: number; host_id: string | null; day: number; time: string };

function place() {
  const perCity: Record<string, number> = {};
  RAW.forEach((r) => (perCity[r[0]] = (perCity[r[0]] ?? 0) + 1));
  const seen: Record<string, number> = {};
  const groups: SeedGroup[] = [];
  const events: SeedEvent[] = [];
  RAW.forEach(([c, title, n, tag, at, by], i) => {
    const j = (seen[c] = (seen[c] ?? -1) + 1);
    const a = (j * 2 * Math.PI) / perCity[c] + 0.7;
    const ct = city(c);
    const pos = { city: c, lng: +(ct.lon + Math.cos(a) * 0.32).toFixed(4), lat: +(ct.lat + Math.sin(a) * 0.22).toFixed(4) };
    if (at) events.push({ id: `i${i}`, title, ...pos, tags: [tag], going_count: n, host_id: by ?? null, day: at[0], time: at[1] });
    else groups.push({ id: `i${i}`, name: title, topic: tag, ...pos, member_count: n, created_by: by ?? null });
  });
  return { groups, events };
}
export const { groups: GROUPS, events: EVENTS } = place();

/** Members besides the owner, so group chats have real people in them. */
export const GROUP_MEMBERS: [string, string][] = [
  ["i3", "ben"], ["i3", "s3"], ["i3", "omar"],
  ["i4", "s4"], ["i4", "nina"],
  ["i35", "s3"], ["i35", "s5"],
  ["i13", "mei"], ["i10", "lena"],
];

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const HELPERS = new Set(["mentoring", "hiring", "referrals"]);

/**
 * Who's going to what, beyond the host. These are real RSVP rows, so an event's going count, its faces
 * and its alumni/student split all come from the same data. Same-city people first, then people who
 * share the topic; bigger events (the RAW count) draw a few more.
 */
export const ATTENDEES: [string, string][] = (() => {
  const fixed: [string, string][] = [
    ["i0", "s1"], ["i0", "s2"], ["i0", "s5"], ["i0", "aisha"],
    ["i2", "s4"], ["i2", "s6"], ["i11", "priya"], ["i11", "mei"], ["i19", "ben"],
  ];
  const seen = new Set(fixed.map(([e, p]) => `${e}:${p}`));
  const out = [...fixed];
  for (const e of EVENTS) {
    const tag = e.tags[0] ?? "";
    const want = Math.min(10, Math.max(3, Math.round(Math.log2(e.going_count))));
    // Students only RSVP in their own city; alumni travel for their topics, socials and helping out at career nights.
    const score = (p: SeedProfile) => {
      const local = p.city === e.city;
      if (p.kind === "student" && !local) return 0;
      return (local ? 4 : 0) + (p.interests.includes(tag) || p.down_for.includes(tag) ? 2 : 0) +
        (tag === "social" ? 1 : 0) + ((tag === "career" || tag === "founders") && (p.kind === "student" || p.open_to.some((o) => HELPERS.has(o))) ? 1 : 0);
    };
    const picks = PEOPLE.filter((p) => p.kind !== "official" && p.id !== e.host_id)
      .map((p) => ({ id: p.id, s: score(p) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || hash(a.id + e.id) - hash(b.id + e.id));
    let n = fixed.filter(([id]) => id === e.id).length;
    for (const { id } of picks) {
      if (n >= want) break;
      if (seen.has(`${e.id}:${id}`)) continue;
      seen.add(`${e.id}:${id}`);
      out.push([e.id, id]);
      n++;
    }
  }
  return out;
})();

// ---------- recurring meetups (materialized 8 weeks ahead in the database) ----------
export type SeedSeries = { id: string; group_id: string; title: string; venue_name: string; weekday: number; start_time: string; host_id: string };
export const SERIES: SeedSeries[] = [
  { id: "s-tennis", group_id: "i3", title: "Sunday doubles", venue_name: "Piedmont Park Tennis Center", weekday: 0, start_time: "09:00", host_id: "aisha" },
  { id: "s-climb", group_id: "i4", title: "Wednesday climb night", venue_name: "Stone Summit", weekday: 3, start_time: "19:00", host_id: "s1" },
  { id: "s-run", group_id: "i10", title: "Saturday long run", venue_name: "Central Park, Engineers' Gate", weekday: 6, start_time: "08:00", host_id: "omar" },
  { id: "s-games", group_id: "i16", title: "Thursday board game night", venue_name: "Vigilante Gastropub", weekday: 4, start_time: "19:00", host_id: "jules" },
  { id: "s-pickle", group_id: "i35", title: "Tuesday pickleball", venue_name: "Bitsy Grant Tennis Center", weekday: 2, start_time: "18:30", host_id: "aisha" },
  { id: "s-chess", group_id: "i36", title: "Chess in Bryant Park", venue_name: "Bryant Park", weekday: 6, start_time: "14:00", host_id: "omar" },
];

// ---------- posts ----------
export type SeedPost = Omit<PostSrc, "created_at" | "like_count" | "comment_count" | "interested_count" | "group_id" | "event_id" | "opp_type" | "company" | "location_text"> &
  Partial<Pick<PostSrc, "group_id" | "event_id" | "opp_type" | "company" | "location_text">> & {
    hoursAgo: number; like_count: number; comment_count?: number; interested_count?: number; activity?: string;
  };

const P = (id: string, author_id: string, kind: PostKind, audience: Audience, city: string | null, hoursAgo: number, like_count: number, title: string, body: string, extra: Partial<SeedPost> = {}): SeedPost => ({
  id, author_id, kind, audience, city, hoursAgo, like_count, title, body, ...extra,
});
const OPP = (id: string, by: string, c: string, type: OppType, title: string, company: string, loc: string, interested: number, hoursAgo: number, body: string, audience: Audience = "all") =>
  P(id, by, "opportunity", audience, c, hoursAgo, Math.round(interested * 0.8), title, body, { opp_type: type, company, location_text: loc, interested_count: interested });

export const POSTS: SeedPost[] = [
  P("p1", "ar", "announcement", "alumni", null, 2, 41, "Winter break meetups are open", "Pick a city, pick a date, and the organizer gets a room and a headcount tool. 14 cities are live."),
  OPP("j3", "dana", "SEA", "internship", "ML Intern, Summer 2027", "Helio Robotics", "Seattle, hybrid", 67, 5, "Alumni referral welcome. Message me directly, no portal and no resume black hole."),
  P("p3", "marcus", "lfg", "alumni", "DCA", 24, 23, "Virginia Alumni Holiday Social crew", "Looking for six people to help run the December social. You pick the playlist.", { event_id: "i19", activity: "social" }),
  P("p4", "priya", "discussion", "all", null, 26, 112, "What did your first year after GT actually look like?", "Mine involved three apartments and one very loud printer. Share yours, students are reading.", { comment_count: 38 }),
  OPP("j0", "aisha", "ATL", "internship", "Backend Intern, Summer 2027", "Northwind Labs", "Atlanta", 41, 30, "Small team, real production code from week one. Tell me about something you shipped."),
  OPP("j4", "sam", "TOR", "full-time", "Backend Engineer, New Grad", "Brightloop", "Toronto", 35, 48, "We read every message that starts with a project, not a resume."),
  P("p6", "lena", "announcement", "alumni", "ATL", 72, 58, "Founders Fireside is open for RSVPs", "Tech Square. Three founders, no slides, one long Q&A.", { event_id: "i1" }),
  OPP("j1", "omar", "NYC", "internship", "Quant Research Intern, Summer 2027", "Meridian Capital", "New York", 88, 80, "Math, stats, or CS. Bring one idea you tested and it failed."),
  OPP("j5", "nina", "DEN", "co-op", "Mechatronics Co-op, Summer 2027", "Orbital Works", "Denver", 29, 96, "Bring something you built, even if it is held together with zip ties.", "student"),
  OPP("j7", "priya", "SEA", "mentorship", "Robotics Mentorship Cohort", "Helio Robotics", "Remote", 14, 120, "Six weeks, one project, a weekly call. Open to students who want to build before they graduate.", "student"),
  OPP("j2", "lena", "SFO", "internship", "Data Intern, Summer 2027", "Cobalt Health", "San Francisco", 52, 130, "Health data, real patients, careful work. Python and SQL."),
  OPP("j6", "marcus", "DCA", "full-time", "Policy Fellow, Fall 2027", "Northwind Labs", "Arlington, VA", 18, 140, "A year at the line between tech and policy. Writers welcome."),
  OPP("j8", "theo", "BOS", "mentorship", "Data Science Mentorship", "Cobalt Health", "Remote", 9, 150, "Rolling. One call a month, one notebook review each time."),
  OPP("j9", "jules", "AUS", "mentorship", "Product Design Mentorship", "Brightloop", "Remote", 11, 160, "Rolling. Portfolio reviews and honest feedback."),
  P("p9", "s2", "lfg", "all", "ATL", 6, 9, "Anyone up for a Saturday run on the Beltline?", "Easy 5 miles, coffee after. All paces.", { activity: "running" }),
];

// ---------- demo-only inbox ----------
const THREADS: Thread[] = [
  { id: "t1", pid: "priya", box: "primary", name: "Priya Raman", sub: "’18 · Helio Robotics", unread: 1, msgs: [{ f: "them", t: "Saw you are into robotics. Want to grab a virtual coffee before winter break?" }] },
  { id: "t2", pid: "marcus", box: "primary", name: "Marcus Bell", sub: "’15 · Northwind Labs", unread: 0, msgs: [{ f: "me", t: "Thanks for the policy tips earlier!" }, { f: "them", t: "Anytime. Send me your draft when it is ready." }] },
  { id: "t3", pid: "dana", box: "primary", name: "Dana Whitfield", sub: "’12 · Helio Robotics", unread: 1, msgs: [{ f: "them", t: "Thanks for your interest in the ML Intern role. Send me two lines on a project you are proud of." }] },
  { id: "tg-i3", item: "i3", box: "groups", name: "GT Tennis · Atlanta", sub: "14 members", unread: 0, msgs: [] },
];

/** Group chat messages, shared with the SQL seed. */
export const GROUP_MESSAGES: [string, string, string][] = [
  ["i3", "aisha", "Courts at Piedmont Park are open Sunday 9 AM."],
  ["i3", "ben", "In. Bringing extra balls."],
];

const NOTIFS: Notif[] = [
  { id: "n1", t: "Priya Raman messaged you", s: "Saw you are into robotics. Want to grab a virtual coffee?", th: "t1", new: true, ic: "mail" },
  { id: "n2", t: "124 Yellow Jackets are headed to Seattle GT Mixer", s: "Priya Raman and Mei Lin are going. Want to join?", ref: "i11", new: true, ic: "cal" },
  { id: "n3", t: "3 alumni you share interests with joined Atlanta Climbing Crew", s: "Say hi in the group chat.", ref: "i4", new: true, ic: "users" },
  { id: "n4", t: "Alumni Relations posted an announcement", s: "Winter break meetups are open.", go: "/feed", new: false, ic: "send" },
];

// ---------- relative times ----------
/** When a seed event starts, as an instant: `day` days from today at `time` in the city's zone. */
export const eventStart = (e: Pick<SeedEvent, "city" | "day" | "time">, now = new Date()) => {
  const tz = city(e.city).tz;
  return atLocal(addDays(localYmd(now, tz), e.day), e.time, tz);
};

/** The next `count` meetups of a series, from today. */
export function seriesOccurrences(s: SeedSeries, count: number, now = new Date()) {
  const g = GROUPS.find((x) => x.id === s.group_id)!;
  const tz = city(g.city).tz;
  const today = localYmd(now, tz);
  let first = addDays(today, (s.weekday - weekdayOf(today) + 7) % 7);
  if (atLocal(first, s.start_time, tz) < now) first = addDays(first, 7);
  return Array.from({ length: count }, (_, k) => atLocal(addDays(first, 7 * k), s.start_time, tz));
}

export function demoSnapshot(): Snapshot {
  const now = new Date();
  const people = PEOPLE.map((p) => toPerson(p, LABELS));
  const occurrences = SERIES.flatMap((s) => {
    const g = GROUPS.find((x) => x.id === s.group_id)!;
    return seriesOccurrences(s, 2, now).map((at, k) => ({
      id: `${s.id}-${k}`, title: `${s.title} · ${g.name}`, starts_at: at.toISOString(), city: g.city, lat: g.lat, lng: g.lng,
      tags: [g.topic], going_count: Math.max(3, Math.round(g.member_count / 4)), host_id: s.host_id,
    }));
  });
  const events = [
    ...EVENTS.map((e) => ({ ...e, starts_at: eventStart(e, now).toISOString() })),
    ...occurrences,
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const posts: PostSrc[] = [...POSTS].sort((a, b) => a.hoursAgo - b.hoursAgo).map((p) => ({
    group_id: null, event_id: null, opp_type: null, company: null, location_text: null, comment_count: 0, interested_count: 0,
    ...p, created_at: new Date(now.getTime() - p.hoursAgo * 3600_000).toISOString(),
  }));
  const cadence = new Map(SERIES.map((s) => [s.group_id, s]));
  const byFirst = new Map(PEOPLE.map((p) => [p.id, p.first_name]));
  return {
    mode: "demo",
    me: { ...toPerson(DEMO_ME_PROFILE, LABELS), role_kind: "student" },
    cities: CITIES.map(({ code, name, lon, lat, alumni }) => ({ code, name, lon, lat, alumni })),
    items: [
      ...events.map((e) => toEventItem(e, CITY_MAP, LABELS)),
      ...GROUPS.map((g) => toGroupItem({ ...g, tags: [] }, CITY_MAP, LABELS, cadence.get(g.id))),
      ...posts.map((p) => toJobItem(p, CITY_MAP)),
    ].filter((x) => x !== null),
    people,
    posts: posts.map((p) => toPost(p, CITY_MAP)),
    threads: THREADS.map((t) =>
      t.item ? { ...t, msgs: GROUP_MESSAGES.filter(([g]) => `tg-${g}` === t.id).map(([, who, body]) => ({ f: "them" as const, who: byFirst.get(who), t: body })) } : t,
    ),
    notifs: NOTIFS,
    joined: ["i3"],
    going: [],
    maybe: [],
    conn: [],
  };
}
