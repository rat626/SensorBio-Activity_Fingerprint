# Vigil

Vigil reads a Sensor Bio band and says, for one person or a whole team, what state the body is in now, when
severe sleepiness is expected in the hours ahead, and what to move because of it. It was built for the
Sensor Bio x SHP "Hack the Waveform" hackathon. This repository keeps its original name,
`SensorBio-Activity_Fingerprint`; the product was first called Fatigue Map, so some folders, settings and the
web address still carry that name.

- Website: https://fatigue-map-gamma.vercel.app
- iPhone app: built from [`ios/`](ios/README.md)

Vigil is not a medical device. The states are rule-based labels, not a validated measure of fatigue, and nothing
here is medical advice.

## Try it in two minutes

No account is needed. The site opens on a sample team: real Sensor Bio band data from eight hackathon participants, recorded
Nov 30 to Dec 5 and shown under aliases (Participant A to H).

1. Open the [team overview](https://fatigue-map-gamma.vercel.app/team). The tiles say how many people are heading
   for a tired stretch and how many are Recovering or Fatigued now. The board has one row per person and one column per hour,
   sorted by who needs attention first.
2. Click a person. The page leads with their state, one sentence on what is likely next and what to do. Summary
   cards below open the detail in place: calendar, body signals, own ranges, day by day, usual pattern, body
   clock and the state map.
3. Open [Replay](https://fatigue-map-gamma.vercel.app/team/replay) to watch a recorded day move across the state map.
4. Open [My map](https://fatigue-map-gamma.vercel.app/me) for the personal view of one sample person: link a
   calendar (or try the sample calendar), rate how sleepy you feel, and ask a question about the day.

The switch at the top of the menu chooses Personal, Team or Both and reshapes the site around that choice.

## How it works

```
Sensor Bio band -> Sensor Bio cloud -> feed/   one hourly table per person
                                       engine/ states, sleepiness model, body signals -> JSON files
                                       web/    website (reads the JSON, plus a live reading)
                                       ios/    iPhone app (reads the website's data)
```

1. **Feed** (`feed/`). Builds one hourly table per person from the Sensor Bio export or REST API: heart rate,
   HRV (rMSSD), steps, skin temperature, asleep or awake, sleep and wake times. People get aliases here, and
   nothing with an identity leaves this step.
2. **Engine** (`engine/`). Fits each person's daily heart-rate rhythm, groups every recorded hour into a map of
   body states using the Mapper code in `sensorbio-mapper/`, labels each group with a state by rule, runs a
   published sleepiness model along each person's real sleep and wake times, and works out body signals and each
   person's own normal ranges. It writes five JSON files to `web/public/data/`.
3. **Website** (`web/`). Shows those files, places a live band reading on the same map through a small server
   route, checks a linked calendar against predicted sleepiness, and holds accounts and teams.
4. **iPhone app** (`ios/`). The same states, look-ahead, team board and calendar check as a native app.

### The states

Each waking hour gets one of four states, compared with the person's own averages. Sleeping hours are Asleep.

| State | Rule |
| --- | --- |
| Active | 1,000 or more steps in the hour, or heart rate at or above 40% of heart rate reserve, so exercise without steps counts |
| Fatigued | Low HRV with a raised heart rate, 15.84 or more effective hours awake, and predicted sleepiness of 7 of 9 or more |
| Recovering | The same low HRV with a raised heart rate, but not past both of those lines |
| Rested | HRV at or above, and heart rate at or below, the person's own average |

"Low HRV with a raised heart rate" means HRV at least half a standard deviation below the person's own average together with a heart rate
at least half a standard deviation above what their body clock and movement predict. "Effective hours awake" is
hours since waking plus last night's shortfall against 8.16 hours of sleep.

Predicted sleepiness is the three-process model of alertness (Åkerstedt, Folkard and Portin 2004; Ingre and others
2014) with its published default settings, expressed on the 9-point Karolinska Sleepiness Scale. 7 or more is the
papers' line for severe sleepiness. It is a group-average model run on real sleep and wake times, not a
measurement of the person.

Every cut-off is listed with its source, and with what the source actually says, in
[`engine/SOURCES.md`](engine/SOURCES.md). Numbers that are our own engineering choices are labelled as such there
and on the site.

An honest finding from the data: the Mapper graph did not produce a "fatigue cluster" by itself, so the states are
labelled by rule. [`engine/README.md`](engine/README.md) explains what was tried.

## What the website does

| Area | What you get |
| --- | --- |
| Team overview | Who is heading for a tired stretch, who is Recovering or Fatigued now, a board of everyone hour by hour, and the shared state map |
| Replay | Any recorded day played back on the state map |
| Person and personal pages | State now, what is likely next and what to do, then cards for the detail |
| Calendar | Link a calendar address or drop an `.ics` file; events in an hour with predicted sleepiness of 7 or more are flagged |
| Around the clock | The person's usual day on a 24-hour ring (usual states, usual sleep, calendar events, everyone's heart-rate low points, the time now), and the same ring for a second person to compare. Adapted from Tarun's [Circadian Fingerprint](https://github.com/rat626/Circadian-Fingerprint) |
| Say or type a plan | Type or speak a plan in plain words; each item is marked good time, rough time or usually asleep by the same rule as calendar events. A language model only reads the times |
| Body signals | Short sleep, a raised night heart rate, a high resting heart rate, shown as worth checking with the source and a one-tap dismissal for exercise. Never a diagnosis |
| My patterns | The person's own normal heart rate and HRV range in each state, shown once a state has enough hours |
| How sleepy? | A one-tap self-rating kept next to the model's prediction for the same hour |
| Ask about my day | Plain-language answers from a language model that is given the page's numbers and only explains them |
| Live | A worn band appears on the board and map a few minutes behind, through the Sensor Bio cloud |
| Accounts and teams | Sign up, link your own band, create a team, invite people by link or email, add sample participants for a demo, and give members your own private names |

Teammates see each other's state for each hour, never heart rate or HRV numbers, and nobody joins a team without
accepting. Details, routes and settings are in [`web/README.md`](web/README.md).

## The iPhone app

A SwiftUI app with the same three modes: Now, My day, Team, Calendar (Apple Calendar through EventKit, read only)
and Settings. By default it reads the website's data, so no key lives in the app. Signing in uses the same account
as the website. Step-by-step install instructions, and a table of what has and has not been run on a real phone,
are in [`ios/README.md`](ios/README.md).

## Repository layout

| Path | What it is |
| --- | --- |
| `feed/` | Sensor Bio export or API to one hourly table, plus the live reading helper |
| `engine/` | State map, state rules, sleepiness model, body signals, JSON export and validation |
| `engine/SOURCES.md` | Every threshold with its published source |
| `web/` | The website (Next.js) |
| `ios/` | The iPhone app (SwiftUI) |
| `sensorbio-mapper/`, `loader.py`, `process_person.py` | The original analysis pipeline the engine builds on (see below) |
| `scripts/` | A small check of how fresh the API's readings are |

## Run it yourself

Run the Python commands from the repository root.

```bash
# 1. Hourly table (needs the Sensor Bio export in data/export/, or SENSORBIO_API_KEY for the API)
python3 -m venv .venv && source .venv/bin/activate
pip install -r feed/requirements.txt -r engine/requirements.txt
python -m feed build --source export        # or: --source api

# 2. States and JSON files for the website
python -m engine.build                      # writes web/public/data/*.json
python -m engine.validate web/public/data   # schema check, and that no identity is in the files
python -m pytest engine/tests feed/tests

# 3. Website
cd web
npm install
NEXT_PUBLIC_DATA_SOURCE=real npm run dev    # http://localhost:3000 (leave the setting out for invented mock data)
npm test
```

The iPhone app opens in Xcode from `ios/FatigueMap.xcodeproj`; see [`ios/README.md`](ios/README.md).

### Settings

All secrets are read from the environment (a local `.env`, or the host's settings). None is in this repository.

| Setting | Used for |
| --- | --- |
| `SENSORBIO_API_KEY` | Reading the organization's data: the feed's API source and the live reading |
| `LIVE_PARTICIPANT` | Which wearer the Live row follows |
| `NEXT_PUBLIC_DATA_SOURCE` | `real` for the engine's files, otherwise invented mock data |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Accounts and teams. Without them the site runs as the public sample |
| `GROQ_API_KEY` | Ask about my day. Without it the box is hidden |
| `SENSORBIO_CLIENT_ID`, `SENSORBIO_CLIENT_SECRET` | Optional "Sign in with Sensor Bio" for linking a band |

The full list is in [`web/README.md`](web/README.md) and [`feed/README.md`](feed/README.md).

## Data and privacy

- This repository is public. Raw exports, the hourly table, the alias table and `.env` stay local (`data/` is
  git-ignored) and must never be committed.
- The JSON files the website serves hold aliases and hourly aggregates only. `engine.validate` fails if anything
  that looks like a Sensor Bio id, a UUID or an email appears in them.
- A person can link only a band whose email they have verified. Typing someone's email is never enough.
- A linked calendar address is treated like a password: stored for that person only, never logged or put in a URL.
- Dismissals, self-ratings and private names for team members are stored in the browser or the person's own
  account record, never in git, logs or analytics.

## Limits worth knowing

- The states and the sleepiness prediction are not validated against how tired anyone actually was. The self-rating
  is a first check a person can run on themselves, not a validation.
- One first check exists: on 26 of 39 recorded nights the band recorded sleep within 2 hours of when the model
  first predicted severe sleepiness (a plain 15.84 hour rule: 21 of 39). Some agreement is expected because people
  sleep at night anyway, and for two of the eight people it was close on 0 of 5 nights. The site shows it with its
  caveat.
- A live reading can count as awake while the wearer sleeps, because the band reports a sleep only after it ends.
  Such a reading is shown as "Possibly asleep" by a rule of our own (0 steps, sleeping-range heart rate, usual
  asleep hour).
- The sample is eight people over about six days, during a hackathon, so sleep was unusual.
- The "own normal range" check is a consistency figure (how often held-out hours fall inside a person's own range),
  not an accuracy figure. Nobody recorded true states.
- Body signals are computed for the stored snapshot. They are not yet computed for a newly linked band.
- Sign-in, teams and band linking are built and unit-tested, but have had little use with real accounts. Direct
  Bluetooth pairing in the iPhone app has not been run on a real band. Each README lists what was and was not run.

## The original analysis pipeline

The 24-hour ring and the compare view on the personal pages come from Tarun's follow-up project,
[Circadian Fingerprint](https://github.com/rat626/Circadian-Fingerprint), which builds on the same pipeline.

The engine reuses this pipeline unchanged. It combines wearable activity, heart-rate variability, skin temperature
and sleep metrics into participant-hour data, fits individual circadian rhythms, and visualizes the result with
Mapper.

- `loader.py`: loads participant activity and sleep data and combines hourly metrics.
- `process_person.py`: combines activity, BBI, temperature and sleep for one participant.
- `sensorbio-mapper/get_hourly_metrics.py`: hourly HR, RMSSD and temperature processing.
- `sensorbio-mapper/circadian.py`: fits participant-specific circadian rhythms and adds body-clock features.
- `sensorbio-mapper/mapper.py`: filters and z-scores participant-hour rows, builds the Mapper graph and writes
  visualizations.

```bash
pip install -r requirements.txt
python loader.py /path/to/JID_folder --combined --output combined_hourly_metrics.csv
python sensorbio-mapper/circadian.py combined_hourly_metrics.csv \
  --output hourly_with_clock.csv --fits circadian_fits.csv
python sensorbio-mapper/mapper.py hourly_with_clock.csv \
  --sleep-dir /path/to/JID_folder \
  --output-dir sensorbio-mapper/mapper_output
```

Mapper outputs include `mapper.html`, `mapper_graph.png` and `node_summary.csv` in the selected output directory.
Participant-level data, source CSVs and generated analysis outputs are excluded from Git on purpose.
