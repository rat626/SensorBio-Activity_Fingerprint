# engine/ — the state engine

Turns the hourly table into the state map and the four contract files the
website reads. It reuses Tarun's circadian fit and Mapper code as they are;
nothing under `sensorbio-mapper/` is changed.

## Run it

```bash
pip install -r engine/requirements.txt

# One command: data/hourly.csv -> web/public/data/{map,people,timeline,now}.json
python -m engine.build

# Check any folder of contract files (schema + no identities)
python -m engine.validate web/public/data

# Tests (synthetic data, generated inside the tests only)
python -m pytest engine/tests
```

`data/hourly.csv` is the table from `feed/` (alias, timestamp, hr, rmssd, steps,
temp, asleep, workout, sleep_onset, wake_time); build it with
`python -m feed build --source export`. `python -m engine.from_export` is an
older stand-in that builds the same columns with Tarun's loader and is only a
fallback.

Everything under `data/` (raw export, hourly table, alias table) stays local and
is never committed. The JSON files contain aliases and hourly aggregates only,
and `engine.validate` fails if anything that looks like a Sensor Bio ID, a UUID
or an email appears in them.

## What it does

1. **Table** (`table.py`). Adds hours awake, sleep length and "hours after a
   workout" to the hourly table, then runs `circadian.fit_all` and
   `circadian.add_body_clock` for each person.
2. **Map** (`statemap.py`). Same recipe as `sensorbio-mapper/mapper.py`: the
   body-clock circle as the lens, the same cover, the same per-person z-scores
   and `mapper.prepare` filters. Two settings differ and both live in
   `config.py`: the map uses the five features a live reading can supply (hr,
   rmssd, steps, temp, hours_awake), and each time-of-day cube is split with
   Ward clustering instead of DBSCAN.
3. **Labels** (`labels.py`). Each circle gets a state from its averages by rule.
4. **Placement** (`place.py`). `place(reading, map)` puts any hour on the
   nearest circle. Every waking hour in the timeline is placed this way, so a
   workout moves someone without rebuilding the map, and the website's live
   placement follows the same rule.
5. **Export** (`export.py`) and **check** (`validate.py`, `schemas/`).

## Is there a fatigue cluster? No, so states are rule-labelled

Tarun's pipeline unchanged, on the Dec 5 export (8 people, 483 usable waking
hours), gives 30 circles that form a ring around the body clock. No circle has
the fatigue profile. The circles with the longest time awake show higher HRV and
lower heart rate, because most late hours are quiet. Only 22 of 483 hours match
"low HRV, 12+ hours awake, heart rate above what clock and movement predict",
and they do not group together.

Splitting each time-of-day cube more finely (Ward) does separate small groups of
late, low-HRV, raised-heart-rate hours from the quiet late hours. They are a
handful of small circles, not one recognisable cluster, so the states come from
rules on each circle's averages. Say "rule-labelled" in the pitch.

The cut-offs in the rules come from published research. `engine/SOURCES.md`
lists each one with its source, and says plainly where no published number
exists.

| State | Rule on the circle's averages |
| --- | --- |
| Active | 1,000 or more steps per hour (10 minutes at the 100 steps/min moderate cadence), or heart rate at or above 40% of heart rate reserve (ACSM moderate intensity), so exercise without steps counts |
| Fatigued | strained, effective hours awake at or past the 15.84 h critical wake period, and predicted sleepiness of KSS 7 or more (three-process model of alertness) |
| Recovering | strained, but not past the critical wake period or predicted sleepiness below KSS 7 |
| Rested | HRV at or above, and heart rate at or below, the person's own average |
| (none fits) | takes the state of the nearest rule-labelled circle |

"Strained" = Ln rMSSD at least 0.5 SD below the person's own average and heart
rate at least 0.5 SD above what body clock and movement predict. "Effective
hours awake" = hours since waking plus last night's shortfall against 8.16 h of
sleep.

Hours asleep are not on the map. They carry `"state": "asleep", "node": null`.
Waking hours with no heart rate (band not worn) are left out of the timeline.

The sleep-only baseline (`sleep_only_state`) uses nothing but sleep and wake
times: asleep while asleep, fatigued once effective hours awake pass 15.84,
otherwise rested.

## Contract files

As in "The shared data contract" in the build plan, plus:

- `map.json`
  - `scaling` and `placement` (same numbers, two names): `features`, and the
    group `mean` and `std` of each feature. Used for anyone without their own
    history, such as the live band wearer.
  - each node: `center` (the circle's centre in z-score space, keyed by
    feature), `labelled_by` (`rule` or `nearest`), `n_people`, `body_clock`.
  - `labelling: "rules"` and `group_usual_states` (24 entries).
