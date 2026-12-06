/** Only paths on this site are accepted as a place to return to after signing in. */
export function safeReturnPath(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return undefined;
  return v;
}
