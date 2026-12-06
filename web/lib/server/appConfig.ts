// What the iPhone app needs to know before it can offer sign-in: whether accounts are
// switched on here, and the Clerk publishable key to start Clerk's iOS SDK with.
//
// The publishable key is the one value that is public by design (the website already ships
// it to every browser). The secret key, and every other key on this server, never leaves.

export interface AppConfig {
  /** True when sign-in is switched on for this deployment. */
  auth: boolean;
  /** Clerk publishable key (pk_test_... or pk_live_...), or null when sign-in is off. */
  clerk_publishable_key: string | null;
}

const PUBLISHABLE = /^pk_(test|live)_[A-Za-z0-9+/=_-]+$/;

export function appConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const key = (env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "").trim();
  // Same test the rest of the site uses for "accounts are on": both keys must be set.
  // The shape check means a secret pasted into the wrong setting can never be sent out.
  const on = !!key && !!env.CLERK_SECRET_KEY && PUBLISHABLE.test(key);
  return { auth: on, clerk_publishable_key: on ? key : null };
}
