import Link from "next/link";
import { SignIn } from "@clerk/nextjs";
import Logo from "@/components/Logo";
import { AUTH_ENABLED } from "@/lib/config";
import { safeReturnPath } from "@/lib/redirects";

export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ redirect_url?: string | string[] }> }) {
  const back = safeReturnPath((await searchParams).redirect_url);
  return (
    <div className="auth-page">
      <Link href="/" className="brand brand-dark">
        <Logo />
        <span>Fatigue Map</span>
      </Link>
      {AUTH_ENABLED ? (
        <SignIn forceRedirectUrl={back} signUpUrl={back ? `/sign-up?redirect_url=${encodeURIComponent(back)}` : "/sign-up"} />
      ) : (
        <p className="auth-note">Accounts are not switched on for this deployment yet. You can still explore the sample team and the sample personal map.</p>
      )}
      <p className="auth-note">
        Your body data is only ever shown to you and to teams you choose to join.
      </p>
      <Link href="/team" className="link">
        Look at the sample team instead
      </Link>
    </div>
  );
}
