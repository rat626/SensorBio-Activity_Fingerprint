"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import AccountSlot from "@/components/AccountSlot";
import Logo from "@/components/Logo";
import { AUTH_ENABLED, DATA_SOURCE } from "@/lib/config";

type IconName = "grid" | "play" | "users" | "user" | "team" | "link";

const ICONS: Record<IconName, ReactNode> = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l6-3.5z" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <circle cx="17.5" cy="9" r="2.5" />
      <path d="M17.5 14.5c2.2.2 3.7 1.7 4.2 4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20.5c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5" />
    </>
  ),
  team: (
    <>
      <circle cx="12" cy="5.5" r="2.5" />
      <circle cx="5" cy="17" r="2.5" />
      <circle cx="19" cy="17" r="2.5" />
      <path d="M10.7 7.7 6.3 14.8M13.3 7.7l4.4 7.1M7.5 17h9" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
    </>
  ),
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  /** Only shown when sign-in is set up on this deployment. */
  needsAuth?: boolean;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Team",
    items: [
      { href: "/team", label: "Overview", icon: "grid", exact: true },
      { href: "/team/replay", label: "Replay", icon: "play" },
      { href: "/person", label: "People", icon: "users" },
      { href: "/teams", label: "My teams", icon: "team", needsAuth: true },
    ],
  },
  {
    group: "Personal",
    items: [
      { href: "/me", label: "My map", icon: "user" },
      { href: "/account", label: "Sensor Bio link", icon: "link", needsAuth: true },
    ],
  },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = (item: NavItem) => (item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`));
  return (
    <div className="app">
      <aside className="sidebar">
        <Link href="/" className="brand" aria-label="Fatigue Map home">
          <Logo />
          <span>Fatigue Map</span>
        </Link>
        <nav className="nav" aria-label="Sections">
          {NAV.map((g) => (
            <div key={g.group} className="nav-group">
              <p className="nav-label">{g.group}</p>
              {g.items.filter((item) => AUTH_ENABLED || !item.needsAuth).map((item) => (
                <Link key={item.href} href={item.href} className={active(item) ? "nav-item is-active" : "nav-item"} aria-current={active(item) ? "page" : undefined}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <AccountSlot />
          <p className="sidebar-note">
            {DATA_SOURCE === "mock" ? "Invented sample data." : "Sample team: real Sensor Bio wearers, shown under aliases."}
          </p>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

export function Loading({ error }: { error: string | null }) {
  return <div className="notice">{error ? `The data files could not be loaded. ${error}` : "Loading the map…"}</div>;
}
