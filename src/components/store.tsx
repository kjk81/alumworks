"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { connect as connectTo } from "@/app/actions/connections";
import { rsvp as rsvpTo } from "@/app/actions/events";
import { createGroup, joinGroup } from "@/app/actions/groups";
import { markNotificationsRead, markThreadRead, sendMessage, startThread } from "@/app/actions/inbox";
import { createPost } from "@/app/actions/posts";
import { saveProfile } from "@/app/actions/profile";
import { parseAudience, toNotif } from "@/lib/compat";
import { miles } from "@/lib/geo";
import type { NotificationRow } from "@/lib/models";
import { createClient } from "@/lib/supabase/client";
import type { Box, City, Item, Notif, Person, Post, Role, Snapshot } from "@/lib/types";
import { slugify, type PostKind } from "@/lib/vocab";

export type Modal = { t: "item"; id: string } | { t: "notifs" } | { t: "person"; id: string } | { t: "compose" } | null;
export type Toast = { id: number; msg: string; label?: string; fn?: () => void };

type Data = Omit<Snapshot, "mode">;

type Ctx = Data & {
  live: boolean;
  role: Role;
  setRole: (r: Role) => void;
  home: string;
  setHome: (c: string) => void;
  city: (code: string) => City;
  dist: (code: string) => number;
  person: (id: string) => Person | undefined;
  item: (id: string) => Item | undefined;
  unreadThreads: number;
  unreadNotifs: number;
  // ui
  modal: Modal;
  openModal: (m: NonNullable<Modal>) => void;
  closeModal: () => void;
  toasts: Toast[];
  toast: (msg: string, label?: string, fn?: () => void) => void;
  // inbox
  box: Box;
  setBox: (b: Box) => void;
  active: string | null;
  setActive: (id: string | null) => void;
  draft: string;
  setDraft: (s: string) => void;
  // map
  sel: string | null;
  disc: "list" | "map";
  setDisc: (m: "list" | "map") => void;
  focus: { id: string; n: number } | null;
  showOnMap: (id: string) => void;
  setSel: (id: string | null) => void;
  // actions
  rsvp: (it: Item, s: "going" | "maybe" | "none") => void;
  join: (it: Item) => Promise<void>;
  startInterest: (interest: string) => Promise<void>;
  openThread: (pid: string, pre?: string) => Promise<void>;
  openGroupChat: (itemId: string) => void;
  openNotif: (n: Notif) => void;
  send: (text: string) => void;
  readThread: (id: string) => void;
  like: (id: string) => void;
  liked: string[];
  connect: (pid: string) => void;
  publish: (p: NewPost) => Promise<void>;
  toggleInterest: (i: string) => void;
  toggleAvail: (k: string) => void;
  readNotifs: () => void;
  reach: (aud: string) => number;
};

export type NewPost = { kind: Post["kind"]; aud: string; item?: string; title: string; body: string };

const C = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(C);
  if (!c) throw new Error("useApp outside provider");
  return c;
};

