"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Legend from "@/components/Legend";
import { Loading } from "@/components/Shell";
import TeamBoard, { readBoard } from "@/components/TeamBoard";
import { api, refreshAccount, useAccount } from "@/lib/account";
import { NICKNAME_LENGTH, nicknameId, teamIdOf } from "@/lib/nicknames";
import { useData } from "@/lib/data";
import { ageLabel } from "@/lib/live";
import { personLabel, stateDef } from "@/lib/states";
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
  /** Aliases of the sample participants the owner added. */
  samples?: string[];
}
interface BoardMember extends Member {
  rows: TimelineRow[];
  reading_age_minutes: number | null;
  as_of: string | null;
  error?: string;
}

const LOAD: Record<string, number> = { fatigued: 0, recovering: 1, active: 2, rested: 3, asleep: 4 };

/** The owner's own name for one member. Saved to the owner's account only. */
function NameField({ value, label, busy, onSave }: { value: string; label: string; busy: boolean; onSave: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const changed = text.trim() !== value;
  return (
    <form
      className="name-field"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) onSave(text.trim() || null);
      }}
    >
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={NICKNAME_LENGTH} placeholder="Your name for them" aria-label={`Your name for ${label}`} />
      {changed && (
        <button type="submit" className="btn btn-small btn-primary" disabled={busy}>
          Save
        </button>
      )}
    </form>
  );
}

