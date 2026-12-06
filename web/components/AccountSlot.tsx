"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { UserButton, useAuth } from "@clerk/nextjs";
import { refreshAccount, useAccount } from "@/lib/account";
import { AUTH_ENABLED } from "@/lib/config";

function Slot() {
  const { isLoaded, isSignedIn } = useAuth();
  const { account } = useAccount();
  // The server reads sign-in from a short-lived cookie that the browser renews. Right after
  // signing in or out, or on the first load after a while, its answer can lag behind what the
  // browser knows, so ask again until the two agree (three tries at most).
  const tries = useRef(0);
  useEffect(() => {
    if (!isLoaded || !account) return;
    if (account.signedIn === !!isSignedIn) {
      tries.current = 0;
      return;
    }
    if (tries.current >= 3) return;
    tries.current += 1;
    const id = setTimeout(refreshAccount, 500 * tries.current);
    return () => clearTimeout(id);
  }, [isLoaded, isSignedIn, account]);

  if (!isLoaded) return null;
  if (!isSignedIn) {
    return (
      <div className="account-links">
        <Link href="/sign-up" className="btn btn-accent">
          Create account
        </Link>
        <Link href="/sign-in" className="btn btn-ghost">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <div className="account">
      <UserButton />
      <span className="account-name">{account?.name ?? "Signed in"}</span>
    </div>
  );
}

/** The signed-in person, or the sign-in buttons. Empty when sign-in is not set up. */
export default function AccountSlot() {
  return AUTH_ENABLED ? <Slot /> : null;
}
