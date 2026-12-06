import { describe, expect, it } from "vitest";
import { MAIN_CARDS, splitCards } from "../components/SectionCards";

const cards = (...ids: string[]) => ids.map((id) => ({ id }));
const idsOf = (list: { id: string }[]) => list.map((c) => c.id);

describe("summary cards: a main row and a More row", () => {
  it("shows every card when there are six or fewer", () => {
    const six = cards("calendar", "signals", "patterns", "days", "usual", "clock");
    expect(splitCards(six)).toEqual({ main: six, more: [] });
  });

  it("keeps five main cards on the personal page and puts the rest behind More, in page order", () => {
    const me = cards("calendar", "ask", "ring", "signals", "rating", "patterns", "days", "usual", "clock", "fingerprint", "age");
    const { main, more } = splitCards(me);
    expect(MAIN_CARDS).toBe(5);
    expect(idsOf(main)).toEqual(["calendar", "ask", "ring", "signals", "patterns"]);
    expect(idsOf(more)).toEqual(["rating", "days", "usual", "clock", "fingerprint", "age"]);
  });

  it("fills the main row from what the page has", () => {
    const person = cards("calendar", "ring", "signals", "patterns", "days", "usual", "clock", "fingerprint");
    expect(idsOf(splitCards(person).main)).toEqual(["calendar", "ring", "signals", "patterns", "days"]);
    expect(idsOf(splitCards(person).more)).toEqual(["usual", "clock", "fingerprint"]);
    // A card the list does not know keeps its place after the known ones.
    const odd = cards("x", "calendar", "ask", "signals", "patterns", "days", "usual");
    expect(idsOf(splitCards(odd).more)).toEqual(["x", "usual"]);
  });
});
