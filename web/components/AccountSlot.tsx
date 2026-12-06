"use client";

import { AUTH_ENABLED } from "@/lib/config";

/** The signed-in person, or the sign-in buttons. Empty when sign-in is not set up. */
export default function AccountSlot() {
  if (!AUTH_ENABLED) return null;
  return null;
}
