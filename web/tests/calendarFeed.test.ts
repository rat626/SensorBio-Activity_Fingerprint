// Linking a calendar by its address makes the server fetch an address a visitor typed, so
// these check the locks on that request, and that the address is kept only with the account.

import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_x";
process.env.CLERK_SECRET_KEY = "sk_test_x";

type FakeUser = { id: string; privateMetadata: Record<string, unknown> };
const users = new Map<string, FakeUser>();
let current: string | null = null;

const client = {
  users: {
    getUser: async (id: string) => users.get(id)!,
    updateUserMetadata: async (id: string, params: { privateMetadata?: Record<string, unknown> }) => {
      const u = users.get(id)!;
      const next = { ...u.privateMetadata };
      for (const [k, v] of Object.entries(params.privateMetadata ?? {})) {
        if (v === null) delete next[k];
        else next[k] = JSON.parse(JSON.stringify(v));
      }
      u.privateMetadata = next;
      return u;
    },
  },
};

vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: current }),
  clerkClient: async () => client,
}));
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    if (host === "inside.example.com") return [{ address: "10.0.0.7", family: 4 }];
    if (host === "missing.example.com") throw new Error("ENOTFOUND");
    return [{ address: "93.184.216.34", family: 4 }];
  },
}));

const { eventsFromFeed, fetchFeedText, isPrivateAddress, normaliseFeedUrl } = await import("@/lib/server/calendarFeed");
const route = await import("@/app/api/calendar/route");

const ICS = (summary: string, day = "20261207") =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", `SUMMARY:${summary}`, `DTSTART:${day}T150000Z`, `DTEND:${day}T160000Z`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");

const SECRET = "https://calendar.example.com/private-abc123/basic.ics";
const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);
const post = (url: unknown) => route.POST(new Request("https://site.test/api/calendar", { method: "POST", body: JSON.stringify({ url }), headers: { "x-forwarded-for": `${Math.random()}` } }));
const get = () => route.GET(new Request("https://site.test/api/calendar"));

beforeEach(() => {
  users.clear();
  current = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(ICS("Stand-up"), { status: 200 }));
});

describe("the address a person types", () => {
  it("turns webcal into https and keeps the rest", () => {
    expect(normaliseFeedUrl("  webcal://p01-caldav.icloud.com/published/2/abc ").toString()).toBe("https://p01-caldav.icloud.com/published/2/abc");
    expect(normaliseFeedUrl(SECRET).toString()).toBe(SECRET);
  });

  it("refuses anything that is not a plain https address on the public internet", () => {
    for (const bad of [
      "",
      "not an address",
      "http://calendar.example.com/a.ics",
      "ftp://calendar.example.com/a.ics",
      "file:///etc/passwd",
      "https://calendar.example.com:8443/a.ics",
      "https://user:pw@calendar.example.com/a.ics",
      "https://localhost/a.ics",
      "https://intranet/a.ics",
      "https://printer.local/a.ics",
      "https://127.0.0.1/a.ics",
      "https://10.1.2.3/a.ics",
      "https://169.254.169.254/latest/meta-data",
      "https://192.168.1.1/a.ics",
      "https://[::1]/a.ics",
      "https://[fd00::1]/a.ics",
      "https://[::ffff:10.0.0.1]/a.ics",
      `https://calendar.example.com/${"a".repeat(2100)}`,
      42,
    ]) {
      expect(() => normaliseFeedUrl(bad), String(bad).slice(0, 60)).toThrow();
    }
  });

  it("knows private from public addresses", () => {
    for (const ip of ["10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.0.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fc00::1", "::ffff:192.168.1.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "2607:f8b0:4005:80a::200e"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });
});

describe("fetching the calendar", () => {
  const ok = async () => {};

  it("refuses a name that resolves to a private address, and a name that does not exist", async () => {
    await expect(fetchFeedText(new URL("https://inside.example.com/a.ics"))).rejects.toMatchObject({ code: "calendar_link_invalid" });
    await expect(fetchFeedText(new URL("https://missing.example.com/a.ics"))).rejects.toMatchObject({ code: "calendar_link_invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows a redirect only after checking where it goes", async () => {
    const hops: string[] = [];
    const fetcher = (async (u: URL) => {
      hops.push(u.toString());
      return hops.length === 1 ? new Response(null, { status: 302, headers: { location: "https://cdn.example.com/b.ics" } }) : new Response(ICS("Moved"));
    }) as unknown as typeof fetch;
    expect(await fetchFeedText(new URL(SECRET), fetcher, ok)).toContain("Moved");
    expect(hops).toEqual([SECRET, "https://cdn.example.com/b.ics"]);

    const inward = (async () => new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest" } })) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), inward, ok)).rejects.toMatchObject({ code: "calendar_link_invalid" });
    const downgrade = (async () => new Response(null, { status: 301, headers: { location: "http://calendar.example.com/a.ics" } })) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), downgrade, ok)).rejects.toMatchObject({ code: "calendar_link_invalid" });
    const loop = (async () => new Response(null, { status: 302, headers: { location: SECRET } })) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), loop, ok)).rejects.toMatchObject({ code: "calendar_unreachable" });
  });

  it("stops at 5 MB, and explains a refused or broken address", async () => {
    const big = (async () => new Response("x".repeat(6 * 1024 * 1024))) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), big, ok)).rejects.toMatchObject({ code: "calendar_too_large" });
    const declared = (async () => new Response("x", { headers: { "content-length": String(50 * 1024 * 1024) } })) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), declared, ok)).rejects.toMatchObject({ code: "calendar_too_large" });
    const gone = (async () => new Response("no", { status: 404 })) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), gone, ok)).rejects.toMatchObject({ code: "calendar_refused" });
    const down = (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch;
    await expect(fetchFeedText(new URL(SECRET), down, ok)).rejects.toMatchObject({ code: "calendar_unreachable" });
  });

  it("accepts only a calendar, and drops one-off events from long ago", () => {
    expect(() => eventsFromFeed("<html><body>Sign in</body></html>")).toThrow(/did not return a calendar/);
    const now = Date.UTC(2026, 11, 6);
    expect(eventsFromFeed(ICS("Soon"), now).map((e) => e.summary)).toEqual(["Soon"]);
    expect(eventsFromFeed(ICS("Old", "20250101"), now)).toEqual([]);
    const weekly = ICS("Weekly", "20250101").replace("END:VEVENT", "RRULE:FREQ=WEEKLY\r\nEND:VEVENT");
    expect(eventsFromFeed(weekly, now).map((e) => e.summary)).toEqual(["Weekly"]);
  });
});

