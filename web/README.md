# Fatigue Map website

Next.js and TypeScript app. It has a public home page and two sections behind a sidebar.

| Section | Pages |
| --- | --- |
| Home | `/` |
| Team | Overview `/team` (team board, `/team?view=map` for the state map), Replay `/team/replay`, People `/person` and `/person/<alias>`, My teams `/teams` and `/teams/<key>`, invite links `/join/<key>` |
| Personal | My map `/me`, Sensor Bio link `/account` |

Old addresses still work: `/?view=map`, `/replay` and `/room` redirect to the new ones.

Without any sign-in keys the site runs as a public sample: Team shows the sample team from the four contract files
(`map.json`, `people.json`, `timeline.json`, `now.json`), and My map shows one sample person. With sign-in keys set,
people can create an account, link their own band, and create or join teams.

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
- The Live dot is held steady (`holdPlacement` in `lib/live.ts`): it changes only after two readings in a row agree on a new state, or on the same new circle within a state. This is an engineering choice to stop one odd reading (for example one with HRV missing) from moving the dot; it is not a published number. The numbers and the reading's age always come from the newest reading, and the status line says when a change is waiting for a second reading.
- The map is not a clock: a dot goes to the circle whose numbers are closest to the reading, in any direction. The guide on the map says so; keep time on the board and Replay.
- `lib/place.ts` has `placeReading(map, reading)`, which the route can use to put a raw reading on the nearest circle.
- `NEXT_PUBLIC_LIVE=off` hides the Live dot. `NEXT_PUBLIC_LIVE_POLL_MS` changes how often it asks.

## Calendar import

On My map or a Person page, drop an `.ics` file (or choose one) exported from Apple, Google or Outlook calendar.

- The file is parsed in the browser by `lib/ics.ts` and kept only in the tab's memory. Nothing is uploaded or stored.
- Events are drawn above the day strip. Events in hours where the person is usually Fatigued get a "!" flag.
- Days after the last recorded day that have events appear as extra tabs marked "forecast". Their strip shows the person's usual state at each hour.
- The usual states come from `usual_states` in `people.json`, or from the timeline when that is missing.
- `public/sample-calendar.ics` is an invented calendar behind the "Try a sample calendar" button.
- Supported: timed and all-day events, time zones (IANA names and common Outlook names), events crossing midnight, daily, weekly, monthly and yearly repeats with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (weekly) and `EXDATE`. Not supported: edited single instances of a repeating event, and `BYDAY` rules on monthly repeats.

## Accounts, teams and linking a band

All of this is off until the sign-in keys are set, and the public sample keeps working either way.
`proxy.ts` only runs sign-in on the account, team and linking routes, so the sample pages never depend on it.

| Setting | What it does |
| --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Switch on accounts (Clerk). Both are needed. |
| `SENSORBIO_CLIENT_ID`, `SENSORBIO_CLIENT_SECRET` | Switch on "Sign in with Sensor Bio" on `/account`. Create the application on the Sensor Bio platform under Developers. |
| `SENSORBIO_REDIRECT_URI` | Optional. Defaults to `<site>/api/sensorbio/callback`. Sensor Bio allows one exact redirect address per application. |
| `SENSORBIO_API_KEY` | Organization key. Used by the Live dot, and as the fallback way to link a band (see below). |

Linking a band, in order of preference:

1. Sign in with Sensor Bio. The site keeps that person's own token and can read only that person's data.
2. Match by email, when only the organization key is set. The site looks for an organization member whose email is one
   of the account's **verified** emails. Typing an email is never enough, so nobody can read another person's data.

Where things are kept: there is no database. Links, teams, memberships and invitations live in each account's private
Clerk metadata (`fm_sensorbio`, `fm_teams`, `fm_member_of`, `fm_invites`), which the browser cannot read.

Teams:

- The owner gets an invite link (`/join/<key>?k=<secret>`) and can make a new one, which turns the old one off.
- The owner can also invite by email. The invitation appears in the app for an account that has verified that email.
- Nobody is added without accepting, because joining shares their states with the team.
- Teammates see each other's state for each hour, not heart rate or HRV numbers (`/api/teams/<key>/board`).
- A member can leave at any time; the owner can remove the team.

Routes: `/api/account`, `/api/me/timeline`, `/api/sensorbio/{connect,callback,link}`, `/api/teams`,
`/api/teams/<key>` and its `invite`, `join`, `leave` and `board`. Server code is in `lib/server/`.
`tests/teams.test.ts` and `tests/timeline.test.ts` run these against stand-ins for Clerk and Sensor Bio.
