# feed: Sensor Bio data to one hourly table

Turns Sensor Bio data into `data/hourly.csv`, the table the state engine reads.
It builds the same table from two sources: the Drive export, or the REST API.

Everything under `data/` is git-ignored. The repo is public, so raw exports,
the hourly table, the alias table and `.env` must never be committed.

## Setup

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r feed/requirements.txt
```

Run every command from the repo root.

## One command per source

```bash
python -m feed build --source export     # from the Drive export in data/export/
python -m feed build --source api        # from the REST API, last 7 days
python -m feed check                     # validate data/hourly.csv
```

`build` writes `data/hourly.csv` and `data/aliases.csv`, prints a per-person
summary, and exits non-zero if the table breaks the contract or has fewer than
6 people (`--min-people` changes that).

### The export source

Download the shared Drive folder "Sensor Bio Data" into `data/export/`, keeping
its layout:

```
data/export/calculated_metrics/<JID folder>/<participant id>/activity/YYYYMMDD.csv
data/export/calculated_metrics/<JID folder>/<participant id>/sleep/YYYYMMDD.csv
data/export/bbi_and_temp/<participant id>.csv
```

Claude threads read that folder through the Google Drive connector (read-only)
and save the files in that same layout. `--export-dir` points somewhere else.

### The API source

Needs `SENSORBIO_API_KEY` in the environment or in a `.env` file at the repo
root. The key is an Organization API key from the dashboard (Developers).
It is sent as `Authorization: APIKey <key>` and never printed.

## The table

One row per participant per local hour, with no gaps between a person's first
and last hour.

| Column | Meaning |
| --- | --- |
| `alias` | `A`, `B`, ... as in the contract files (the site shows `Participant A`); never a name or id |
| `timestamp` | Start of the hour, ISO 8601 in Central time (`2026-12-04T13:00:00-06:00`) |
| `hr` | Mean heart rate that hour, bpm. Blank when the band was off or had under 20 beats |
| `rmssd` | Heart rate variability that hour, ms. Blank when there were under 20 clean beat pairs |
| `steps` | Steps that hour. Blank when there is no step data for the hour |
| `temp` | Mean skin temperature, deg C. Always blank from the API (it has no temperature) |
| `asleep` | `True` when at least 30 minutes of the hour fall inside a sleep session or nap |
| `workout` | `True` when the hour holds a workout, recorded or detected (see below) |
| `sleep_onset` | Onset of the latest main sleep (90 minutes or longer) that began before the hour ended |
| `wake_time` | Wake-up time of that same sleep. Hours awake = `timestamp - wake_time` |

`--extras` adds `n_pairs`, `worn_fraction`, `sleep_hours` and `night_hrv` after
the contract columns, for stricter filtering in the engine.

### Rules worth knowing

- **Beats.** Beat cleaning follows `sensorbio-mapper/get_hourly_metrics.py`:
  intervals of 300 to 2000 ms, no jump over 20% from a true neighbour, RMSSD
  from clean successive pairs. On the Dec 5 export the numbers match the
  existing pipeline within 0.5 bpm and about 2 ms.
- **Wear.** An hour counts as worn when 75% of its skin temperature readings
  are above 28 deg C (the existing rule), or when the wrist is cold but clearly
  moving (100+ steps). The second case keeps outdoor walks, which the old rule
  dropped. Use `worn_fraction` from `--extras` to apply the strict rule.
- **Workouts.** The export has no workout file and the API returned no recorded
  sessions for the people probed, so workouts are mostly detected: 20 minutes at
  100+ steps a minute in the hour, or an hour averaging 35 bpm above the
  person's usual awake heart rate (and at least 115 bpm). Recorded sessions from
  `/v1/activities` are added when they exist. Sleeping hours are never flagged.
- **API differences.** The API gives a heart rate and HRV reading every 5 to 10
  minutes instead of beats, HRV is 0 (missing) on many readings, and steps come
  as hourly totals, so the workout rule there is 2,500 steps in the hour.

## Aliases

`data/aliases.csv` maps real participant id to alias. It holds ids only, is
append-only (an alias never changes once given) and is git-ignored. A fresh
build assigns letters in sorted id order, so two fresh builds agree.

## Live band

Set `LIVE_PARTICIPANT` (environment or `.env`) to the wearer's name as the
dashboard shows it, their email, or their user id. Then:

```bash
python -m feed live
```

prints one JSON reading in the table's shape plus `reading_time`,
`reading_age_minutes`, `rmssd_age_minutes` (HRV falls back to the last known
value) and `last_upload_age_minutes`. From Python:

```python
from feed import config
from feed.aliases import AliasTable
from feed.live import live_reading, open_client, pick_participant

settings = config.load_settings()
aliases = AliasTable(config.DEFAULT_ALIASES)
with open_client(settings) as client:
    user_id, alias = pick_participant(client, settings, aliases)
    reading = live_reading(client, user_id, alias, settings.timezone)
```

## Latency check

One command reports how long a new reading takes to reach the API:

```bash
python -m feed latency              # snapshot, then watch for 10 minutes
python -m feed latency --watch 0    # snapshot only, takes a few seconds
```

It confirms the live participant is in the organization, prints the age of
their newest reading and of the band's last upload, then polls every 30
seconds and times each new reading from when it was taken to when the API
first returned it. It ends with a verdict (live, near-live, or snapshot) and
writes `data/latency_report.json`. If `LIVE_PARTICIPANT` is not set it uses the
member whose band synced most recently, so it can be run before Sunday.

## Tests

```bash
python -m pytest feed/tests
```

The tests need no key and no network. The API tests run the real client
against sample responses in `feed/tests/fixtures/`, written in the shapes of
the published API spec with invented values, ids and names. The export tests
build a small invented export on the fly. No participant data is in the repo.
