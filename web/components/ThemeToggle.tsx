"use client";

import { useEffect, useState } from "react";

// Light or dark look. The choice is kept in this browser (fm_theme); the page sets it before
// the first paint with the small script in app/layout.tsx, so there is no flash.
export const THEME_KEY = "fm_theme";

export default function ThemeToggle({ className = "" }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const flip = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* private mode: the choice lasts for this page only */
    }
  };
  return (
    <button type="button" className={`theme-toggle ${className}`} onClick={flip} aria-pressed={dark} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
      <span aria-hidden="true">{dark ? "☀︎" : "☾"}</span>
      {dark ? "Light mode" : "Dark mode"}
    </button>
  );
}
