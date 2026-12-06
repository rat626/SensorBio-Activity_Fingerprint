"use client";

import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import AccountSlot from "@/components/AccountSlot";
import { Icon, type IconName } from "@/components/Icon";
import Logo from "@/components/Logo";
import { ModeAsk, ModeGate, ModeSwitch } from "@/components/Mode";
import { AUTH_ENABLED, DATA_SOURCE } from "@/lib/config";
import { homeFor, shows, type Section } from "@/lib/mode";
import { useMode } from "@/lib/modeStore";

export { Icon };

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  /** Only shown when sign-in is set up on this deployment. */
  needsAuth?: boolean;
  /** A link to a part of another item's page: never marked as the current page. */
  anchor?: boolean;
  /** Only shown in Personal mode, where the Team menu is hidden, so teams can still be found. */
  personalOnly?: boolean;
}

const NAV: { group: string; section: Section; items: NavItem[] }[] = [
  {
    group: "Team",
    section: "team",
    items: [
      { href: "/team", label: "Overview", icon: "grid", exact: true },
      { href: "/team/replay", label: "Replay", icon: "play" },
      { href: "/person", label: "People", icon: "users" },
      { href: "/teams", label: "My teams", icon: "team", needsAuth: true },
    ],
  },
  {
    group: "Personal",
    section: "personal",
    items: [
      { href: "/me", label: "My map", icon: "user" },
      { href: "/me#signals", label: "Body signals", icon: "pulse", anchor: true },
      { href: "/me#patterns", label: "My patterns", icon: "layers", anchor: true },
      { href: "/me#calendar", label: "My calendar", icon: "calendar", anchor: true },
      { href: "/me#ask", label: "Ask about my day", icon: "chat", anchor: true },
    ],
  },
  {
    group: "Account",
    section: "shared",
    items: [
      { href: "/account", label: "Band link and settings", icon: "link" },
      { href: "/teams", label: "Start or join a team", icon: "team", needsAuth: true, personalOnly: true },
    ],
  },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { mode } = useMode();
  // On a phone the menu is a button that opens a list, so no item is ever cut off.
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  const active = (item: NavItem) => !item.anchor && (item.exact ? path === item.href : path === item.href || path.startsWith(`${item.href}/`));
  return (
    <div className="app">
      <aside className={menu ? "sidebar is-menu-open" : "sidebar"}>
        <Link href={homeFor(mode)} className="brand" aria-label="Vigil home">
          <Logo />
          <span>Vigil</span>
        </Link>
        <ModeSwitch />
        <button type="button" className="menu-btn" aria-expanded={menu} aria-controls="site-menu" onClick={() => setMenu(!menu)}>
          {menu ? "Close" : "Menu"}
        </button>
        <nav className="nav" id="site-menu" aria-label="Sections" onClick={() => setMenu(false)}>
          {NAV.filter((g) => shows(mode, g.section)).map((g) => (
            <div key={g.group} className="nav-group">
              <p className="nav-label">{g.group}</p>
              {g.items.filter((item) => (AUTH_ENABLED || !item.needsAuth) && (!item.personalOnly || mode === "personal")).map((item) => (
                item.anchor && path === item.href.split("#")[0] ? (
                  // Already on that page: a plain link, so the browser reports the new #part and the card opens.
                  <a key={item.href} href={item.href} className="nav-item">
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </a>
                ) : (
                  <Link key={item.href} href={item.href} className={active(item) ? "nav-item is-active" : "nav-item"} aria-current={active(item) ? "page" : undefined}>
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                )
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <ThemeToggle />
          <AccountSlot />
          <p className="sidebar-note">
            {DATA_SOURCE === "mock" ? "Invented sample data." : `${mode === "personal" ? "Sample data" : "Sample team"}: real hackathon participants, shown under aliases.`}
          </p>
        </div>
      </aside>
      <main className="main">
        <ModeGate />
        <ModeAsk />
        {children}
      </main>
    </div>
  );
}

export function Loading({ error }: { error: string | null }) {
  return <div className="notice">{error ? `The data files could not be loaded. ${error}` : "Loading the map…"}</div>;
}
