# Fatigue Map website

Next.js and TypeScript app with three screens: Room (`/`), Replay (`/replay`) and Person (`/person/<alias>`).
Room opens on the team board (one row per person, one column per hour); `/?view=map` opens it on the state map.
The Person screen also shows that person's fingerprint: the shared map with only their circles lit, sized by their hours.
It reads the four contract files (`map.json`, `people.json`, `timeline.json`, `now.json`) as static JSON.

## Run

```bash
cd web
npm install
npm run dev      # http://localhost:3000
npm run build    # production build, must pass before merging
npm test         # unit tests
```

## Mock or real data

One setting switches the data source:

| `NEXT_PUBLIC_DATA_SOURCE` | Files read |
| --- | --- |
| `mock` (default) | `public/data/mock/*.json`, invented data in the contract shape |
| `real` | `public/data/*.json`, written by the state engine |

Copy `.env.example` to `.env.local` to change it locally, or set it in the Vercel project.
`npm run mock` regenerates the mock files. They are invented and contain no participant data.

## Contract details the site relies on

- Hours asleep have `"state": "asleep"` and `"node": null`. Sleeping people sit on the Asleep shelf under the map.
- The day and hour are read from the timestamp string, so times must keep the Central offset form.
- Optional: `map.json` `scaling` (`features`, `mean`, `std`) and a `center` per node, used by `lib/place.ts` to put a live reading on the nearest circle.
- Optional: `usual_states` on each `people.json` entry, 24 state keys by hour of day. When missing it is computed from the timeline.

## Live dot

The Room screen asks a live route once a minute and moves the dot marked Live.

- With real data it calls `/api/now`. With mock data it reads `public/data/mock/live-now.json`, so the Live dot is visible without the route. `NEXT_PUBLIC_LIVE_URL` overrides either.
- The route answers in the `now.json` shape: `{"as_of": "...", "people": [{"alias": "F", "node": "n6", "state": "active", "hours_fatigued_today": 0, "live": true, "reading_age_minutes": 2}]}`. Every entry it returns is shown as live. The alias does not have to be in `people.json`.
- The screen shows the reading's age. After two failed tries in a row it goes back to the snapshot and says so.
- `lib/place.ts` has `placeReading(map, reading)`, which the route can use to put a raw reading on the nearest circle.
- `NEXT_PUBLIC_LIVE=off` hides the Live dot. `NEXT_PUBLIC_LIVE_POLL_MS` changes how often it asks.

## Calendar import

On the Person screen, drop an `.ics` file (or choose one) exported from Apple, Google or Outlook calendar.

- The file is parsed in the browser by `lib/ics.ts` and kept only in the tab's memory. Nothing is uploaded or stored.
- Events are drawn above the day strip. Events in hours where the person is usually Fatigued get a "!" flag.
- Days after the last recorded day that have events appear as extra tabs marked "forecast". Their strip shows the person's usual state at each hour.
- The usual states come from `usual_states` in `people.json`, or from the timeline when that is missing.
- `public/sample-calendar.ics` is an invented calendar behind the "Try a sample calendar" button.
- Supported: timed and all-day events, time zones (IANA names and common Outlook names), events crossing midnight, daily, weekly, monthly and yearly repeats with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (weekly) and `EXDATE`. Not supported: edited single instances of a repeating event, and `BYDAY` rules on monthly repeats.