describe("POST, GET and DELETE /api/calendar", () => {
  it("signed out: answers with events, keeps nothing, and never sends the address back", async () => {
    const res = await post(SECRET);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ linked: true, host: "calendar.example.com", kept: "browser" });
    expect(JSON.parse(text).events[0].summary).toBe("Stand-up");
    expect(text).not.toContain("private-abc123");
    expect(await (await get()).json()).toEqual({ linked: false });
  });

  it("signed in: saves the address to that person's account only, refreshes from it, and unlinks", async () => {
    users.set("user_a", { id: "user_a", privateMetadata: {} });
    users.set("user_b", { id: "user_b", privateMetadata: {} });
    current = "user_a";
    expect(await (await post(SECRET)).json()).toMatchObject({ linked: true, kept: "account" });
    expect(users.get("user_a")!.privateMetadata.fm_calendar).toMatchObject({ url: SECRET, host: "calendar.example.com" });
    expect(users.get("user_b")!.privateMetadata.fm_calendar).toBeUndefined();

    fetchMock.mockImplementation(async () => new Response(ICS("Changed since linking")));
    const again = await get();
    const text = await again.text();
    expect(JSON.parse(text)).toMatchObject({ linked: true, host: "calendar.example.com", kept: "account" });
    expect(JSON.parse(text).events[0].summary).toBe("Changed since linking");
    expect(text).not.toContain("private-abc123");

    current = "user_b";
    expect(await (await get()).json()).toEqual({ linked: false });

    current = "user_a";
    fetchMock.mockImplementation(async () => new Response("gone", { status: 404 }));
    expect(await (await get()).json()).toMatchObject({ linked: true, events: [], problem: expect.stringContaining("refused") });
    expect((await route.DELETE()).status).toBe(200);
    expect(users.get("user_a")!.privateMetadata.fm_calendar).toBeUndefined();
    expect(await (await get()).json()).toEqual({ linked: false });
  });

  it("turns down a bad address or a page that is not a calendar without saving it", async () => {
    users.set("user_a", { id: "user_a", privateMetadata: {} });
    current = "user_a";
    expect((await post("https://192.168.1.10/cal.ics")).status).toBe(400);
    expect((await post("https://inside.example.com/cal.ics")).status).toBe(400);
    expect((await post(undefined)).status).toBe(400);
    fetchMock.mockImplementation(async () => new Response("<html>Sign in to Google</html>"));
    const res = await post("https://calendar.example.com/calendar/u/0/r");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("calendar_not_ics");
    expect(users.get("user_a")!.privateMetadata.fm_calendar).toBeUndefined();
  });

  it("slows down one visitor who asks too often", async () => {
    const hit = () => route.POST(new Request("https://site.test/api/calendar", { method: "POST", body: JSON.stringify({ url: SECRET }), headers: { "x-forwarded-for": "203.0.113.9" } }));
    let last = 200;
    for (let i = 0; i < 31; i++) last = (await hit()).status;
    expect(last).toBe(429);
  });
});
