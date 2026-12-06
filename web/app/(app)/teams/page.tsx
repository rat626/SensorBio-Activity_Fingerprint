"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Loading } from "@/components/Shell";
import { api, refreshAccount, useAccount } from "@/lib/account";

export default function TeamsPage() {
  const router = useRouter();
  const { account } = useAccount();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!account) return <Loading error={null} />;

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const made = await api<{ key: string }>("/api/teams", { method: "POST", body: { name } });
      refreshAccount();
      router.push(`/teams/${made.key}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The team could not be created.");
      setBusy(false);
    }
  };
  const answer = async (key: string, accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/teams/${key}/${accept ? "join" : "leave"}`, { method: "POST", body: {} });
      refreshAccount();
      if (accept) router.push(`/teams/${key}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  const owns = (account.teams ?? []).some((t) => t.role === "owner");
  const createPanel = (
          <section className="panel">
            <h2>Create a team</h2>
            <p className="sub">Name it, then add members: an invite link for real people, or the sample participants for a demo.</p>
            <form className="form-row" onSubmit={create}>
              <label className="field">
                Team name
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Night shift, Ward 4" maxLength={60} required minLength={2} />
              </label>
              <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}>
                {busy ? "Creating…" : "Create team"}
              </button>
            </form>
          </section>
  );

  const sample = (
    <Link href="/team" className="team-card">
      <span className="status-pill">Sample</span>
      <h3>Sample team</h3>
      <p className="team-meta">Real band data from hackathon participants, shown under aliases. Open it to see what a team board looks like.</p>
    </Link>
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Team</p>
          <h1>My teams</h1>
          <p className="sub">People who agree to share their state for each hour with each other.</p>
        </div>
      </header>

      {error && <p className="form-error">{error}</p>}

      {!account.signedIn ? (
        <>
          <section className="panel">
            <h2>{account.auth ? "Sign in to create or join a team" : "Accounts are not switched on yet"}</h2>
            <p className="sub">
              {account.auth
                ? "Create a team, share its invite link, and see everyone who joins on one board."
                : "This deployment runs as the public sample. The sample team below shows what a team board looks like."}
            </p>
            {account.auth && (
              <div className="form-row">
                <Link href="/sign-up?redirect_url=%2Fteams" className="btn btn-primary">
                  Create account
                </Link>
                <Link href="/sign-in?redirect_url=%2Fteams" className="btn">
                  Sign in
                </Link>
              </div>
            )}
          </section>
          <div className="card-grid">{sample}</div>
        </>
      ) : (
        <>
          {(account.invites?.length ?? 0) > 0 && (
            <section className="panel">
              <h2>Invitations</h2>
              <p className="sub">Joining shares your state for each hour with everyone on that team.</p>
              <ul className="member-list">
                {account.invites!.map((t) => (
                  <li key={t.key}>
                    <span className="member-main">
                      <span className="member-name">{t.name}</span>
                      <span className="member-sub">
                        Owned by {t.owner} · {t.people} {t.people === 1 ? "person" : "people"}
                      </span>
                    </span>
                    <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => answer(t.key, true)}>
                      Join
                    </button>
                    <button type="button" className="btn btn-small" disabled={busy} onClick={() => answer(t.key, false)}>
                      Decline
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!owns && createPanel}

          <div className="card-grid">
            {(account.teams ?? []).map((t) => (
              <Link key={t.key} href={`/teams/${t.key}`} className="team-card">
                <span className={`status-pill${t.role === "owner" ? " is-ok" : ""}`}>{t.role === "owner" ? "You own this" : "Member"}</span>
                <h3>{t.name}</h3>
                <p className="team-meta">
                  {t.people} {t.people === 1 ? "person" : "people"}
                  {t.samples ? ` · ${t.samples} sample` : ""}
                  {t.role === "member" ? ` · owned by ${t.owner}` : ""}
                </p>
                {t.role === "owner" && <span className="team-card-action">Open to add members</span>}
              </Link>
            ))}
            {sample}
          </div>

          {owns && createPanel}
        </>
      )}
    </div>
  );
}
