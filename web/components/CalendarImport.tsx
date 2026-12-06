"use client";

import { useRef, useState, type DragEvent } from "react";
import { clearCalendar, setCalendarFromText, useCalendar } from "@/lib/calendarStore";

const MAX_BYTES = 5 * 1024 * 1024;

export default function CalendarImport({ summary }: { summary: string | null }) {
  const cal = useCalendar();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (text: string, name: string) => {
    try {
      setCalendarFromText(text, name);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be read.");
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("That file is larger than 5 MB. Export a shorter date range and try again.");
    load(await file.text(), file.name);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    readFile(e.dataTransfer.files?.[0]);
  };

  const loadSample = async () => {
    try {
      const res = await fetch("/sample-calendar.ics");
      if (!res.ok) throw new Error();
      load(await res.text(), "sample-calendar.ics");
    } catch {
      setError("The sample calendar could not be loaded.");
    }
  };

  return (
    <div
      className={`cal-drop${over ? " is-over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <input ref={input} type="file" accept=".ics,text/calendar" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
      {cal ? (
        <>
          <p>
            <strong>{cal.fileName}</strong>
            {summary ? ` · ${summary}` : ""}
          </p>
          <div className="cal-actions">
            <button type="button" className="btn btn-small" onClick={() => input.current?.click()}>
              Choose another file
            </button>
            <button type="button" className="btn btn-small" onClick={clearCalendar}>
              Remove calendar
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            <strong>Drop an .ics calendar file here</strong> to see events on the day strip.
          </p>
          <div className="cal-actions">
            <button type="button" className="btn btn-small" onClick={() => input.current?.click()}>
              Choose a file
            </button>
            <button type="button" className="btn btn-small" onClick={loadSample}>
              Try a sample calendar
            </button>
          </div>
        </>
      )}
      <p className="cal-note">The file is read in this browser and never uploaded. It works with exports from Apple, Google and Outlook calendars.</p>
      {error && (
        <p className="cal-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
