"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loading } from "@/components/Shell";
import { api, refreshAccount } from "@/lib/account";

interface Preview {
  name: string;
  owner: string;
  people: number;
  signedIn: boolean;
  already: "owner" | "member" | null;
  linked: boolean;
}

export default function JoinPage() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("k");
    setSecret(k);
    api<Preview>(`/api/teams/${key}/join${k ? `?k=${encodeURIComponent(k)}` : ""}`).then(setPreview, (e: Error) => setError(e.message));
  }, [key]);

  if (error) {
    return (
      <div className="page page-narrow">
        <section className="panel">
          <h1>This invitation cannot be used</h1>
          <p className="sub">{error}</p>
          <div className="form-row">
            <Link href="/teams" className="btn">
              My teams
            </Link>
          </div>
        </section>
      </div>
    );
  }
  if (!preview) return <Loading error={null} />;

  const here = `/join/${key}${secret ? `?k=${encodeURIComponent(secret)}` : ""}`;
  const join = async () => {
    setBusy(true);
    try {
      await api(`/api/teams/${key}/join`, { method: "POST", body: { k: secret } });
      refreshAccount();
      router.push(`/teams/${key}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Joining did not work.");
    }
  };

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <p className="eyebrow">Invitation</p>
          <h1>Join {preview.name}</h1>
          <p className="sub">
            {preview.owner} invited you. The team has {preview.people} {preview.people === 1 ? "person" : "people"} so far.
          </p>
        </div>
      </header>
      <section className="panel">
        <h2>What joining means</h2>
        <ul className="steps-list">
          <li>Everyone on the team will see which state your body is in for each hour: Rested, Active, Recovering, Fatigued or Asleep.</li>
          <li>They do not see your heart rate, HRV or step numbers. Those stay on your personal map.</li>
          <li>You can leave the team at any time, and your states stop being shared straight away.</li>
        </ul>
        <div className="form-row">
          {preview.already ? (
            <Link href={`/teams/${key}`} className="btn btn-primary">
              You are already on this team. Open it
            </Link>
          ) : preview.signedIn ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={join}>
              {busy ? "Joining…" : `Join ${preview.name}`}
            </button>
          ) : (
            <>
              <Link href={`/sign-up?redirect_url=${encodeURIComponent(here)}`} className="btn btn-primary">
                Create account to join
              </Link>
              <Link href={`/sign-in?redirect_url=${encodeURIComponent(here)}`} className="btn">
                I already have an account
              </Link>
            </>
          )}
        </div>
        {preview.signedIn && !preview.linked && <p className="footnote">After joining, link your Sensor Bio band so your row fills in.</p>}
      </section>
    </div>
  );
}
