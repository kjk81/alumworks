// Single source of truth for demo data. `npm run seed:sql` turns this into supabase/seed.sql.
import type { City, Item, Kind, Notif, Person, Post, Snapshot, Thread } from "./types";

const C = (code: string, name: string, lon: number, lat: number, alumni: number): City => ({ code, name, lon, lat, alumni });

export const CITIES: City[] = [
  C("ATL", "Atlanta", -84.39, 33.75, 3400),
  C("SFO", "Bay Area", -122.3, 37.7, 2100),
  C("NYC", "New York", -74.0, 40.71, 1800),
  C("SEA", "Seattle", -122.33, 47.6, 900),
  C("LAX", "Los Angeles", -118.24, 34.05, 640),
  C("AUS", "Austin", -97.74, 30.27, 700),
  C("DCA", "Arlington, VA", -77.1, 38.88, 600),
  C("CHI", "Chicago", -87.63, 41.88, 520),
  C("BOS", "Boston", -71.06, 42.36, 450),
  C("CLT", "Charlotte", -80.84, 35.23, 420),
  C("DEN", "Denver", -104.99, 39.74, 380),
  C("TOR", "Toronto", -79.38, 43.65, 310),
  C("MIA", "Miami", -80.19, 25.77, 260),
  C("VAN", "Vancouver", -123.12, 49.28, 190),
];

const city = (c: string) => CITIES.find((x) => x.code === c)!;

type RawItem = [string, Kind, string, string, number, string, string?];
const RAW: RawItem[] = [
  ["ATL", "event", "GT Alumni Night on the Beltline", "Fri Nov 20 · 6:30 PM", 212, "social"],
  ["ATL", "event", "Founders Fireside: Tech Square to Series A", "Tue Dec 1 · 7:00 PM", 96, "founders"],
  ["ATL", "event", "Resume Review Night with Alumni", "Thu Dec 3 · 6:00 PM", 148, "career"],
  ["ATL", "group", "GT Tennis · Atlanta", "14 members · 3 new today", 14, "tennis"],
  ["ATL", "group", "Atlanta Climbing Crew", "48 members · active", 48, "climbing"],
  ["SFO", "event", "Bay Area Robotics Meetup", "Sat Nov 21 · 4:00 PM", 188, "robotics"],
  ["SFO", "event", "Yellow Jacket Brunch, Mission", "Sun Nov 22 · 11:00 AM", 74, "social"],
  ["SFO", "group", "Bay Area Founders", "321 members · active", 321, "founders"],
  ["NYC", "event", "Finance Alumni Panel", "Mon Nov 23 · 6:30 PM", 132, "career"],
  ["NYC", "event", "Rooftop Mixer, Brooklyn", "Fri Nov 20 · 7:00 PM", 167, "social"],
  ["NYC", "group", "NYC Running Club", "86 members · Sat 8 AM", 86, "running"],
  ["SEA", "event", "Seattle GT Mixer", "Fri Nov 20 · 6:30 PM", 124, "social"],
  ["SEA", "event", "Cloud Careers Coffee", "Sat Dec 5 · 10:00 AM", 41, "career"],
  ["SEA", "group", "PNW Hikers", "102 members · active", 102, "hiking"],
  ["AUS", "event", "Taco Night, East Austin", "Wed Nov 25 · 6:00 PM", 88, "food"],
  ["AUS", "event", "Hardware Hack Night", "Fri Dec 4 · 7:00 PM", 57, "robotics"],
  ["AUS", "group", "Austin Board Games", "39 members · Thu nights", 39, "board games"],
  ["BOS", "event", "Biotech x GT Panel", "Thu Dec 3 · 6:00 PM", 63, "career"],
  ["BOS", "group", "Boston Rowing", "27 members", 27, "rowing"],
  ["DCA", "event", "Virginia Alumni Holiday Social", "Sun Dec 13 · 3:00 PM", 109, "social"],
  ["DCA", "event", "Policy and Tech Breakfast", "Fri Nov 20 · 8:00 AM", 38, "career"],
  ["DCA", "group", "DMV Tech Policy", "64 members", 64, "policy"],
  ["CHI", "event", "Chicago Winter Warm-up", "Sun Dec 6 · 2:00 PM", 72, "social"],
  ["CHI", "group", "Chicago Foodies", "58 members", 58, "food"],
  ["LAX", "event", "LA Creative Tech Night", "Fri Nov 20 · 7:00 PM", 96, "career"],
  ["LAX", "group", "LA Surf and Code", "33 members", 33, "surf"],
  ["DEN", "event", "Ski Trip Planning Night", "Mon Nov 30 · 6:00 PM", 52, "social"],
  ["DEN", "group", "Denver Climbers", "41 members", 41, "climbing"],
  ["CLT", "event", "Banking Breakfast", "Wed Nov 25 · 8:00 AM", 44, "career"],
  ["CLT", "group", "Carolinas Alumni", "120 members", 120, "social"],
  ["MIA", "event", "Startup Sunset", "Sat Dec 5 · 6:00 PM", 49, "founders"],
  ["TOR", "event", "Toronto GT Meetup", "Sun Nov 22 · 2:00 PM", 58, "social"],
  ["TOR", "group", "Canadian Jackets", "201 members · active", 201, "social"],
  ["VAN", "event", "Coffee and Careers", "Sat Nov 21 · 10:00 AM", 33, "career"],
  ["VAN", "group", "Pacific Jackets", "76 members", 76, "hiking"],
  ["ATL", "job", "Backend Intern · Northwind Labs", "Summer 2027 · Internship", 41, "internship", "aisha"],
  ["NYC", "job", "Quant Research Intern · Meridian Capital", "Summer 2027 · Internship", 88, "internship", "omar"],
  ["SFO", "job", "Data Intern · Cobalt Health", "Summer 2027 · Internship", 52, "internship", "lena"],
  ["SEA", "job", "ML Intern · Helio Robotics", "Summer 2027 · Internship", 67, "internship", "dana"],
  ["TOR", "job", "Backend Engineer, New Grad · Brightloop", "Starts 2028 · Full-time", 35, "full-time", "sam"],
  ["DEN", "job", "Mechatronics Co-op · Orbital Works", "Summer 2027 · Co-op", 29, "co-op", "nina"],
  ["DCA", "job", "Policy Fellow · Northwind Labs", "Fall 2027 · Full-time", 18, "full-time", "marcus"],
  ["SEA", "job", "Robotics Mentorship Cohort · Priya Raman", "Starts Jan 2027 · Mentorship", 14, "mentorship", "priya"],
  ["BOS", "job", "Data Science Mentorship · Theo Grant", "Rolling · Mentorship", 9, "mentorship", "theo"],
  ["AUS", "job", "Product Design Mentorship · Jules Moreau", "Rolling · Mentorship", 11, "mentorship", "jules"],
];

