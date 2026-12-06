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

/**
 * A row of small summary cards. The page stays one screen long: each card says its answer in
 * a line, and opens its detail in place when picked. Only the open card's detail is drawn.
 */
export default function SectionCards({ cards, label }: { cards: SectionCard[]; label: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const ids = cards.map((c) => c.id).join(",");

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

  return (
    <>
      <div className="sum-cards" role="group" aria-label={label}>
        {cards.map((c) => (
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
        ))}
      </div>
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
