// The summary cards for the health sections of a personal page: the sleepiness rating, body
// signals and the person's own ranges. Each card's line is a count read from the engine's
// own output. Nothing here words or decides a signal: the cards open the same sections.

import type { ReactNode } from "react";
import type { SectionCard } from "@/components/SectionCards";
import type { Dismissals } from "@/lib/dismissStore";
import type { Patterns, Signal, SignalsData } from "@/lib/signals";

/** Flagged cards the person has not dismissed, and cards still collecting. */
export function countSignals(data: SignalsData, signals: Signal[] | null, who: string | undefined, dismissals: Dismissals) {
  const rules = new Map(data.rules.map((r) => [r.id, r]));
  const list = signals ?? [];
  const dismissed = (s: Signal) => !!who && s.status === "flag" && !!s.flag_key && !!rules.get(s.rule)?.dismiss && dismissals.has(who, s.flag_key);
  return {
    flagged: list.filter((s) => s.status === "flag" && !dismissed(s)).length,
    collecting: list.filter((s) => s.status === "collecting").length,
  };
}

interface Parts {
  data: SignalsData;
  /** The person's cards, or null when they are not worked out (a linked band). */
  signals: Signal[] | null;
  who?: string;
  dismissals: Dismissals;
  patterns: Patterns;
  rating?: ReactNode;
  body: ReactNode;
  ranges: ReactNode;
}

export function healthCards({ data, signals, who, dismissals, patterns, rating, body, ranges }: Parts): SectionCard[] {
  const { flagged, collecting } = countSignals(data, signals, who, dismissals);
  const learned = patterns.states.filter((s) => s.ready).length;
  return [
    {
      id: "signals",
      title: "Body signals",
      summary: !signals ? "Not worked out for your band yet" : flagged > 0 ? `${flagged} worth checking` : collecting > 0 ? `Nothing flagged, ${collecting} still collecting` : "Nothing to flag right now",
      tone: flagged > 0 ? "warn" : undefined,
      content: body,
    },
    ...(rating ? [{ id: "rating", title: "How sleepy?", summary: "One tap, set against the prediction", content: rating }] : []),
    {
      id: "patterns",
      title: "My patterns",
      summary: learned > 0 ? `${learned} of ${patterns.states.length} states learned` : "Still collecting",
      content: ranges,
    },
  ];
}