const AUTHOR_FOR_DEMO: Record<Role, string> = { student: "me", alumni: "aisha", official: "ar" };
const DB_POST_KIND: Record<Post["kind"], PostKind> = { announce: "announcement", job: "opportunity", talk: "discussion", group: "lfg" };
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 999)}`;

export function AppProvider({ snap, children }: { snap: Snapshot; children: ReactNode }) {
  const router = useRouter();
  const live = snap.mode === "live";
  const { mode: _mode, ...initial } = snap;
  void _mode;

  const [data, setData] = useState<Data>(initial);
  const [prev, setPrev] = useState(snap);
  if (snap !== prev) {
    // Server re-fetched (router.refresh): server state is the truth again.
    setPrev(snap);
    const { mode: _m, ...d } = snap;
    void _m;
    setData(d);
  }
  const upd = useCallback((fn: (d: Data) => Data) => setData(fn), []);

  const [role, setRoleState] = useState<Role>(snap.me.role_kind);
  const [home, setHome] = useState(snap.me.city || "ATL");
  const [modal, setModal] = useState<Modal>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [box, setBox] = useState<Box>("primary");
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [disc, setDisc] = useState<"list" | "map">("list");
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [liked, setLiked] = useState<string[]>([]);

  const cityBy = useMemo(() => new Map(data.cities.map((c) => [c.code, c])), [data.cities]);
  const peopleBy = useMemo(() => new Map(data.people.map((p) => [p.id, p])), [data.people]);
  const itemBy = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const fallbackCity: City = data.cities[0] ?? { code: "ATL", name: "Atlanta", lon: -84.39, lat: 33.75, alumni: 0 };
  const city = useCallback((code: string) => cityBy.get(code) ?? fallbackCity, [cityBy, fallbackCity]);
  const dist = useCallback((code: string) => miles(city(home), city(code)), [city, home]);
  const person = useCallback((id: string) => (id === "me" ? { ...data.me } : peopleBy.get(id)), [peopleBy, data.me]);
  const item = useCallback((id: string) => itemBy.get(id), [itemBy]);

  const toast = useCallback((msg: string, label?: string, fn?: () => void) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, label, fn }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const notify = useCallback(
    (t: string, s: string, extra: Partial<Notif> = {}) =>
      upd((d) => ({ ...d, notifs: [{ id: rid("n"), t, s, new: true, ic: "bell", ...extra }, ...d.notifs] })),
    [upd],
  );

  const failed = (r: { ok: boolean } & { error?: string }) => {
    if (!r.ok) toast(r.error ?? "That did not save. Try again.");
  };

  // ---------- realtime (live mode only) ----------
  const threadIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    threadIds.current = new Set(data.threads.map((t) => t.id));
  }, [data.threads]);
  useEffect(() => {
    if (!live) return;
    const sb = createClient();
    const ch = sb
      .channel("swarm-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (p) => {
        const m = p.new as { thread_id: string; sender_id: string; body: string };
        if (m.sender_id === data.me.id) return;
        if (!threadIds.current.has(m.thread_id)) return router.refresh();
        upd((d) => ({
          ...d,
          threads: d.threads.map((t) =>
            t.id === m.thread_id
              ? {
                  ...t,
                  unread: t.unread + 1,
                  msgs: [...t.msgs, { f: "them" as const, who: t.box === "groups" ? d.people.find((x) => x.id === m.sender_id)?.name.split(" ")[0] : undefined, t: m.body }],
                }
              : t,
          ),
        }));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (p) => {
        const n = p.new as NotificationRow;
        if (n.profile_id !== data.me.id) return;
        upd((d) => ({ ...d, notifs: [toNotif(n), ...d.notifs] }));
      })
      .subscribe();
    return () => {
      sb.removeChannel(ch);
    };
  }, [live, data.me.id, router, upd]);

  // ---------- actions ----------
  const setRole = (r: Role) => {
    if (live) return;
    setRoleState(r);
  };

  const rsvp: Ctx["rsvp"] = (it, s) => {
    upd((d) => ({
      ...d,
      going: s === "going" ? [...new Set([...d.going, it.id])] : d.going.filter((x) => x !== it.id),
      maybe: s === "maybe" ? [...new Set([...d.maybe, it.id])] : d.maybe.filter((x) => x !== it.id),
    }));
    if (s === "going") {
      notify(`You are going to ${it.title}`, `${it.when}. We will remind you the day before.`, { ref: it.id, ic: "cal" });
      toast("You are going. Reminder set.");
    }
    rsvpTo(it.id, s).then(failed);
  };

  const ensureGroupThread = (it: Item, tid: string) =>
    upd((d) =>
      d.threads.some((t) => t.item === it.id)
        ? { ...d, threads: d.threads.map((t) => (t.item === it.id ? { ...t, id: tid } : t)) }
        : {
            ...d,
            threads: [
              ...d.threads,
              { id: tid, item: it.id, box: "groups", name: it.title, sub: `${it.n + 1} members`, unread: 1, msgs: [{ f: "them", who: "Organizer", t: `Welcome to ${it.title}. Say hi and tell us what you want to do first.` }] },
            ],
          },
    );

  const openGroupChat = (itemId: string) => {
    const t = data.threads.find((x) => x.item === itemId);
    setModal(null);
    setBox("groups");
    setActive(t?.id ?? null);
    router.push("/inbox");
  };

  const join: Ctx["join"] = async (it) => {
    if (data.joined.includes(it.id)) return openGroupChat(it.id);
    upd((d) => ({ ...d, joined: [...d.joined, it.id], items: d.items.map((x) => (x.id === it.id ? { ...x, n: x.n + 1 } : x)) }));
    ensureGroupThread(it, `tg-${it.id}`);
    toast(`Joined ${it.title}`, "Open chat", () => openGroupChat(it.id));
    const r = await joinGroup(it.id);
    if (r.ok && r.data) ensureGroupThread(it, r.data);
    else failed(r);
  };

  const startInterest: Ctx["startInterest"] = async (interest) => {
    const key = interest.toLowerCase();
    const g = data.items.find((x) => x.kind === "group" && x.city === home && x.tag === key);
    if (g) return join(g);
    const c = city(home);
    const ng: Item = {
      id: rid("g"),
      city: home,
      kind: "group",
      title: `GT ${interest} · ${c.name}`,
      when: "New group · just started",
      n: 0,
      tag: key,
      by: live ? data.me.id : undefined,
      lat: c.lat + (Math.random() - 0.5) * 0.1,
      lng: c.lon + (Math.random() - 0.5) * 0.1,
    };
    upd((d) => ({ ...d, items: [...d.items, ng] }));
    toast(`Started ${ng.title}. Invite sent to alumni near you.`, "Open chat", () => openGroupChat(ng.id));
    upd((d) => ({ ...d, joined: [...d.joined, ng.id] }));
    ensureGroupThread({ ...ng, n: 0 }, `tg-${ng.id}`);
    const r = await createGroup({ id: ng.id, name: ng.title, topic: slugify(interest), city: home, lat: ng.lat, lng: ng.lng });
    if (r.ok && r.data?.threadId) ensureGroupThread(ng, r.data.threadId);
    else failed(r);
  };

  const openThread: Ctx["openThread"] = async (pid, pre) => {
    const p = peopleBy.get(pid);
    if (!p) return;
    let t = data.threads.find((x) => x.pid === pid);
    if (!t) {
      let id = rid("t");
      if (live) {
        const r = await startThread(pid);
        if (!r.ok || !r.data) return failed(r);
        id = r.data;
      }
      t = { id, pid, box: "primary", name: p.name, sub: `${p.yr ? `’${String(p.yr).slice(2)} · ` : ""}${p.co}`, unread: 0, msgs: [] };
      const nt = t;
      upd((d) => ({ ...d, threads: d.threads.some((x) => x.id === nt.id) ? d.threads : [nt, ...d.threads] }));
    }
    setModal(null);
    setBox(t.box);
    setActive(t.id);
    setDraft(pre ?? "");
    router.push("/inbox");
  };

  const readThread = (id: string) => {
    upd((d) => ({ ...d, threads: d.threads.map((t) => (t.id === id ? { ...t, unread: 0 } : t)) }));
    markThreadRead(id);
  };

  const send = (text: string) => {
    const t = data.threads.find((x) => x.id === active);
    if (!t || !text.trim()) return;
    const body = text.trim();
    upd((d) => {
      const cur = d.threads.find((x) => x.id === t.id)!;
      return { ...d, threads: [{ ...cur, msgs: [...cur.msgs, { f: "me", t: body }] }, ...d.threads.filter((x) => x.id !== t.id)] };
    });
    sendMessage(t.id, body).then(failed);
    if (!live) {
      // Demo mode has no one on the other end, so fake a reply.
      setTimeout(() => {
        upd((d) => ({
          ...d,
          threads: d.threads.map((x) =>
            x.id === t.id
              ? {
                  ...x,
                  msgs: [
                    ...x.msgs,
                    {
                      f: "them",
                      who: x.box === "groups" ? "Aisha" : undefined,
                      t: x.box === "groups" ? "Sounds good, see you there." : "Happy to chat. How does Thursday evening look?",
                    },
                  ],
                }
              : x,
          ),
        }));
      }, 1100);
    }
  };

  const like = (id: string) => setLiked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));

  // Connections are mutual: this sends a request, or accepts theirs if they already asked.
  const connect = async (pid: string) => {
    const first = peopleBy.get(pid)?.name.split(" ")[0] ?? "them";
    const r = live ? await connectTo(pid) : ({ ok: true, data: "accepted" } as const);
    if (!r.ok) return failed(r);
    if (r.data === "accepted") {
      upd((d) => ({ ...d, conn: [...new Set([...d.conn, pid])] }));
      toast(`Connected with ${first}`, "Say hi", () => openThread(pid));
    } else toast(`Request sent to ${first}`);
  };

  const STUDENT_REACH = 420;
  const reach = (aud: string) => {
    const { audience, city: code } = parseAudience(aud, data.cities);
    const alumni = code ? (data.cities.find((c) => c.code === code)?.alumni ?? 0) : data.cities.reduce((a, c) => a + c.alumni, 0);
    return audience === "student" ? STUDENT_REACH : audience === "alumni" ? alumni : alumni + STUDENT_REACH;
  };

  const publish: Ctx["publish"] = async (p) => {
    const n = reach(p.aud);
    const { audience, city: audCity } = parseAudience(p.aud, data.cities);
    const job = p.kind === "job";
    const co = live ? data.me.co : role === "official" ? "Georgia Tech" : "Northwind Labs";
    const attached = p.item ? itemBy.get(p.item) : undefined;
    const post: Post = {
      id: rid("p"),
      by: live ? data.me.id : AUTHOR_FOR_DEMO[role],
      kind: p.kind,
      title: p.title,
      body: p.body,
      aud: p.aud,
      time: "now",
      likes: 0,
      loc: job ? city(audCity ?? (data.me.city || home)).name : undefined,
      co: job ? co : undefined,
      jt: job ? "Internship" : undefined,
      item: p.item,
    };
    upd((d) => ({ ...d, posts: [post, ...d.posts] }));
    notify(`Your post went out to ${n.toLocaleString()}`, p.title, { go: "feed", ic: "send" });
    setModal(null);
    router.push("/feed");
    toast(`Sent to ${n.toLocaleString()} people by push and email`);
    const r = await createPost({
      kind: DB_POST_KIND[p.kind],
      title: p.title,
      body: p.body,
      audience,
      city: audCity ?? (job ? data.me.city || null : null),
      // groupId would make the post members-only, so an attached group is shared via its topic instead.
      eventId: attached?.kind === "event" ? attached.id : undefined,
      oppType: job ? "internship" : undefined,
      company: job ? co : undefined,
      activity: p.kind === "group" && attached ? attached.tag : undefined,
    });
    failed(r);
  };

  const toggleInterest = (i: string) => {
    const next = data.me.int.includes(i) ? data.me.int.filter((x) => x !== i) : [...data.me.int, i];
    upd((d) => ({ ...d, me: { ...d.me, int: next } }));
    saveProfile({ interests: next.map(slugify) });
  };
  const toggleAvail = (k: string) => {
    const cur = data.me.avail ?? ["Tue-eve", "Thu-eve", "Sat-am"];
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    upd((d) => ({ ...d, me: { ...d.me, avail: next } }));
    saveProfile({ availability: next });
  };

  const readNotifs = () => {
    upd((d) => ({ ...d, notifs: d.notifs.map((n) => ({ ...n, new: false })) }));
    markNotificationsRead();
  };

  const openNotif = (n: Notif) => {
    setModal(null);
    if (n.th) {
      const t = data.threads.find((x) => x.id === n.th);
      if (t) {
        setBox(t.box);
        setActive(t.id);
        readThread(t.id);
      }
      return router.push("/inbox");
    }
    if (n.ref) return setModal({ t: "item", id: n.ref });
    router.push(`/${(n.go ?? "feed").replace(/^\//, "")}`);
  };

  const showOnMap = (id: string) => {
    setModal(null);
    setSel(id);
    setDisc("map");
    setFocus({ id, n: Date.now() });
    router.push("/discover");
  };

  const value: Ctx = {
    ...data,
    live,
    role,
    setRole,
    home,
    setHome,
    city,
    dist,
    person,
    item,
    unreadThreads: data.threads.reduce((a, t) => a + t.unread, 0),
    unreadNotifs: data.notifs.filter((n) => n.new).length,
    modal,
    openModal: setModal,
    closeModal: () => setModal(null),
    toasts,
    toast,
    box,
    setBox,
    active,
    setActive,
    draft,
    setDraft,
    sel,
    setSel,
    disc,
    setDisc,
    focus,
    showOnMap,
    rsvp,
    join,
    startInterest,
    openThread,
    openGroupChat,
    openNotif,
    send,
    readThread,
    like,
    liked,
    connect,
    publish,
    toggleInterest,
    toggleAvail,
    readNotifs,
    reach,
  };

  return <C.Provider value={value}>{children}</C.Provider>;
}
