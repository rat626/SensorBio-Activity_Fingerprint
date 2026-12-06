import { describe, expect, it } from "vitest";
import { namesById, parseLiveNames } from "../lib/server/liveNames";

describe("LIVE_NAMES", () => {
  it("reads a JSON map of email to name, case-insensitively, and drops anything else", () => {
    const m = parseLiveNames('{"A@Example.com":" Sam <b> ","no-at":"x","b@example.com":7}');
    expect([...m.entries()]).toEqual([["a@example.com", "Sam b"]]);
    expect(parseLiveNames(undefined).size).toBe(0);
    expect(parseLiveNames("not json").size).toBe(0);
    expect(parseLiveNames("[1]").size).toBe(0);
  });

  it("maps user ids to names by email", () => {
    const m = parseLiveNames('{"a@example.com":"Sam"}');
    expect([...namesById([{ id: "u1", email: "A@example.com" }, { id: "u2" }, { id: "u3", email: "c@example.com" }], m)]).toEqual([["u1", "Sam"]]);
  });
});
