"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import AgeField from "@/components/AgeField";
import { ModeSettings } from "@/components/Mode";
import { Loading } from "@/components/Shell";
import { api, refreshAccount, useAccount } from "@/lib/account";
import { useMode } from "@/lib/modeStore";
import { dayLabel } from "@/lib/time";

const RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Your Sensor Bio account is linked." },
  denied: { ok: false, text: "Sensor Bio did not approve the link. Nothing was changed." },
  mismatch: { ok: false, text: "That link attempt could not be matched to your session. Start again from this page." },
  failed: { ok: false, text: "Sensor Bio did not complete the link. Try again in a minute." },
  unavailable: { ok: false, text: "Signing in with Sensor Bio is not set up on this deployment yet." },
};

export default function AccountPage() {
  const { account } = useAccount();
  const { mode } = useMode();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("link");
    if (r && RESULT[r]) {
      setNote(RESULT[r]);
      window.history.replaceState(null, "", "/account");
    }
  }, []);

  if (!account) return <Loading error={null} />;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      setNote({ ok: true, text: done });
      refreshAccount();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "That did not work." });
    } finally {
      setBusy(false);
    }
  };

  const link = account.link;
  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <p className="eyebrow">Account</p>
          <h1>Band link and settings</h1>
          <p className="sub">
            {mode === "team"
              ? "Link your own band so your teams can see your state for each hour, and choose how you use Fatigue Map."
              : "Link your band so Fatigue Map draws your own map instead of the sample, and choose how you use Fatigue Map."}
          </p>
        </div>
      </header>

      {note && <p className={note.ok ? "form-ok" : "form-error"}>{note.text}</p>}

      {!account.auth ? (
        <section className="panel">
          <h2>Accounts are not switched on yet</h2>
          <p className="sub">This deployment runs as the public sample, so there is no band to link here. You can still explore the sample data.</p>
        </section>
      ) : !account.signedIn ? (
        <section className="panel">
          <h2>Sign in first</h2>
          <p className="sub">Your band is linked to your account, so only you can open your map.</p>
          <div className="form-row">
            <Link href="/sign-up?redirect_url=%2Faccount" className="btn btn-primary">
              Create account
            </Link>
            <Link href="/sign-in?redirect_url=%2Faccount" className="btn">
              Sign in
            </Link>
          </div>
        </section>
      ) : link ? (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Your band is linked</h2>
              <p className="sub">
                {link.method === "oauth"
                  ? "Linked by signing in with Sensor Bio. The site holds a token that reads only your data."
                  : "Linked through the email address you verified at sign-up, which matches your Sensor Bio account."}{" "}
                Linked on {dayLabel(link.linked_at.slice(0, 10))}.
              </p>
            </div>
            <span className="status-pill is-ok">Linked</span>
          </div>
          <div className="form-row">
            <Link href="/me" className="btn btn-primary">
              Open my map
            </Link>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run(() => api("/api/sensorbio/link", { method: "DELETE" }), "The link was removed. Your band data is no longer read.")}>
              Unlink
            </button>
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Not linked yet</h2>
              <p className="sub">Pick one way. Either one gives the site access to your own readings and nobody else&apos;s.</p>
            </div>
            <span className="status-pill is-warn">Not linked</span>
          </div>
          <div className="card-grid">
            <div className="team-card">
              <h3>Sign in with Sensor Bio</h3>
              <p className="team-meta">You approve access on Sensor Bio&apos;s own page. The site never sees your Sensor Bio password, and you can remove access at any time.</p>
              {account.can.oauth ? (
                <a href="/api/sensorbio/connect" className="btn btn-primary">
                  Connect with Sensor Bio
                </a>
              ) : (
                <span className="status-pill">Not set up on this deployment yet</span>
              )}
            </div>
            <div className="team-card">
              <h3>Match my verified email</h3>
              <p className="team-meta">
                Works when you signed up here with the same email as your Sensor Bio account. Only an email you have already proved you own is used, and you
                cannot type a different one.
              </p>
              {account.can.email ? (
                <button type="button" className="btn" disabled={busy} onClick={() => run(() => api("/api/sensorbio/link", { method: "POST" }), "Found your band. Your map is ready.")}>
                  {busy ? "Looking…" : "Find my band"}
                </button>
              ) : (
                <span className="status-pill">Not set up on this deployment yet</span>
              )}
            </div>
          </div>
        </section>
      )}

      <ModeSettings />

      <AgeField />

      <section className="panel">
        <h2>What is read, and who sees it</h2>
        <ul className="steps-list">
          <li>Read from your band: heart rate, HRV, steps and sleep times. Nothing else, and nothing is written back.</li>
          <li>Your personal map is shown to you alone.</li>
          {mode !== "personal" && (
            <li>If you join a team, the people on that team see your state for each hour, not your heart rate or HRV numbers. You choose to join, and you can leave at any time.</li>
          )}
          <li>Unlinking stops all reading straight away.</li>
          <li>Your age, if you give it, is kept with your account and used only to set your own heart-rate line for Active. {mode === "personal" ? "Nobody else sees it." : "Teammates never see it."}</li>
          <li>Your choice of Personal, Team or Both only changes which pages you see. It is kept with your account, or in this browser when you are signed out.</li>
        </ul>
      </section>
    </div>
  );
}