- `timeline.json`: each waking hour has `body_clock` (hours since the person's
  heart-rate low) and `clock_cos`, plus the three-process model outputs:
  `alertness` (model scale, higher is more alert), `kss` (predicted Karolinska
  Sleepiness Scale, 1 very alert to 9 very sleepy), `fatigue_risk` (= `kss` / 7;
  1.0 or more means predicted severe sleepiness) and `kss_personal` (same model
  with the body-clock peak moved to the person's own fitted phase; our
  adaptation, shown for comparison only). All are `null` while asleep, and the
  model outputs are `null` before a person's first recorded sleep.
- `map.json`: each node has `kss` and `alertness` (means over its hours).
- `people.json`: `circadian` = `{phi, baseline, amp, d, source}` from the
  circadian fit (`source` is `own` or `group`). Expected heart rate at clock
  hour t with no steps is `baseline - amp * cos(2π(t - phi)/24)`.
- `people.json`: `hr_rest` (median heart rate over asleep hours) and
  `hr_moderate` (the heart rate at 40% of heart rate reserve; an hour at or
  above it is Active). `map.json` has a group `hr_moderate` for someone with no
  history. A reading at or above the line should be placed with
  `place(reading, map, states=["active"])`.
- `people.json`: `usual_states` (24 entries, index = hour of day in Central
  time, most common state in that hour, `null` if never seen) and `scaled_by`
  (`own` or `group`).
- `now.json`: each person also has `t` (their newest hour) and
  `reading_age_minutes` relative to `as_of`.

Placing a live reading in the browser: z-score each feature it has with
`scaling.mean` and `scaling.std`, then take the circle whose `center` is nearest
by Euclidean distance over the features present. Heart rate is required.
`place()` in Python does exactly this.

People with fewer than 24 usable waking hours are scaled against the group, get
the group's median body-clock phase, and are not used to build the map.

## Validation chart

`engine/output/hrv_by_state.png` compares HRV across states. HRV is one input
to the rules, so the chart shows the labels behave as intended. It is not
independent proof that "Fatigued" means fatigued.

## Body signals and own normal ranges (`signals.json`)

    python -m engine.signals                              # hourly table + timeline.json
    python -m engine.signals --export-dir data/export     # also screens beat timing from the raw export

`python -m engine.build` runs it too (pass `--export-dir` to keep the beat-timing screen). Output: `web/public/data/signals.json`, checked against `schemas/signals.schema.json`, for identities, and for wording that names a condition.

- `rules[]`: the four cards (`night_hr_up`, `sleep_short`, `rest_hr_high`, `rhythm_uneven`) with `title`, `rule`, `needs`, `source`, `source_url`, `evidence`, `may_mean`, `what_to_do`, `our_choices`. `settings` holds the same thresholds as numbers.
- `people[alias].signals[]`: one entry per rule: `status` (`flag`, `clear`, `collecting`, `unavailable`), `headline`, optional `detail` and `context`, `have` / `need` for progress, `events[]` for history.
- `people[alias].nights[]`: `date`, `sleep_hours`, `sleep_hr`, `sleep_rmssd`.
- `people[alias].patterns`: `status` (`ready` or `collecting`), `headline`, `states[]` (`state`, `label`, `hours`, `need`, `ready`, and when ready `hr` and `rmssd` as `{low, median, high, n}` plus `holdout_hr`), and `latest` (the newest reading against its state's range: `inside`, `above`, `below` or `collecting`).
- `disclaimer`, `urgent`, `not_available[]` and `pattern_method` are fixed text to show beside the cards.

Sources, our own choices, what cannot be done and the results on the snapshot are in `SOURCES.md`. The cards are signals worth checking, never diagnoses.
- A flagged entry has `flag_key` (stable id of the event, for one-tap dismissal) and its rule has `dismiss` (`{label, done}` or null). `rest_hr_high` entries also carry `hours_checked[]`: each waking hour above 100 bpm with few steps, with `exercise_likely`, `basis` (`state`, `after_exercise`, `minute_heart_rate`, `hourly`), `minutes`, `exercise_minutes` and `reason`.
- `self_rating` in `signals.json`: the one-tap sleepiness question (`question`, `scale[]` of `{value, label}`, `record` shape, `storage`, `min_pairs`, wording templates and `caveat`). `engine.signals.compare_ratings(records)` defines the predicted-against-felt summary.
- Timeline rows and `now.json` people carry the reading's own `hours_awake`, `sleep_hours` and `effective_awake` (null while asleep or unknown); `now.json` also carries `kss`.
- `onset_check` in `signals.json`: the first check of the sleepiness prediction against recorded sleep (`sentence`, `comparison`, `method`, `caveat`, counts under `nights`, `all`, `by_person`).
- `possibly_asleep` in `signals.json`: `label`, `rule`, `note`, `group` and `people[alias]` as `{hr_high, usual_hours}` (null when a person has too little sleep recorded: use `group`). A reading is possibly asleep when steps are 0, heart rate is at or below `hr_high` and the local clock hour is in `usual_hours`.
