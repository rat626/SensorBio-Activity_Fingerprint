// Fetches a calendar subscription address (an .ics feed) on the server, so a person can link
// a calendar instead of uploading a file.
//
// The address is a secret that lets anyone read the calendar, so it is never logged and
// never put in a URL of ours. Because the server makes a request to an address a visitor
// typed, the request is locked down: https only, default port, public hosts only (checked
// again on every redirect), a time limit, a size limit, and the answer must be a calendar.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { parseIcs, type IcsEvent } from "../ics";
import { HttpError } from "./account";

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
/** One-off events that ended longer ago than this are left out of the answer. */
const KEEP_PAST_DAYS = 45;
const MAX_EVENTS = 4000;

const bad = (message: string) => new HttpError(400, "calendar_link_invalid", message);

/** True for addresses that are not on the public internet (loopback, private, link-local and so on). */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (kind === 6) {
    const v = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPrivateAddress(mapped[1]);
    if (v === "::" || v === "::1" || v.startsWith("::ffff:")) return true;
    const first = parseInt(v.split(":")[0] || "0", 16);
    return (
      (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
      (first & 0xffc0) === 0xfe80 || // fe80::/10 link local
      (first & 0xff00) === 0xff00 || // multicast
      v.startsWith("64:ff9b:") || // NAT64
      v.startsWith("2001:db8:") // documentation
    );
  }
  return true;
}

/** Checks the address a person typed and returns it as an https URL. webcal:// means https://. */
export function normaliseFeedUrl(input: unknown): URL {
  if (typeof input !== "string" || !input.trim()) throw bad("Paste the calendar's address first.");
  const raw = input.trim().replace(/^webcals?:\/\//i, "https://");
  if (raw.length > 2000) throw bad("That address is too long to be a calendar link.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw bad("That does not look like a web address. It should start with https:// or webcal://.");
  }
  if (url.protocol !== "https:") throw bad("The calendar address must start with https:// or webcal://.");
  if (url.port && url.port !== "443") throw bad("That address uses an unusual port, which is not supported.");
  if (url.username || url.password) throw bad("Addresses with a user name or password in them are not supported.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || /\.(local|localhost|internal|lan|home|corp)$/.test(host) || !host.includes(".") && !isIP(host)) {
    throw bad("That address points to a private network, not a calendar on the internet.");
  }
  if (isIP(host) && isPrivateAddress(host)) throw bad("That address points to a private network, not a calendar on the internet.");
  return url;
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw bad("That address points to a private network, not a calendar on the internet.");
    return;
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw bad("That calendar address could not be found. Check that it was copied in full.");
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw bad("That address points to a private network, not a calendar on the internet.");
  }
}

/** Downloads the feed text. `fetcher` and `check` can be replaced in tests. */
export async function fetchFeedText(start: URL, fetcher: typeof fetch = fetch, check: (u: URL) => Promise<void> = assertPublicHost): Promise<string> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await check(url);
    let res: Response;
    try {
      res = await fetcher(url, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: "text/calendar, text/plain;q=0.8, */*;q=0.1", "User-Agent": "calendar-link/1.0" },
      });
    } catch {
      throw new HttpError(502, "calendar_unreachable", "The calendar did not answer in time. Try again in a moment.");
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) break;
      url = normaliseFeedUrl(new URL(next, url).toString());
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw new HttpError(400, "calendar_refused", "The calendar refused that address. Copy the secret or public iCal address again; a normal calendar page link will not work.");
    }
    if (!res.ok) throw new HttpError(502, "calendar_unreachable", "The calendar service answered with an error. Try again in a moment.");
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES) throw new HttpError(413, "calendar_too_large", "That calendar is larger than 5 MB.");
    const reader = res.body?.getReader();
    if (!reader) return "";
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, "calendar_too_large", "That calendar is larger than 5 MB.");
      }
      chunks.push(value);
    }
    return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
  }
  throw new HttpError(502, "calendar_unreachable", "The calendar address redirects too many times.");
}

const startMs = (e: IcsEvent): number => Date.UTC(e.start.y, e.start.m - 1, e.start.d);

/** Parses a feed and keeps what the day strip can use: repeating events and recent or future one-off events. */
export function eventsFromFeed(text: string, now = Date.now()): IcsEvent[] {
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) {
    throw new HttpError(400, "calendar_not_ics", "That address did not return a calendar. Use the iCal (.ics) address, not the link to the calendar page.");
  }
  const cutoff = now - KEEP_PAST_DAYS * 86_400_000;
  return parseIcs(text)
    .filter((e) => e.rrule || startMs(e) >= cutoff)
    .slice(0, MAX_EVENTS);
}

/** Fetches and parses a feed address. Returns the host for display; never the address itself. */
export async function loadFeed(input: unknown): Promise<{ url: string; host: string; events: IcsEvent[] }> {
  const url = normaliseFeedUrl(input);
  const events = eventsFromFeed(await fetchFeedText(url));
  return { url: url.toString(), host: url.hostname, events };
}
