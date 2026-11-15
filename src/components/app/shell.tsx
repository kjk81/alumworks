"use client";

import { Bell, Briefcase, CalendarDays, LogOut, Map as MapIcon, MessageSquare, Newspaper, Search, Users, UsersRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient, subscribeAsUser } from "@/lib/supabase/client";
import { isLive } from "@/lib/supabase/env";
import { Avatar } from "./kit";

const NAV = [
  { href: "/feed", label: "Feed", icon: Newspaper },
  { href: "/people", label: "People", icon: Users },
  { href: "/opportunities", label: "Opportunities", icon: Briefcase, short: "Jobs" },
  { href: "/groups", label: "Groups", icon: UsersRound },
  { href: "/events", label: "Events", icon: CalendarDays },
  { href: "/map", label: "Map", icon: MapIcon },
  { href: "/inbox", label: "Inbox", icon: MessageSquare },
];

type Me = { id: string; name: string; avatar_url: string | null; kind: string } | null;

export function Shell({ me, unreadThreads, newNotifs, children }: { me: Me; unreadThreads: number; newNotifs: number; children: React.ReactNode }) {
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

  return (
    <>
      <header className="top">
        <div className="top-in">
          <Link href="/feed" className="mark" aria-label="Swarm home">SWARM</Link>
          <nav className="nav" aria-label="Main">
            {NAV.map(({ href, label, icon: Icon, short }) => {
              const on = path === href || path.startsWith(`${href}/`);
              return (
                <Link key={href} href={href} aria-current={on ? "page" : undefined}>
                  <Icon size={17} strokeWidth={2} aria-hidden />
                  <span className={`txt-opt ${short ? "lbl-full" : ""}`}>{label}</span>
                  {short && <span className="lbl-short">{short}</span>}
                  {href === "/inbox" && unreadThreads > 0 && <span className="count num">{unreadThreads}</span>}
                </Link>
              );
            })}
          </nav>
          <form action="/search" className="top-search" role="search">
            <Search size={16} aria-hidden />
            <input name="q" placeholder="Search people, companies, groups" aria-label="Search Swarm" />
          </form>
          <div className="top-me">
            <Link href="/inbox?tab=notifications" className="icon-btn" aria-label={`Notifications${newNotifs ? `, ${newNotifs} new` : ""}`}>
              <Bell size={19} />
              {newNotifs > 0 && <span className="dot num">{newNotifs > 9 ? "9+" : newNotifs}</span>}
            </Link>
            {me && (
              <Link href={`/people/${me.id}`} aria-label="Your profile">
                <Avatar p={me} size={34} />
              </Link>
            )}
            {me && isLive() && (
              <button type="button" className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="pin" />
      {children}
    </>
  );
}
