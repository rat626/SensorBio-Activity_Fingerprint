"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { DATA_SOURCE } from "@/lib/config";

const TABS = [
  { href: "/", label: "Room" },
  { href: "/replay", label: "Replay" },
  { href: "/person", label: "Person" },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/" className="brand">
          Fatigue Map
        </Link>
        <nav className="tabs" aria-label="Screens">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className={active(t.href) ? "tab is-active" : "tab"} aria-current={active(t.href) ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        {DATA_SOURCE === "mock" && <span className="badge badge-mock">Mock data</span>}
      </header>
      <main className="main">{children}</main>
    </div>
  );
}

export function Loading({ error }: { error: string | null }) {
  return <div className="notice">{error ? `The data files could not be loaded. ${error}` : "Loading the map…"}</div>;
}
