"use client";

import { Bell, LogOut, MessageSquare } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";
import { isLive } from "@/lib/supabase/env";
import { EventsIcon, GroupsIcon, HomeIcon, Logo, PeopleIcon, PinIcon, ProfileIcon } from "./nav-icons";

type Me = { id: string; name: string; avatar_url: string | null; kind: string } | null;

const subscribeMinute = (cb: () => void) => {
  const id = setInterval(cb, 15_000);
  return () => clearInterval(id);
};

/** Wall clock for the header; renders nothing on the server so hydration never disagrees. */
function Clock({ tz }: { tz: string }) {
  const now = useSyncExternalStore(subscribeMinute, () => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date()), () => "");
  return <span className="t num">{now}</span>;
}

export function Shell({ me, place, unreadThreads, newNotifs, children }: { me: Me; place: { name: string; tz: string }; unreadThreads: number; newNotifs: number; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();

  // New messages and notifications refresh the counts (and the open page) as they arrive.
  const meId = me?.id;
  useEffect(() => {
    if (!isLive() || !meId) return;
    return subscribeAsUser(createClient(), (sb) =>
      sb
        .channel(`me-${meId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${meId}` }, () => router.refresh())
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => router.refresh()),
    );
  }, [meId, router]);

  const signOut = async () => {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  };

  const profileHref = me ? `/people/${me.id}` : "/me";
  const nav = [
    { href: "/feed", label: "Home", icon: HomeIcon, match: ["/feed", "/posts", "/opportunities", "/search"] },
    { href: "/events", label: "Events", icon: EventsIcon, match: ["/events", "/map"] },
    { href: "/people", label: "People", icon: PeopleIcon, match: ["/people"], exclude: me ? `/people/${me.id}` : undefined },
    { href: "/groups", label: "Groups", icon: GroupsIcon, match: ["/groups"] },
    { href: profileHref, label: "Profile", icon: ProfileIcon, match: [profileHref, "/me"] },
  ];

  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link href="/feed" className="mark" aria-label="AlumWorks home"><Logo />AlumWorks</Link>
          <nav className="nav" aria-label="Main">
            {nav.map(({ href, label, icon: Icon, match, exclude }) => {
              const on = path !== exclude && match.some((m) => path === m || path.startsWith(`${m}/`));
              return (
                <Link key={label} href={href} aria-current={on ? "page" : undefined}>
                  <Icon />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="top-me">
            <span className="where">
              <PinIcon />
              <span><span className="city">{place.name} </span><span aria-hidden>| </span><Clock tz={place.tz} /></span>
            </span>
            <Link href="/inbox" className="icon-btn" aria-label={`Messages${unreadThreads ? `, ${unreadThreads} unread` : ""}`}>
              <MessageSquare size={18} strokeWidth={2} />
              {unreadThreads > 0 && <span className="dot num">{unreadThreads > 9 ? "9+" : unreadThreads}</span>}
            </Link>
            <Link href="/inbox?tab=notifications" className="icon-btn" aria-label={`Notifications${newNotifs ? `, ${newNotifs} new` : ""}`}>
              <Bell size={18} strokeWidth={2} />
              {newNotifs > 0 && <span className="dot num">{newNotifs > 9 ? "9+" : newNotifs}</span>}
            </Link>
            {me && isLive() && (
              <button type="button" className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out">
                <LogOut size={17} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>
      </header>
      {children}
    </>
  );
}
