# Fatigue Map website

Next.js and TypeScript app with three screens: Room (`/`), Replay (`/replay`) and Person (`/person/<alias>`).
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
