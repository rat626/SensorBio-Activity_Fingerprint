"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { MODE_HINT, MODE_QUESTION, MODES, modeLabel, sectionOf, shows, startFor, type Mode } from "@/lib/mode";
import { useMode } from "@/lib/modeStore";

const MODE_ICON: Record<Mode, IconName> = { personal: "user", team: "users", both: "layers" };

/** The three choices as cards. Used by the first-visit question, the landing page and Account. */
export function ModeCards({ current, busy, onPick }: { current: Mode | null; busy?: boolean; onPick: (mode: Mode) => void }) {
  return (
    <div className="mode-cards" role="group" aria-label={MODE_QUESTION}>
      {MODES.map((m) => (
        <button key={m.mode} type="button" className={current === m.mode ? "mode-card is-current" : "mode-card"} aria-pressed={current === m.mode} disabled={busy} onClick={() => onPick(m.mode)}>
          <span className="mode-card-icon">
            <Icon name={MODE_ICON[m.mode]} />
          </span>
          <span className="mode-card-text">
            <strong>
              {m.label}
              {current === m.mode && <span className="status-pill is-ok">In use</span>}
            </strong>
            <span>{m.text}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Saves a choice and, when the page being looked at is not part of the new mode, moves to one that is. */
function usePick(stay = false) {
  const router = useRouter();
  const path = usePathname();
  const { save } = useMode();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = async (mode: Mode, go?: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await save(mode);
      if (go) router.push(go);
      else if (!stay && !shows(mode, sectionOf(path))) router.push(startFor(mode));
    } catch (e) {
      setProblem(e instanceof Error ? `Your choice is in use in this browser, but it could not be saved to your account (${e.message}).` : "Your choice could not be saved to your account.");
    } finally {
      setBusy(false);
    }
  };
  return { pick, busy, problem };
}

/** The first-visit question. Not a blocking screen: the page underneath stays usable. */
export function ModeAsk() {
  const { ask, decideLater } = useMode();
  const { pick, busy, problem } = usePick();
  if (!ask) return null;
  return (
    <section className="mode-ask mode-ask-slim" aria-labelledby="mode-ask-title">
      <p id="mode-ask-title" className="mode-ask-q">
        <strong>{MODE_QUESTION}</strong> <span>{MODE_HINT}</span>
      </p>
      <div className="mode-ask-picks" role="group" aria-label={MODE_QUESTION}>
        {MODES.map((m) => (
          <button key={m.mode} type="button" className="btn btn-small" title={m.text} disabled={busy} onClick={() => void pick(m.mode)}>
            {m.label}
          </button>
        ))}
        <button type="button" className="btn btn-ghost btn-small" onClick={decideLater}>
          Decide later
        </button>
      </div>
      {problem && <p className="form-error">{problem}</p>}
    </section>
  );
}

/** The same choice as a settings panel, for the Account page. */
export function ModeSettings() {
  const { chosen, mode, ready } = useMode();
  const { pick, busy, problem } = usePick(true);
  return (
    <section className="panel" id="mode">
      <h2>{MODE_QUESTION}</h2>
      <p className="sub">
        {chosen ? `You are using ${modeLabel(mode)}.` : "Nothing chosen yet, so everything is shown."} The choice changes which pages and sections you see. It does
        not change any state, score or rule.
      </p>
      <ModeCards current={chosen} busy={busy || !ready} onPick={(m) => void pick(m)} />
      {problem && <p className="form-error">{problem}</p>}
    </section>
  );
}

/** The choice on the landing page: picking one opens the first page of that mode. */
export function ModeLanding() {
  const { chosen } = useMode();
  const { pick, busy, problem } = usePick(true);
  return (
    <>
      <ModeCards current={chosen} busy={busy} onPick={(m) => void pick(m, startFor(m))} />
      {problem && <p className="form-error">{problem}</p>}
    </>
  );
}

/** The switch in the sidebar: three buttons on a wide screen, a menu on a phone. */
export function ModeSwitch() {
  const { mode, ready } = useMode();
  const { pick, busy } = usePick();
  return (
    <div className="mode-switch">
      <p className="nav-label" id="mode-switch-label">
        Mode
      </p>
      <div className="mode-seg" role="group" aria-labelledby="mode-switch-label">
        {MODES.map((m) => (
          <button key={m.mode} type="button" className={mode === m.mode ? "is-active" : undefined} aria-pressed={mode === m.mode} title={m.text} disabled={busy || !ready} onClick={() => void pick(m.mode)}>
            {m.label}
          </button>
        ))}
      </div>
      <select className="mode-select" aria-label="Mode" value={mode} disabled={busy || !ready} onChange={(e) => void pick(e.target.value as Mode)}>
        {MODES.map((m) => (
          <option key={m.mode} value={m.mode}>
            {m.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Shown when a link opens a page that the chosen mode leaves out. The page still works
 * underneath, so shared links and bookmarks never break.
 */
export function ModeGate() {
  const path = usePathname();
  const { mode, chosen } = useMode();
  const { pick, busy } = usePick(true);
  const section = sectionOf(path);
  if (!chosen || shows(mode, section) || section === "shared") return null;
  const other: Mode = section === "team" ? "team" : "personal";
  return (
    <div className="mode-gate" role="note">
      <p>
        <strong>You are in {modeLabel(mode)} mode,</strong> and this is a {section === "team" ? "team" : "personal"} page. It still works. Switch if you want it in
        your menu.
      </p>
      <div className="mode-gate-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void pick("both")}>
          Switch to Both
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void pick(other)}>
          Switch to {modeLabel(other)}
        </button>
        <a className="btn btn-ghost btn-small" href={startFor(mode)}>
          Back to {mode === "personal" ? "My map" : "the team"}
        </a>
      </div>
    </div>
  );
}
