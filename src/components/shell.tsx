"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { Role } from "@/lib/types";
import { ModalHost } from "./modals";
import { useApp } from "./store";
import { Avatar, Icon } from "./ui";

const NAV = [
  ["/feed", "feed", "Feed"],
  ["/directory", "search", "Directory"],
  ["/discover", "cal", "Discover"],
  ["/inbox", "mail", "Inbox"],
  ["/profile", "user", "Profile"],
] as const;

const TITLES: Record<string, [string, string]> = {
  "/feed": ["Feed", "Postings, announcements and conversations from alumni near you."],
  "/directory": ["Directory", "Search every alum by city, company or what they are open to."],
  "/discover": ["Discover", "Events, alumni groups and open roles, by distance or popularity."],
  "/inbox": ["Inbox", "Personal chats, business replies and group chats, sorted."],
  "/profile": ["Your profile", "This is how alumni see you."],
};

const ACCENTS = [["ember", "#F2552F"], ["tide", "#0B8F87"], ["orchid", "#7C4DEB"]] as const;

export function Shell({ children }: { children: ReactNode }) {
  const a = useApp();
  const path = usePathname();
  const [accent, setAccent] = useState("ember");
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);

  useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);

  const [title, sub] = TITLES["/" + path.split("/")[1]] ?? TITLES["/feed"];
  const isDark = () => (theme ? theme === "dark" : typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <div className="logo">S</div>
        {NAV.map(([href, icon, label]) => (
          <Link key={href} href={href} className={`nav ${path.startsWith(href) ? "on" : ""}`} aria-label={label}>
            {href === "/profile" ? <Avatar name={a.me.name} size={26} /> : <Icon n={icon} s={22} />}
            <span>{label}</span>
            {href === "/inbox" && a.unreadThreads > 0 && <span className="badge">{a.unreadThreads}</span>}
          </Link>
        ))}
      </nav>
      <main>
        <header className="top">
          <div>
            <h1>{title}</h1>
            <p>{sub}</p>
          </div>
          <div className="ctl">
            {!a.live && (
              <div className="seg" role="group" aria-label="Role">
                {(["student", "alumni", "recruiter"] as Role[]).map((r) => (
                  <button key={r} className={a.role === r ? "on" : ""} onClick={() => a.setRole(r)}>
                    {r[0].toUpperCase() + r.slice(1)}
                  </button>
                ))}
              </div>
            )}
            <div className="dots" role="group" aria-label="Accent">
              {ACCENTS.map(([k, c]) => (
                <button key={k} className={`dot ${accent === k ? "on" : ""}`} style={{ background: c }} onClick={() => setAccent(k)} aria-label={`${k} accent`} />
              ))}
            </div>
            <button className="iconbtn bell" onClick={() => { a.openModal({ t: "notifs" }); }} aria-label="Notifications">
              <Icon n="bell" s={18} />
              {a.unreadNotifs > 0 && <span className="badge">{a.unreadNotifs}</span>}
            </button>
            <button className="iconbtn" onClick={() => setTheme(isDark() ? "light" : "dark")} aria-label="Toggle dark mode">
              <Icon n={theme === "dark" ? "sun" : theme === "light" ? "moon" : "moon"} s={18} />
            </button>
          </div>
        </header>
        {children}
      </main>
      <ModalHost />
      <div id="toast" aria-live="polite">
        {a.toasts.map((t) => (
          <div key={t.id} className="t">
            <span>{t.msg}</span>
            {t.label && <button onClick={() => t.fn?.()}>{t.label}</button>}
          </div>
        ))}
      </div>
      {!a.live && <span className="chip demo-pill">Demo mode · sample data</span>}
    </div>
  );
}