export default function TeamPage() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const { data } = useData();
  const { account } = useAccount();
  const [detail, setDetail] = useState<Detail | null>(null);
  // Add members: open by itself while the team is only its owner. Null means "not chosen by hand yet".
  const [adding, setAdding] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null);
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
  const teamId = teamIdOf(key) ?? "";
  const nick = (kind: "sample" | "member", who: string) => {
    const id = nicknameId(kind, who, teamId);
    return (id && owner && account?.nicknames?.[id]) || null;
  };
  // Sample participants: public sample data under aliases, added by the owner for a demo.
  const samples = (detail.samples ?? []).filter((a) => data.now.people.some((p) => p.alias === a));
  const sampleNow = data.now.people.filter((p) => samples.includes(p.alias));
  const sampleNames = Object.fromEntries(samples.map((a) => [a, nick("sample", a) ?? personLabel(data.people, a)]));
  const sampleRead = readBoard(data.timeline, sampleNow);
  const everyAlias = data.now.people.map((p) => p.alias);
  const choice = picked ?? samples;
  const showAdd = owner && (adding ?? (detail.members.length === 1 && samples.length === 0));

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
  const saveSamples = (list: string[]) =>
    act(
      () => api(`/api/teams/${key}`, { method: "PATCH", body: { samples: list } }),
      list.length === 0 ? "Sample participants removed." : `${list.length} sample ${list.length === 1 ? "participant is" : "participants are"} on the team. Give them your own names under Members.`,
      () => {
        setPicked(null);
        loadDetail();
        refreshAccount();
      },
    );
  const saveName = (kind: "sample" | "member", who: string, name: string | null) => {
    const id = nicknameId(kind, who, teamId);
    if (!id) return;
    act(() => api("/api/me/nicknames", { method: "PUT", body: { id, name } }), name ? `Saved. Only you see the name "${name}".` : "Name removed.", refreshAccount);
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
  const isStrained = (state: string | undefined) => state === "fatigued" || state === "recovering";
  const strained = linked.filter((m) => isStrained(latest(m)?.state)).length + sampleNow.filter((p) => isStrained(p.state)).length;
  const heading =
    linked.filter((m) => {
      const last = latest(m);
      return last ? !!headsUp(m.rows, last.state) : false;
    }).length + sampleNow.filter((p) => sampleRead.get(p.alias)?.flag).length;
  const seen = linked.length + sampleNow.length;
  const asleep = linked.filter((m) => latest(m)?.state === "asleep").length + sampleNow.filter((p) => p.state === "asleep").length;
  const total = detail.members.length + samples.length;
  const snapshot = data.now.as_of;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            {owner ? "You own this team" : "Member"} · {total} {total === 1 ? "person" : "people"}
            {samples.length > 0 ? ` (${samples.length} sample)` : ""}
          </p>
          <h1>{detail.name}</h1>
        </div>
        <div className="page-actions">
          {owner && (
            <button type="button" className="btn btn-primary" aria-expanded={showAdd} onClick={() => setAdding(!showAdd)}>
              {showAdd ? "Done adding" : "Add members"}
            </button>
          )}
          <Legend map={map} withAsleep />
        </div>
      </header>

      {note && <p className={note.ok ? "form-ok" : "form-error"}>{note.text}</p>}

      {showAdd && detail.invite_url && (
        <section className="panel add-members" id="add">
          <div className="add-col">
            <h2>Invite people</h2>
            <p className="sub">Send this link. Each person joins with their own band by accepting.</p>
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
                Or invite by email
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required />
              </label>
              <button type="submit" className="btn" disabled={busy || !email}>
                Send
              </button>
            </form>
            {detail.invited.length > 0 && <p className="footnote">Invited, not joined yet: {detail.invited.join(", ")}</p>}
          </div>
          <div className="add-col">
            <h2>Add sample participants</h2>
            <p className="sub">For a demo. Real band data from hackathon participants, under aliases, as of the saved snapshot.</p>
            <div className="sample-picks" role="group" aria-label="Sample participants on this team">
              {everyAlias.map((a) => (
                <label key={a} className={choice.includes(a) ? "sample-pick is-on" : "sample-pick"}>
                  <input type="checkbox" checked={choice.includes(a)} onChange={(e) => setPicked(e.target.checked ? [...choice, a] : choice.filter((x) => x !== a))} />
                  {personLabel(data.people, a)}
                </label>
              ))}
            </div>
            <div className="form-row">
              <button type="button" className="btn btn-primary" disabled={busy || everyAlias.every((a) => samples.includes(a))} onClick={() => saveSamples(everyAlias)}>
                Add all {everyAlias.length}
              </button>
              <button type="button" className="btn" disabled={busy || picked === null || (choice.length === samples.length && choice.every((a) => samples.includes(a)))} onClick={() => saveSamples(choice)}>
                Save selection
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">Heading for a tired stretch</span>
          <span className="kpi-value">
            {board ? heading : "–"}
            <small> of {seen}</small>
          </span>
          <span className="kpi-note">In the next few hours</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Recovering or Fatigued now</span>
          <span className="kpi-value">
            {board ? strained : "–"}
            <small> of {seen}</small>
          </span>
          <span className="kpi-note">Low HRV with a raised heart rate</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Asleep now</span>
          <span className="kpi-value">{board ? asleep : "–"}</span>
          <span className="kpi-note">At the newest reading</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">People</span>
          <span className="kpi-value">{total}</span>
          <span className="kpi-note">
            {detail.members.filter((m) => m.linked).length} with a band linked{samples.length > 0 ? `, ${samples.length} sample` : ""}
          </span>
        </div>
      </div>

      {samples.length > 0 && (
        <section className="panel">
          <h2>Sample members</h2>
          <p className="sub">
            Saved snapshot of {dayLabel(dayOf(snapshot))}, {hourLabel(hourOf(snapshot))}. Soonest tired stretch first. Click a row for the person.
          </p>
          <TeamBoard
            map={map}
            people={data.people}
            timeline={data.timeline}
            now={sampleNow}
            day={dayOf(snapshot)}
            nowHour={hourOf(snapshot)}
            names={sampleNames}
            hrefFor={(a) => `/person/${encodeURIComponent(a)}?team=${encodeURIComponent(key)}`}
            sample
          />
        </section>
      )}

      {(samples.length === 0 || linked.length > 0) && (
      <section className="panel">
        <h2>Today, hour by hour</h2>
        <p className="sub">One row per person with a linked band. Most loaded first. Refreshes every two minutes.</p>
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
        <p className="footnote">Approximate until a person has enough history of their own: hours are placed using the group&apos;s averages.</p>
      </section>
      )}

      <section className="panel" id="members">
        <h2>Members</h2>
        {owner && (samples.length > 0 || detail.members.length > 1) && (
          <p className="sub">
            Give people your own names. Only you see them. Use invented names for sample participants: they are real hackathon participants shown under aliases.
          </p>
        )}
        <ul className="member-list">
          {detail.members.map((m) => (
            <li key={m.id}>
              <span className="avatar">{(nick("member", m.id) ?? m.name).charAt(0).toUpperCase()}</span>
              <span className="member-main">
                <span className="member-name">
                  {nick("member", m.id) ?? m.name}
                  {m.you ? " (you)" : ""}
                </span>
                <span className="member-sub">
                  {nick("member", m.id) ? `${m.name} · ` : ""}
                  {m.role === "owner" ? "Owner" : "Member"}
                </span>
              </span>
              {owner && !m.you && <NameField value={nick("member", m.id) ?? ""} label={m.name} busy={busy} onSave={(name) => saveName("member", m.id, name)} />}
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
          {samples.map((a) => {
            const label = personLabel(data.people, a);
            const mine = nick("sample", a);
            return (
              <li key={`sample-${a}`}>
                <span className="avatar">{(mine ?? a).charAt(0).toUpperCase()}</span>
                <span className="member-main">
                  <span className="member-name">{mine ?? label}</span>
                  <span className="member-sub">{mine ? `${label} · ` : ""}Sample participant</span>
                </span>
                {owner && <NameField value={mine ?? ""} label={label} busy={busy} onSave={(name) => saveName("sample", a, name)} />}
                <span className="status-pill pill-sample">Sample</span>
                {owner && (
                  <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => saveSamples(samples.filter((x) => x !== a))}>
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {owner && !showAdd && (
          <div className="form-row">
            <button type="button" className="btn btn-primary" onClick={() => {
                setAdding(true);
                setTimeout(() => document.getElementById("add")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
              }}>
              Add members
            </button>
          </div>
        )}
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
