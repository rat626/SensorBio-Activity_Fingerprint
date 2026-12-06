import { describe, expect, it } from "vitest";
import { DEFAULT_MODE, homeFor, MODES, parseMode, sectionOf, shows, startFor } from "@/lib/mode";

describe("modes", () => {
  it("accepts the three modes and nothing else", () => {
    expect(parseMode("personal")).toBe("personal");
    expect(parseMode("team")).toBe("team");
    expect(parseMode("both")).toBe("both");
    for (const bad of ["Personal", "", "all", null, undefined, 1, {}]) expect(parseMode(bad)).toBeNull();
    expect(DEFAULT_MODE).toBe("both");
    expect(MODES.map((m) => m.mode)).toEqual(["personal", "team", "both"]);
  });

  it("sorts every page into a section", () => {
    for (const p of ["/team", "/team/replay", "/person", "/person/E", "/teams", "/teams/abc", "/join/abc"]) expect(sectionOf(p)).toBe("team");
    expect(sectionOf("/me")).toBe("personal");
    for (const p of ["/account", "/", "/sign-in", "/teammates", "/menu"]) expect(sectionOf(p)).toBe("shared");
  });

  it("shows only the chosen section, and shared pages always", () => {
    expect(shows("personal", "team")).toBe(false);
    expect(shows("personal", "personal")).toBe(true);
    expect(shows("team", "personal")).toBe(false);
    expect(shows("team", "team")).toBe(true);
    for (const s of ["team", "personal", "shared"] as const) expect(shows("both", s)).toBe(true);
    for (const m of ["personal", "team", "both"] as const) expect(shows(m, "shared")).toBe(true);
  });

  it("leads home and the first page to the right place", () => {
    expect(homeFor("personal")).toBe("/me");
    expect(homeFor("team")).toBe("/team");
    expect(homeFor("both")).toBe("/");
    expect(startFor("personal")).toBe("/me");
    expect(startFor("team")).toBe("/team");
    expect(startFor("both")).toBe("/team");
    // A mode never sends a person to a page that mode hides.
    for (const m of ["personal", "team", "both"] as const) expect(shows(m, sectionOf(startFor(m)))).toBe(true);
  });
});
