import { describe, expect, it } from "vitest";
import { assignLanes, expandEvents, fatiguedHours, parseIcs } from "@/lib/ics";

const wrap = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body.trim().replace(/\n/g, "\r\n")}\r\nEND:VCALENDAR\r\n`;
const ev = (lines: string) => `BEGIN:VEVENT\n${lines.trim()}\nEND:VEVENT`;
const expand = (ics: string, from = "2026-12-01", to = "2026-12-31") => expandEvents(parseIcs(ics), from, to);

describe("parseIcs and expandEvents", () => {
  it("reads a UTC event into Central time", () => {
    const [o] = expand(wrap(ev("SUMMARY:Standup\nDTSTART:20261207T150000Z\nDTEND:20261207T153000Z")));
    expect(o).toMatchObject({ summary: "Standup", day: "2026-12-07", startMin: 9 * 60, endMin: 9 * 60 + 30, allDay: false });
  });
  it("reads a time zone event, including Outlook zone names", () => {
    const [a] = expand(wrap(ev("SUMMARY:NY call\nDTSTART;TZID=America/New_York:20261207T100000\nDTEND;TZID=America/New_York:20261207T110000")));
    expect(a).toMatchObject({ day: "2026-12-07", startMin: 9 * 60, endMin: 10 * 60 });
    const [b] = expand(wrap(ev('SUMMARY:West\nDTSTART;TZID="Pacific Standard Time":20261207T100000\nDTEND;TZID="Pacific Standard Time":20261207T110000')));
    expect(b).toMatchObject({ startMin: 12 * 60, endMin: 13 * 60 });
  });
  it("treats a time with no zone as Central and defaults to one hour", () => {
    const [o] = expand(wrap(ev("SUMMARY:Gym\nDTSTART:20261207T180000")));
    expect(o).toMatchObject({ startMin: 18 * 60, endMin: 19 * 60 });
  });
  it("handles daylight time in summer", () => {
    const [o] = expand(wrap(ev("SUMMARY:Summer\nDTSTART:20260707T150000Z\nDTEND:20260707T160000Z")), "2026-07-01", "2026-07-31");
    expect(o.startMin).toBe(10 * 60);
  });
  it("splits an event that crosses midnight", () => {
    const o = expand(wrap(ev("SUMMARY:Late shift\nDTSTART:20261207T220000\nDTEND:20261208T020000")));
    expect(o.map((x) => [x.day, x.startMin, x.endMin])).toEqual([["2026-12-07", 1320, 1440], ["2026-12-08", 0, 120]]);
  });
  it("reads all-day events, folded lines and escaped text, and skips cancelled events and alarms", () => {
    const ics = wrap(
      [
        ev("SUMMARY:Team offsite\\, day 1 and a very long\n  title\nDTSTART;VALUE=DATE:20261208\nDTEND;VALUE=DATE:20261210"),
        ev("SUMMARY:Gone\nSTATUS:CANCELLED\nDTSTART:20261208T100000"),
        ev("SUMMARY:With alarm\nDTSTART:20261209T100000\nBEGIN:VALARM\nSUMMARY:Reminder\nEND:VALARM"),
      ].join("\n"),
    );
    const o = expand(ics);
    expect(o.filter((x) => x.allDay).map((x) => x.day)).toEqual(["2026-12-08", "2026-12-09"]);
    expect(o[0].summary).toBe("Team offsite, day 1 and a very long title");
    expect(o.some((x) => x.summary === "Gone")).toBe(false);
    expect(o.find((x) => !x.allDay)?.summary).toBe("With alarm");
  });
  it("expands weekly repeats with BYDAY, UNTIL and EXDATE", () => {
    const ics = wrap(ev("SUMMARY:Class\nDTSTART;TZID=America/Chicago:20261102T090000\nDTEND;TZID=America/Chicago:20261102T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261216T235959Z\nEXDATE;TZID=America/Chicago:20261209T090000"));
    expect(expand(ics, "2026-12-05", "2026-12-20").map((x) => x.day)).toEqual(["2026-12-07", "2026-12-14", "2026-12-16"]);
  });
  it("expands daily repeats with COUNT and INTERVAL, and monthly repeats", () => {
    const daily = wrap(ev("SUMMARY:Run\nDTSTART:20261204T070000\nRRULE:FREQ=DAILY;INTERVAL=2;COUNT=4"));
    expect(expand(daily).map((x) => x.day)).toEqual(["2026-12-04", "2026-12-06", "2026-12-08", "2026-12-10"]);
    const monthly = wrap(ev("SUMMARY:Review\nDTSTART:20260915T140000\nRRULE:FREQ=MONTHLY"));
    expect(expand(monthly).map((x) => x.day)).toEqual(["2026-12-15"]);
  });
  it("returns nothing for a file that is not a calendar", () => {
    expect(parseIcs("hello")).toEqual([]);
  });
});

describe("flags and lanes", () => {
  const usual = Array.from({ length: 24 }, (_, h) => (h >= 21 ? "fatigued" : "rested"));
  it("flags only the hours that are usually Fatigued", () => {
    const [late, early, allDay] = expand(
      wrap([ev("SUMMARY:Late\nDTSTART:20261207T203000\nDTEND:20261207T223000"), ev("SUMMARY:Early\nDTSTART:20261207T090000"), ev("SUMMARY:Day\nDTSTART;VALUE=DATE:20261207")].join("\n")),
    ).sort((a, b) => b.startMin - a.startMin);
    expect(fatiguedHours(late, usual)).toEqual([21, 22]);
    expect(fatiguedHours(early, usual)).toEqual([]);
    expect(fatiguedHours(allDay, usual)).toEqual([]);
  });
  it("puts overlapping events on separate rows", () => {
    const occs = expand(wrap([ev("SUMMARY:A\nDTSTART:20261207T090000\nDTEND:20261207T110000"), ev("SUMMARY:B\nDTSTART:20261207T100000\nDTEND:20261207T120000"), ev("SUMMARY:C\nDTSTART:20261207T110000\nDTEND:20261207T120000")].join("\n")));
    expect(assignLanes(occs)).toEqual([0, 1, 0]);
  });
});
