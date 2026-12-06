import { afterEach, describe, expect, it, vi } from "vitest";
import { codeMatches, mintSdkToken, sdkSetupProblem } from "@/lib/server/sdkToken";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock("@/lib/server/h2");
});

const answer = (status: number, body: unknown) => async () => ({ status, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("pairing code and setup", () => {
  it("is off until both the key and a long enough code are set", () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "");
    vi.stubEnv("SDK_PAIRING_CODE", "");
    expect(sdkSetupProblem()).toMatch(/SDK key/);
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    expect(sdkSetupProblem()).toMatch(/pairing code is not set/);
    vi.stubEnv("SDK_PAIRING_CODE", "1234");
    expect(sdkSetupProblem()).toMatch(/shorter than 8/);
    vi.stubEnv("SDK_PAIRING_CODE", "correct-horse-7");
    expect(sdkSetupProblem()).toBeNull();
  });
  it("accepts only the exact code", () => {
    vi.stubEnv("SDK_PAIRING_CODE", "correct-horse-7");
    expect(codeMatches("correct-horse-7")).toBe(true);
    expect(codeMatches(" correct-horse-7 ")).toBe(true);
    for (const bad of ["correct-horse-8", "correct-horse", "", null, undefined]) expect(codeMatches(bad)).toBe(false);
    vi.stubEnv("SDK_PAIRING_CODE", "");
    expect(codeMatches("")).toBe(false);
  });
});

describe("mintSdkToken", () => {
  it("asks Sensor Bio with the SDK key in the header and returns only what the app needs", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    const calls: unknown[][] = [];
    const post = async (...args: [string, string, Record<string, string>, string]) => {
      calls.push(args);
      return { status: 200, body: JSON.stringify({ sdk_token: "sbst_once", organization_id: "org-1", sdk_key_id: "key-1", expires_at: "2026-12-06T08:30:00Z" }) };
    };
    expect(await mintSdkToken(post)).toEqual({ sdk_token: "sbst_once", organization_id: "org-1", expires_at: "2026-12-06T08:30:00Z" });
    expect(calls[0][0]).toBe("https://api.sensorbio.com");
    expect(calls[0][1]).toBe("/sdk/v1/token");
    expect((calls[0][2] as Record<string, string>).authorization).toBe("SDKKey sbsk_test");
    expect(calls[0][3]).toBe("{}");
  });
  it("uses another Sensor Bio host only when it really is one", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    const origins: string[] = [];
    const post = async (origin: string) => (origins.push(origin), { status: 200, body: JSON.stringify({ sdk_token: "t", organization_id: "o" }) });
    vi.stubEnv("SENSORBIO_SDK_HOST", "staging.api.sensorbio.com");
    expect((await mintSdkToken(post)).expires_at).toBeNull();
    vi.stubEnv("SENSORBIO_SDK_HOST", "sensorbio.com.attacker.example");
    await mintSdkToken(post);
    expect(origins).toEqual(["https://staging.api.sensorbio.com", "https://api.sensorbio.com"]);
  });
  it("reports Sensor Bio's status when it refuses, and 0 when it cannot be reached", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    await expect(mintSdkToken(answer(401, { status: 401, title: "Unauthorized" }))).rejects.toMatchObject({ upstream: 401 });
    await expect(mintSdkToken(answer(464, ""))).rejects.toMatchObject({ upstream: 464 });
    await expect(mintSdkToken(answer(200, "not json"))).rejects.toMatchObject({ upstream: 200 });
    await expect(mintSdkToken(async () => { throw new Error("down"); })).rejects.toMatchObject({ upstream: 0 });
  });
});

describe("POST /api/sdk/token", () => {
  const post = (code?: string, ip = "198.51.100.7") =>
    new Request("https://example.test/api/sdk/token", { method: "POST", headers: { "x-forwarded-for": ip, ...(code !== undefined ? { "x-pairing-code": code } : {}) } });

  it("is off, and says so, until it is set up", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    vi.stubEnv("SDK_PAIRING_CODE", "");
    const route = await import("@/app/api/sdk/token/route");
    expect(await (await route.GET()).json()).toEqual({ enabled: false });
    const res = await route.POST(post("anything"));
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("mints only for the right code, never caches, and counts every attempt", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    vi.stubEnv("SDK_PAIRING_CODE", "correct-horse-7");
    let minted = 0;
    vi.doMock("@/lib/server/h2", () => ({
      h2Post: async () => ({ status: 200, body: JSON.stringify({ sdk_token: `sbst_${++minted}`, organization_id: "org-1" }) }),
    }));
    const route = await import("@/app/api/sdk/token/route");
    expect(await (await route.GET()).json()).toEqual({ enabled: true });

    expect((await route.POST(post())).status).toBe(401);
    expect((await route.POST(post("wrong-code-00"))).status).toBe(401);
    expect(minted).toBe(0);

    const first = await route.POST(post("correct-horse-7"));
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("no-store");
    expect(await first.json()).toEqual({ sdk_token: "sbst_1", organization_id: "org-1", expires_at: null });
    expect((await (await route.POST(post("correct-horse-7"))).json()).sdk_token).toBe("sbst_2");

    // Five attempts a minute per visitor, wrong ones included: the next is refused before the code is looked at.
    expect((await route.POST(post("correct-horse-7"))).status).toBe(200);
    expect((await route.POST(post("correct-horse-7"))).status).toBe(429);
    expect(minted).toBe(3);
  });

  it("passes on Sensor Bio's status when it refuses", async () => {
    vi.stubEnv("SENSORBIO_SDK_KEY", "sbsk_test");
    vi.stubEnv("SDK_PAIRING_CODE", "correct-horse-7");
    vi.doMock("@/lib/server/h2", () => ({ h2Post: async () => ({ status: 403, body: "{}" }) }));
    const route = await import("@/app/api/sdk/token/route");
    const res = await route.POST(post("correct-horse-7"));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: "sdk_upstream_failed", upstream_status: 403 });
  });
});