// Events/groups keep ids i0..i33, jobs j0..j9 (matches the prototype so links stay stable).
function buildItems(): Item[] {
  const perCity: Record<string, number> = {};
  RAW.forEach((r) => (perCity[r[0]] = (perCity[r[0]] ?? 0) + 1));
  const seen: Record<string, number> = {};
  let ei = 0;
  let ji = 0;
  return RAW.map(([c, kind, title, when, n, tag, by]) => {
    const id = kind === "job" ? `j${ji++}` : `i${ei++}`;
    const j = (seen[c] = (seen[c] ?? -1) + 1);
    const a = (j * 2 * Math.PI) / perCity[c] + 0.7;
    const ct = city(c);
    return { id, city: c, kind, title, when, n, tag, by, lng: +(ct.lon + Math.cos(a) * 0.32).toFixed(4), lat: +(ct.lat + Math.sin(a) * 0.22).toFixed(4) };
  });
}
export const ITEMS = buildItems();

const A = (id: string, name: string, role: string, co: string, c: string, yr: number, maj: string, int: string[], open: string[], q: string, a: string): Person => ({ id, name, role, co, city: c, yr, maj, int, open, q, a });
const S = (id: string, name: string, c: string, yr: number, maj: string, int: string[], open: string[], q: string, a: string): Person => ({ id, name, role: "Student", co: "Georgia Tech", city: c, yr, maj, int, open, q, a, stu: true });

