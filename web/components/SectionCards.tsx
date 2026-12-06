"use client";

import { useEffect, useState, type ReactNode } from "react";

export interface SectionCard {
  /** Also the address: /me#<id> opens this card. */
  id: string;
  title: string;
  /** One short line: the answer, not a description. */
  summary: ReactNode;
  /** "warn" marks a card that has something to look at. */
  tone?: "warn" | "ok";
  content: ReactNode;
}

/** How many cards are shown before the rest go behind "More". Our own choice, to keep the first screen short. */
export const MAIN_CARDS = 5;
/** Up to this many cards are all shown: a "More" row for one card would only add a tap. */
const SHOW_ALL_UP_TO = 6;
/** Which cards come first when there are too many, most used first. Ids not listed keep their place after these. */
const MAIN_ORDER = ["ring", "calendar", "ask", "signals", "patterns", "days", "usual", "clock", "fingerprint", "rating", "age"];

/** Splits the cards into the main row and the "More" row. Both keep the order they were given in. Pure, so it can be tested. */
export function splitCards<T extends { id: string }>(cards: T[], main = MAIN_CARDS): { main: T[]; more: T[] } {
  if (cards.length <= SHOW_ALL_UP_TO) return { main: cards, more: [] };
  const place = (id: string) => (MAIN_ORDER.includes(id) ? MAIN_ORDER.indexOf(id) : MAIN_ORDER.length);
  const top = new Set(
    cards
      .map((c, i) => ({ id: c.id, at: place(c.id), i }))
      .sort((a, b) => a.at - b.at || a.i - b.i)
      .slice(0, main)
      .map((c) => c.id),
  );
  return { main: cards.filter((c) => top.has(c.id)), more: cards.filter((c) => !top.has(c.id)) };
}

/**
 * A row of small summary cards. The page stays one screen long: each card says its answer in
 * a line, and opens its detail in place when picked. Only the open card's detail is drawn.
 */
export default function SectionCards({ cards, label, initial = null }: { cards: SectionCard[]; label: string; /** Card open on arrival when the address names none. */ initial?: string | null }) {
  const [open, setOpen] = useState<string | null>(initial && cards.some((c) => c.id === initial) ? initial : null);
  const [showMore, setShowMore] = useState(false);
  const ids = cards.map((c) => c.id).join(",");
  const { main, more } = splitCards(cards);
  // A card opened by a link or the menu is always visible, even when it sits in the "More" row.
  const moreOpen = showMore || more.some((c) => c.id === open);

  // A link such as /me#calendar opens that card and scrolls to its detail.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      const id = window.location.hash.slice(1);
      if (!id || !ids.split(",").includes(id)) return;
      setOpen(id);
      let tries = 0;
      clearInterval(timer);
      timer = setInterval(() => {
        const el = document.getElementById("section-detail");
        if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
        if (el || ++tries >= 10) clearInterval(timer);
      }, 120);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      clearInterval(timer);
    };
  }, [ids]);

  const pick = (id: string | null) => {
    setOpen(id);
    // Keep the address in step, so a reload or a menu link lands on the same card.
    window.history.replaceState(null, "", id ? `#${id}` : window.location.pathname + window.location.search);
  };
  const current = cards.find((c) => c.id === open) ?? null;
  const toggleMore = () => {
    // Closing the row also closes a card that lives in it.
    if (moreOpen && more.some((c) => c.id === open)) pick(null);
    setShowMore(!moreOpen);
  };
  const card = (c: SectionCard) => (
    <button
      key={c.id}
      type="button"
      className={`sum-card${c.id === open ? " is-open" : ""}${c.tone ? ` is-${c.tone}` : ""}`}
      aria-expanded={c.id === open}
      aria-controls="section-detail"
      onClick={() => pick(c.id === open ? null : c.id)}
    >
      <span className="sum-title">{c.title}</span>
      <span className="sum-text">{c.summary}</span>
    </button>
  );

  return (
    <>
      <div className="sum-cards" role="group" aria-label={label}>
        {main.map(card)}
        {more.length > 0 && (
          <button type="button" className={`sum-card sum-more${moreOpen ? " is-open" : ""}`} aria-expanded={moreOpen} aria-controls="sum-more-row" onClick={() => toggleMore()}>
            <span className="sum-title">{moreOpen ? "Less" : "More"}</span>
            <span className="sum-text">{more.map((c) => c.title).join(", ")}</span>
          </button>
        )}
      </div>
      {more.length > 0 && moreOpen && (
        <div className="sum-cards sum-cards-more" id="sum-more-row" role="group" aria-label={`${label}, more`}>
          {more.map(card)}
        </div>
      )}
      {current && (
        <div className="section-detail" id="section-detail">
          <div className="section-detail-head">
            <h2>{current.title}</h2>
            <button type="button" className="btn btn-small" onClick={() => pick(null)}>
              Close
            </button>
          </div>
          {current.content}
        </div>
      )}
    </>
  );
}
