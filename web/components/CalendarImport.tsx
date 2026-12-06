"use client";

import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { clearCalendar, linkCalendar, restoreLinkedCalendar, setCalendarFromText, unlinkCalendar, useCalendar, useCalendarLink } from "@/lib/calendarStore";

const MAX_BYTES = 5 * 1024 * 1024;

export default function CalendarImport({ summary }: { summary: string | null }) {
  const cal = useCalendar();
  const link = useCalendarLink();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState("");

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

  const onLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!address.trim() || link.busy) return;
    try {
      await linkCalendar(address);
      setAddress("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That calendar could not be linked.");
    }
  };

  const isLinked = !!link.host;
  const showingFile = cal?.source === "file";

  return (
    <div className="cal-box">
      <input ref={input} type="file" accept=".ics,text/calendar" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />

      {isLinked ? (
        <div className="cal-linked">
          <p>
            <span className="cal-dot" aria-hidden="true" />
            <strong>Calendar linked</strong> · {link.host}
            {!showingFile && summary ? ` · ${summary}` : ""}
          </p>
          <p className="cal-note">
            {link.kept === "account"
              ? "Saved to your account. It is read again each time you open this page, on any device you sign in on."
              : "Kept in this browser only. It is read again each time you open this page. Sign in before linking to keep it with your account."}
          </p>
          {link.problem && (
            <p className="cal-error" role="alert">
              {link.problem}
            </p>
          )}
          <div className="cal-actions">
            <button type="button" className="btn btn-small" disabled={link.busy} onClick={() => restoreLinkedCalendar()}>
              {link.busy ? "Refreshing…" : "Refresh now"}
            </button>
            <button type="button" className="btn btn-small" onClick={() => { setError(null); unlinkCalendar(); }}>
              Unlink
            </button>
          </div>
        </div>
      ) : (
        <form className="cal-link" onSubmit={onLink}>
          <label className="cal-label" htmlFor="cal-address">
            Link a calendar
          </label>
          <p className="cal-note">Paste the calendar&apos;s private address once. New and changed events then show up each time you open this page.</p>
          <div className="cal-row">
            <input
              id="cal-address"
              className="input"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://… or webcal://… ending in .ics"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-small" disabled={!address.trim() || link.busy}>
              {link.busy && address.trim() ? "Linking…" : "Link calendar"}
            </button>
          </div>
          <details className="cal-help">
            <summary>Where do I find this address?</summary>
            <dl>
              <dt>Google Calendar</dt>
              <dd>
                On a computer, open Settings, pick the calendar under &quot;Settings for my calendars&quot;, choose &quot;Integrate calendar&quot; and copy the &quot;Secret address in iCal
                format&quot;. A work or school account may have this turned off.
              </dd>
              <dt>Apple iCloud</dt>
              <dd>
                At icloud.com/calendar, open the information button next to the calendar&apos;s name, turn on &quot;Public Calendar&quot; and choose Copy. Anyone with that link can
                read the calendar.
              </dd>
              <dt>Outlook</dt>
              <dd>
                In Outlook on the web, open Settings, then Calendar, then &quot;Shared calendars&quot;. Under &quot;Publish a calendar&quot; pick the calendar, choose Publish and copy
                the ICS link.
              </dd>
              <dt>Anything else</dt>
              <dd>Look for a &quot;subscribe&quot;, &quot;iCal&quot; or &quot;ICS&quot; link in the calendar&apos;s sharing settings. A link to the normal calendar page will not work.</dd>
            </dl>
          </details>
        </form>
      )}

      <div
        className={`cal-drop${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        {showingFile && cal ? (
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
                {isLinked ? "Remove file, show linked calendar" : "Remove calendar"}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              {isLinked ? "To look at a different calendar once, " : "Or, without linking, "}
              <strong>drop an .ics calendar file here</strong>.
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
        <p className="cal-note">A file is read in this browser and never uploaded.</p>
      </div>

      <p className="cal-note cal-privacy">
        A linked address is used only to read event names and times for this page. It is treated like a password: it is never shown again, never put in a page address and never
        shared with a team.
      </p>
      {error && (
        <p className="cal-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