export const PEOPLE: Person[] = [
  { id: "ar", name: "Alumni Relations", role: "Official account", co: "", city: "ATL", yr: null, maj: "", int: [], open: [], q: "", a: "", official: true },
  A("priya", "Priya Raman", "Perception Lead", "Helio Robotics", "SEA", 2018, "Computer Science", ["Robotics", "Tennis", "Hiking"], ["Mentoring", "Coffee"], "Best GT memory", "Finishing a robotics demo at 3 AM and watching it work on the first try."),
  A("dana", "Dana Whitfield", "Talent Partner", "Helio Robotics", "SEA", 2012, "Industrial Engineering", ["Running", "Food"], ["Hiring"], "Hot take", "Your portfolio matters more than your GPA."),
  A("marcus", "Marcus Bell", "Policy Analyst", "Northwind Labs", "DCA", 2015, "Public Policy", ["Board games", "Hiking"], ["Mentoring"], "Two truths and a lie", "I have visited 31 national parks. I never failed a class. I once won a hot dog contest."),
  A("sam", "Sam Ortiz", "Engineering Manager", "Brightloop", "TOR", 2013, "Computer Science", ["Climbing", "Founders"], ["Hiring", "Coffee"], "I will always reply to", "A short message that says exactly what you want to learn."),
  A("lena", "Lena Park", "Founder and CEO", "Cobalt Health", "SFO", 2016, "Biomedical Engineering", ["Founders", "Running"], ["Mentoring", "Investing"], "Best advice I got", "Ship the ugly version on Friday."),
  A("omar", "Omar Haddad", "Quant Researcher", "Meridian Capital", "NYC", 2017, "Mathematics", ["Board games", "Tennis"], ["Coffee"], "Ask me about", "Why most backtests lie, and how to catch them."),
  A("jules", "Jules Moreau", "Product Designer", "Brightloop", "AUS", 2020, "Industrial Design", ["Food", "Photography"], ["Mentoring"], "Best GT memory", "Studio all-nighters with takeout on the floor."),
  A("nina", "Nina Kowalski", "Hardware Engineer", "Orbital Works", "DEN", 2019, "Electrical Engineering", ["Climbing", "Hiking"], ["Coffee", "Hiring"], "Two truths and a lie", "I soldered my first board at 11. I hate mountains. I speak three languages."),
  A("theo", "Theo Grant", "Data Scientist", "Cobalt Health", "BOS", 2021, "Computer Science", ["Running", "Robotics"], ["Mentoring"], "Hot take", "Clean data beats a clever model."),
  A("aisha", "Aisha Bello", "Staff Engineer", "Northwind Labs", "ATL", 2011, "Computer Science", ["Tennis", "Founders"], ["Mentoring", "Hiring"], "Ask me about", "Growing from junior to staff without switching companies."),
  A("ben", "Ben Carter", "Associate", "Meridian Capital", "CLT", 2014, "Business", ["Tennis", "Food"], ["Coffee"], "I will always reply to", "Anyone asking about Charlotte restaurants."),
  A("mei", "Mei Lin", "Research Scientist", "Helio Robotics", "VAN", 2020, "Computer Science", ["Robotics", "Hiking"], ["Mentoring", "Coffee"], "Best advice I got", "Read the appendix. The real experiments live there."),
  A("carlos", "Carlos Vega", "Founder", "Tidewater Labs", "MIA", 2018, "Computer Science", ["Founders", "Surf"], ["Investing", "Coffee"], "Hot take", "Your first ten customers are your real cofounders."),
  A("hana", "Hana Sato", "Producer", "Lumen Studios", "LAX", 2016, "Digital Media", ["Photography", "Food"], ["Mentoring"], "Best GT memory", "Filming a short on North Avenue at sunrise."),
  S("s1", "Riley Chen", "ATL", 2027, "Computer Science", ["Robotics", "Climbing"], ["Internship", "Mentoring"], "Best project", "A rover that maps dorm hallways. It still gets lost."),
  S("s2", "Amara Okafor", "ATL", 2027, "Industrial Engineering", ["Running", "Founders"], ["Internship"], "Ask me about", "Optimizing campus shuttle routes with real ridership data."),
  S("s3", "Kai Nakamura", "ATL", 2028, "Electrical Engineering", ["Tennis", "Robotics"], ["Co-op", "Mentoring"], "Two truths and a lie", "I built a drone at 15. I hate coffee. I ran a marathon."),
  S("s4", "Sofia Reyes", "ATL", 2027, "Computer Science", ["Board games", "Hiking"], ["Full-time"], "Best project", "A study-group matcher that 400 students actually used."),
  S("s5", "Ethan Brooks", "ATL", 2028, "Business", ["Food", "Founders"], ["Internship", "Mentoring"], "Hot take", "Talk to ten customers before writing one line of code."),
  S("s6", "Mina Kapoor", "ATL", 2029, "Biomedical Engineering", ["Hiking", "Running"], ["Mentoring"], "Ask me about", "Why wearable sensors disagree with each other."),
];

export const DEMO_ME: Snapshot["me"] = {
  id: "me",
  name: "Jordan Lee",
  role: "Student",
  role_kind: "student",
  co: "Georgia Tech",
  city: "ATL",
  yr: 2028,
  maj: "Computer Science",
  int: ["Robotics", "Tennis", "Founders", "Climbing"],
  open: ["Internship", "Mentoring"],
  q: "Best project",
  a: "A rover that maps dorm hallways. It still gets lost.",
  stu: true,
};

