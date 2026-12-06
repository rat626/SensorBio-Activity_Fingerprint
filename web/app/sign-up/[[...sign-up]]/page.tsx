import Link from "next/link";
import { SignUp } from "@clerk/nextjs";
import Logo from "@/components/Logo";
import { AUTH_ENABLED } from "@/lib/config";
import { safeReturnPath } from "@/lib/redirects";

export const metadata = { title: "Create your account" };

export default async function Page({ searchParams }: { searchParams: Promise<{ redirect_url?: string | string[] }> }) {
  const back = safeReturnPath((await searchParams).redirect_url);
  return (
    <div className="auth-page">
      <Link href="/" className="brand brand-dark">
        <Logo />
        <span>Fatigue Map</span>
      </Link>
      {AUTH_ENABLED ? (
        <SignUp forceRedirectUrl={back} signInUrl={back ? `/sign-in?redirect_url=${encodeURIComponent(back)}` : "/sign-in"} />
      ) : (
        <p className="auth-note">Accounts are not switched on for this deployment yet. You can still explore the sample team and the sample personal map.</p>
      )}
      <p className="auth-note">
        Use the same email as your Sensor Bio account and linking your band takes one click.
      </p>
      <Link href="/team" className="link">
        Look at the sample team instead
      </Link>
    </div>
  );
}
