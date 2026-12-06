"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Legend from "@/components/Legend";
import { Loading } from "@/components/Shell";
import { api, refreshAccount } from "@/lib/account";
import { useData } from "@/lib/data";
import { ageLabel } from "@/lib/live";
import { stateDef } from "@/lib/states";
import { dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";
import { headsUp, headsUpText } from "@/lib/outlook";
import type { TimelineRow } from "@/lib/types";

interface Member {
  id: string;
  name: string;
  role: "owner" | "member";
  linked: boolean;
  you: boolean;
}
interface Detail {
  key: string;
  name: string;
  role: "owner" | "member";
  members: Member[];
  invite_url: string | null;
  invited: string[];
}
interface BoardMember extends Member {
  rows: TimelineRow[];
  reading_age_minutes: number | null;
  as_of: string | null;
  error?: string;
}

const LOAD: Record<string, number> = { fatigued: 0, recovering: 1, active: 2, rested: 3, asleep: 4 };

export default function TeamPage() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const { data } = useData();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [board, setBoard] = useState<BoardMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadDetail = useCallback(() => api<Detail>(`/api/teams/${key}`).then(setDetail, (e: Error) => setError(e.message)), [key]);
  const loadBoard = useCallback(
    () => api<{ members: BoardMember[] }>(`/api/teams/${key}/board`).then((b) => setBoard(b.members), () => setBoard([])),
    [key],
  );
  useEffect(() => {
    loadDetail();
    loadBoard();
    const id = setInterval(loadBoard, 120_000);
    return () => clearInterval(id);
  }, [loadDetail, loadBoard]);

  if (error) {
    return (
      <div className="page page-narrow">
        <section className="panel">
          <h1>Team not available</h1>
          <p className="sub">{error} You can only open teams you belong to.</p>
          <div className="form-row">
            <Link href="/teams" className="btn">
              My teams
            </Link>
          </div>
        </section>
      </div>
    );
  }
  if (!detail || !data) return <Loading error={null} />;
  const { map } = data;
  const owner = detail.role === "owner";

  const act = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      setNote({ ok: true, text: done });
      after?.();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That did not work." });
    } finally {
      setBusy(false);
    }
  };
  const invite = (e: FormEvent) => {
    e.preventDefault();
    act(
      async () => {
        const r = await api<{ emailed: boolean }>(`/api/teams/${key}/invite`, { method: "POST", body: { email } });
        setEmail("");
        return r;
      },
      "Invitation saved. They will see it under My teams after signing in with that email. New people also get an email with a sign-up link when email sending is on.",
      loadDetail,
    );
  };
  const copy = async () => {
    if (!detail.invite_url) return;
    try {
      await navigator.clipboard.writeText(detail.invite_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNote({ ok: false, text: "Copying is blocked in this browser. Select the link and copy it by hand." });
    }
  };

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const linked = (board ?? []).filter((m) => m.linked);
  const today = linked.map((m) => m.as_of).filter((t): t is string => !!t).sort().pop();
  const todayDay = today ? dayOf(today) : null;
  const nowHour = today ? hourOf(today) : null;
  const rowsToday = (m: BoardMember) => {
    const by: (TimelineRow | undefined)[] = Array(24).fill(undefined);
    for (const r of m.rows) if (todayDay && dayOf(r.t) === todayDay) by[hourOf(r.t)] = r;
    return by;
  };
  const latest = (m: BoardMember) => m.rows[m.rows.length - 1];
  const sorted = [...(board ?? [])].sort((a, b) => (LOAD[latest(a)?.state ?? ""] ?? 5) - (LOAD[latest(b)?.state ?? ""] ?? 5) || a.name.localeCompare(b.name));
  const strained = linked.filter((m) => ["fatigued", "recovering"].includes(latest(m)?.state ?? "")).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            {owner ? "You own this team" : "Member"} · {detail.members.length} {detail.members.length === 1 ? "person" : "people"}
          </p>
          <h1>{detail.name}</h1>
          <p className="sub">Everyone on this team can see this page. People appear on the board once they link their Sensor Bio band.</p>
        </div>
        <Legend map={map} withAsleep />
      </header>

      {note && <p className={note.ok ? "form-ok" : "form-error"}>{note.text}</p>}

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">People</span>
          <span className="kpi-value">{detail.members.length}</span>
          <span className="kpi-note">{detail.members.filter((m) => m.linked).length} with a band linked</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Under load now</span>
          <span className="kpi-value">
            {board ? strained : "–"}
            <small> of {linked.length}</small>
          </span>
          <span className="kpi-note">Recovering or Fatigued</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Fatigued now</span>
          <span className="kpi-value">{board ? linked.filter((m) => latest(m)?.state === "fatigued").length : "–"}</span>
          <span className="kpi-note">Strained and past 16 h effective time awake</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Asleep now</span>
          <span className="kpi-value">{board ? linked.filter((m) => latest(m)?.state === "asleep").length : "–"}</span>
          <span className="kpi-note">{todayDay ? dayLabel(todayDay) : "No readings yet"}</span>
        </div>
      </div>

      <section className="panel">
        <h2>Today, hour by hour</h2>
        <p className="sub">One row per person, one column per hour. People under the most load right now are at the top. Refreshes every two minutes.</p>
        {!board ? (
          <p className="notice">Reading everyone&apos;s bands…</p>
        ) : (
          <div className="board" role="table" aria-label="State of each team member for each hour of today">
            <div className="board-row board-head" role="row">
              <span role="columnheader">Person</span>
              <span className="board-cells board-axis" role="columnheader" aria-label="Hour of the day">
                {hours.map((h) => (
                  <span key={h} className={h === nowHour ? "is-now" : undefined}>
                    {h === nowHour ? "now" : h % 3 === 0 ? hourLabel(h, true) : ""}
                  </span>
                ))}
              </span>
              <span role="columnheader">State now</span>
              <span role="columnheader" className="board-hours-head">
                Reading
              </span>
            </div>
            {sorted.map((m) => {
              const by = rowsToday(m);
              const last = latest(m);
              const s = stateDef(map, last?.state);
              const heads = last ? headsUp(m.rows, last.state) : null;
              const flag = heads ? headsUpText(heads) : null;
              return (
                <div key={m.id} className="board-row" role="row">
                  <span className="board-name" role="cell">
                    <span className="avatar">{m.name.charAt(0).toUpperCase()}</span>
                    <span className="board-name-text">
                      {m.name}
                      {m.you ? " (you)" : ""}
                    </span>
                  </span>
                  <span className="board-cells" role="cell">
                    {hours.map((h) => {
                      const r = by[h];
                      return (
                        <span
                          key={h}
                          className={`board-cell${r ? "" : " is-empty"}${h === nowHour ? " is-now" : ""}`}
                          style={r ? { background: stateDef(map, r.state).color } : undefined}
                          title={`${m.name}, ${hourLabel(h)}: ${r ? stateDef(map, r.state).label : "no reading"}`}
                        />
                      );
                    })}
                  </span>
                  <span className="board-state" role="cell">
                    {m.linked && last ? (
                      <>
                        <span className="swatch" style={{ background: s.color }} />
                        <span>
                          <strong>{s.label}</strong>
                          {flag && (
                            <small className="board-flag" title={flag.why}>
                              {flag.flag}
                            </small>
                          )}
                        </span>
                      </>
                    ) : (
                      <span className="status-pill">{m.linked ? (m.error ?? "No readings today") : "Band not linked"}</span>
                    )}
                  </span>
                  <span className="board-hours" role="cell">
                    {m.reading_age_minutes != null ? ageLabel(m.reading_age_minutes).replace(" old", "") : ""}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <p className="footnote">
          Each hour is placed on the shared state map using the group&apos;s averages, so treat it as approximate until a person has enough history of their own.
        </p>
      </section>

      {owner && detail.invite_url && (
        <section className="panel">
          <h2>Invite people</h2>
          <p className="sub">
            Nobody can be added without agreeing to it, because joining shares their body states with the team. Send the link, or invite by email and they
            accept after signing in.
          </p>
          <div className="copy-row">
            <input className="input" readOnly value={detail.invite_url} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
            <button type="button" className="btn btn-primary" onClick={copy}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              title="Makes a new link and switches the old one off"
              onClick={() => act(() => api(`/api/teams/${key}`, { method: "PATCH", body: { rotate: true } }), "New invite link made. The old one no longer works.", loadDetail)}
            >
              New link
            </button>
          </div>
          <form className="form-row" onSubmit={invite}>
            <label className="field">
              Invite by email
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required />
            </label>
            <button type="submit" className="btn" disabled={busy || !email}>
              Send invitation
            </button>
          </form>
          {detail.invited.length > 0 && <p className="footnote">Invited, not joined yet: {detail.invited.join(", ")}</p>}
        </section>
      )}

      <section className="panel">
        <h2>Members</h2>
        <ul className="member-list">
          {detail.members.map((m) => (
            <li key={m.id}>
              <span className="avatar">{m.name.charAt(0).toUpperCase()}</span>
              <span className="member-main">
                <span className="member-name">
                  {m.name}
                  {m.you ? " (you)" : ""}
                </span>
                <span className="member-sub">{m.role === "owner" ? "Owner" : "Member"}</span>
              </span>
              <span className={`status-pill ${m.linked ? "is-ok" : "is-warn"}`}>{m.linked ? "Band linked" : "Band not linked"}</span>
              {m.you && !m.linked && (
                <Link href="/account" className="btn btn-small">
                  Link my band
                </Link>
              )}
              {owner && !m.you && (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  disabled={busy}
                  onClick={() =>
                    act(() => api(`/api/teams/${key}/leave`, { method: "POST", body: { userId: m.id } }), `${m.name} was removed from the team.`, () => {
                      loadDetail();
                      loadBoard();
                    })
                  }
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="form-row">
          {owner ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`Delete the team "${detail.name}" for everyone? This cannot be undone.`)) return;
                act(() => api(`/api/teams/${key}`, { method: "DELETE" }), "Team deleted.", () => {
                  refreshAccount();
                  router.push("/teams");
                });
              }}
            >
              Delete team
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() =>
                act(() => api(`/api/teams/${key}/leave`, { method: "POST", body: {} }), "You left the team.", () => {
                  refreshAccount();
                  router.push("/teams");
                })
              }
            >
              Leave team
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
