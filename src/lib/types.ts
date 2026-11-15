// View model for the current UI. Database shapes live in models.ts; compat.ts maps between them.
export type Kind = "event" | "group" | "job";
export type Role = "student" | "alumni" | "official";
export type Box = "primary" | "groups";

export type City = { code: string; name: string; lon: number; lat: number; alumni: number };

export type Item = {
  id: string;
  city: string;
  kind: Kind;
  title: string;
  when: string;
  n: number;
  tag: string;
  by?: string; // profile id of the host/poster
  lat: number;
  lng: number;
};

export type Person = {
  id: string;
  name: string;
  role: string; // job title, or "Student"
  co: string;
  city: string;
  yr: number | null;
  maj: string;
  int: string[];
  open: string[];
  q: string;
  a: string;
  stu?: boolean;
  official?: boolean;
  avail?: string[];
};

export type Post = {
  id: string;
  by: string;
  kind: "announce" | "job" | "group" | "talk";
  title: string;
  body: string;
  aud: string;
  time: string;
  likes: number;
  replies?: number;
  loc?: string;
  co?: string;
  jt?: string;
  item?: string;
};

export type Msg = { f: "me" | "them"; who?: string; t: string };

export type Thread = {
  id: string;
  box: Box;
  pid?: string;
  item?: string;
  name: string;
  sub: string;
  unread: number;
  msgs: Msg[];
};

export type Notif = {
  id: string;
  t: string;
  s: string;
  new: boolean;
  ic: "mail" | "cal" | "users" | "send" | "bell";
  th?: string;
  ref?: string;
  go?: string;
};

export type Snapshot = {
  mode: "demo" | "live";
  me: Person & { role_kind: Role };
  cities: City[];
  items: Item[];
  people: Person[];
  posts: Post[];
  threads: Thread[];
  notifs: Notif[];
  joined: string[];
  going: string[];
  maybe: string[];
  conn: string[];
};

export const INTERESTS = ["Tennis", "Climbing", "Founders", "Robotics", "Running", "Board games", "Hiking", "Food"];