export const POSTS: Post[] = [
  { id: "p1", by: "ar", kind: "announce", title: "Winter break meetups are open", body: "Pick a city, pick a date, and the organizer gets a room and a headcount tool. 14 cities are live.", aud: "All alumni", time: "2h", likes: 41 },
  { id: "p2", by: "dana", kind: "job", title: "ML Intern, Summer 2027 · Helio Robotics", body: "Seattle, hybrid. Alumni referral welcome. Message me directly, no portal and no resume black hole.", aud: "Students and recent grads", time: "5h", likes: 67, biz: true, loc: "Seattle", co: "Helio Robotics", jt: "Internship" },
  { id: "p3", by: "marcus", kind: "group", title: "Virginia Alumni Holiday Social crew", body: "Looking for six people to help run the December social. You pick the playlist.", aud: "Sent to alumni in Virginia", time: "1d", likes: 23, item: "i19" },
  { id: "p4", by: "priya", kind: "talk", title: "What did your first year after GT actually look like?", body: "Mine involved three apartments and one very loud printer. Share yours, students are reading.", aud: "All alumni", time: "1d", likes: 112, replies: 38 },
  { id: "p5", by: "sam", kind: "job", title: "Backend Engineer, New Grad · Brightloop", body: "Toronto. We read every message that starts with a project, not a resume.", aud: "Students and recent grads", time: "2d", likes: 35, biz: true, loc: "Toronto", co: "Brightloop", jt: "Full-time" },
  { id: "p6", by: "lena", kind: "announce", title: "Founders Fireside is open for RSVPs", body: "Tech Square, December 1. Three founders, no slides, one long Q&A.", aud: "Alumni in Atlanta", time: "3d", likes: 58, item: "i1" },
  { id: "p7", by: "nina", kind: "job", title: "Mechatronics Co-op, Summer 2027 · Orbital Works", body: "Denver. Bring something you built, even if it is held together with zip ties.", aud: "Students", time: "4d", likes: 29, biz: true, loc: "Denver", co: "Orbital Works", jt: "Co-op" },
  { id: "p8", by: "priya", kind: "job", title: "Robotics Mentorship Cohort · Priya Raman", body: "Six weeks, one project, a weekly call. Open to students who want to build before they graduate.", aud: "Students", time: "5d", likes: 44, biz: true, loc: "Seattle", co: "Helio Robotics", jt: "Mentorship" },
];

export const THREADS: Thread[] = [
  { id: "t1", pid: "priya", box: "primary", name: "Priya Raman", sub: "’18 · Helio Robotics", unread: 1, msgs: [{ f: "them", t: "Saw you are into robotics. Want to grab a virtual coffee before winter break?" }] },
  { id: "t2", pid: "marcus", box: "primary", name: "Marcus Bell", sub: "’15 · Northwind Labs", unread: 0, msgs: [{ f: "me", t: "Thanks for the policy tips earlier!" }, { f: "them", t: "Anytime. Send me your draft when it is ready." }] },
  { id: "t3", pid: "dana", box: "business", name: "Dana Whitfield", sub: "Helio Robotics · ML Intern post", unread: 1, msgs: [{ f: "them", t: "Thanks for your interest in the ML Intern role. Send me two lines on a project you are proud of." }] },
  { id: "t4", pid: "sam", box: "business", name: "Sam Ortiz", sub: "Brightloop · New Grad post", unread: 0, msgs: [{ f: "me", t: "Hi Sam, I built a small scheduling API last term. Happy to share it." }] },
  { id: "tg1", item: "i3", box: "groups", name: "GT Tennis · Atlanta", sub: "14 members", unread: 0, msgs: [{ f: "them", who: "Aisha", t: "Courts at Piedmont Park are open Sunday 9 AM." }, { f: "them", who: "Ben", t: "In. Bringing extra balls." }] },
];

export const NOTIFS: Notif[] = [
  { id: "n1", t: "Priya Raman messaged you", s: "Saw you are into robotics. Want to grab a virtual coffee?", th: "t1", new: true, ic: "mail" },
  { id: "n2", t: "Seattle GT Mixer is filling up", s: "124 going. Reminder: Fri Nov 20, 6:30 PM.", ref: "i11", new: true, ic: "cal" },
  { id: "n3", t: "3 alumni you share interests with joined Atlanta Climbing Crew", s: "Say hi in the group chat.", ref: "i4", new: true, ic: "users" },
  { id: "n4", t: "Alumni Relations sent to everyone", s: "Winter break meetups are open.", go: "/feed", new: false, ic: "send" },
];

export function demoSnapshot(): Snapshot {
  return {
    mode: "demo",
    me: DEMO_ME,
    cities: CITIES,
    items: ITEMS,
    people: PEOPLE,
    posts: POSTS,
    threads: THREADS,
    notifs: NOTIFS,
    joined: ["i3"],
    going: [],
    maybe: [],
    conn: [],
  };
}
