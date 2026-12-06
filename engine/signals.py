"""Body signals: rule-based "worth checking" cards and each person's own normal ranges.

    python -m engine.signals                      # data/hourly.csv + web/public/data/timeline.json
    python -m engine.signals --export-dir data/export   # also screens beat timing from the raw export

Writes web/public/data/signals.json. Nothing here diagnoses anything and no
model decides anything: every card is a fixed rule with its source in
engine/SOURCES.md. Only aliases are written.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import alertness as model
from . import config as C

PRODUCT = "Vigil"

DISCLAIMER = (
    f"{PRODUCT} is not a medical device and does not diagnose anything. These are signals "
    "worth checking, worked out from fixed published rules. A wrist band can misread, and a "
    "quiet screen does not mean nothing is wrong."
)
URGENT = (
    "Chest pain, fainting, severe shortness of breath or a racing heart that will not settle "
    "need emergency care now. Do not wait for an app."
)

STATE_LABELS = {
    "asleep": "Your normal sleeping",
    "rested": "Your normal resting",
    "active": "Your normal active",
    "recovering": "Your normal recovering",
    "fatigued": "Your normal fatigued",
}

RULES = [
    {
        "id": "night_hr_up",
        "title": "Night-time heart rate above your usual",
        "basis": "own_baseline",
        "rule": (
            f"Average heart rate while asleep is at least {C.NIGHT_HR_RISE_BPM:g} bpm above your own "
            f"baseline on {C.NIGHT_HR_CONSECUTIVE} nights in a row. Baseline = the median of all your nights so far."
        ),
        "needs": f"{C.BASELINE_MIN_NIGHTS} nights with heart rate recorded during sleep.",
        "source": "Alavi et al. 2022, Nature Medicine 28:175-184 (NightSignal).",
        "source_url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC8799466",
        "evidence": (
            "In that study the same rule raised an alert at or before symptoms in 67 of 84 COVID-19 "
            "cases (80%), a median of 3 days early. Stress, intense exercise and alcohol were the "
            "commonest causes of alerts in people who were not ill."
        ),
        "may_mean": (
            "Your body is working harder than usual at night. Common reasons are a coming illness, "
            "alcohol, a hard workout, stress, poor sleep or travel."
        ),
        "what_to_do": (
            "Take it easier and watch for symptoms such as fever, sore throat or cough. If you feel "
            "unwell, or it lasts several more nights with no clear reason, speak to a clinician."
        ),
        "our_choices": [
            f"A hard minimum of {C.BASELINE_MIN_NIGHTS} nights (the paper reports the baseline settles after seven nights for over 80% of people, but sets no minimum).",
            "Night value = the mean of the hourly heart rates of asleep hours; the paper uses zero-step minutes from midnight to 7 AM.",
            f"Asleep hours from {C.NAP_HOURS[0]}:00 to {C.NAP_HOURS[1]}:00 are treated as naps and left out.",
        ],
    },
    {
        "id": "sleep_short",
        "title": "Regularly under 7 hours of sleep",
        "basis": "population",
        "rule": (
            f"Under {C.SLEEP_MIN_HOURS:g} hours of sleep on more than half of your last "
            f"{C.SLEEP_WINDOW_NIGHTS} recorded days."
        ),
        "needs": f"{C.SLEEP_MIN_NIGHTS} recorded days of sleep.",
        "source": "Watson et al. 2015, Sleep 38(6):843-844 (American Academy of Sleep Medicine and Sleep Research Society consensus).",
        "source_url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC4434546/",
        "evidence": (
            "The consensus: adults should sleep 7 or more hours per night on a regular basis. Regularly "
            "sleeping less is associated with poorer health, impaired performance, more errors and a "
            "greater risk of accidents."
        ),
        "may_mean": "You are regularly sleeping less than the amount recommended for adults.",
        "what_to_do": (
            "Try to protect 7 or more hours. If you cannot sleep even with enough time in bed, or you "
            "are very sleepy in the day, speak to a clinician."
        ),
        "our_choices": [
            f"'Regular' is counted as more than half of the last {C.SLEEP_WINDOW_NIGHTS} recorded days, with at least {C.SLEEP_MIN_NIGHTS} days; the consensus gives no count.",
            "Sleep per day = time from falling asleep to waking, summed over the sessions that ended that day (naps included). This counts brief awakenings as sleep, so it errs towards not raising the card.",
        ],
    },
    {
        "id": "rest_hr_high",
        "title": "Heart rate above 100 with very little movement",
        "basis": "population",
        "rule": (
            f"Heart rate above {C.REST_HR_HIGH_BPM:g} bpm for a whole night's average, or for "
            f"{C.REST_HR_CONSECUTIVE_HOURS} waking hours in a row with fewer than {C.STILL_STEPS_PER_HOUR} steps each. Each such hour is first "
            "checked for exercise without steps: hours labelled Active or a workout, the hour after one, and hours "
            "where heart rate reached your moderate-exercise level are left out."
        ),
        "needs": "One night, or two waking hours in a row, with heart rate recorded.",
        "source": "American Heart Association, Tachycardia: Fast Heart Rate (reviewed Sep 24, 2024); Mayo Clinic, Heart rate: What's normal?",
        "source_url": "https://www.heart.org/en/health-topics/arrhythmia/about-arrhythmia/tachycardia--fast-heart-rate",
        "evidence": (
            "The American Heart Association describes a heart rate of more than 100 beats per minute at "
            "rest as too fast. Mayo Clinic gives 60 to 100 as the normal resting range for adults and "
            "advises talking with a professional if it is regularly above 100."
        ),
        "may_mean": (
            "The band judges rest by steps, so exercise without steps (weights, cycling, rowing) can look "
            "like rest. If you were exercising, you can ignore this. Otherwise your heart was beating faster "
            "than the normal resting range while you were still: caffeine, stress, dehydration, a recent "
            "workout, illness or a loose band can all do this."
        ),
        "what_to_do": (
            "If you were not exercising, sit quietly for a few minutes and check your pulse by hand. If it "
            "is often above 100 at rest, speak to a clinician. If it comes with dizziness, fainting or shortness of breath, "
            "get care promptly."
        ),
        "our_choices": [
            f"'At rest' while awake = fewer than {C.STILL_STEPS_PER_HOUR} steps in the hour; the sources give no step count. The band has no other movement signal in the hourly data, so exercise without steps can still be counted as rest.",
            "Hours the engine labels Active (1,000+ steps or heart rate at 40% of reserve) or a workout, and the hour after one, are left out. Leaving out the hour after is ours.",
            f"Exercise without steps: 40% of heart rate reserve is the published line for moderate exercise (Garber et al. 2011). Calling an hour exercise when at least {C.EXERCISE_MIN_MINUTES} recorded minutes reach it is ours. Minute values exist only where raw beats do (the export), and the band records a few minutes of beats per hour, so sets with rests between them can be missed. The data has no movement signal other than steps.",
            f"{C.REST_HR_CONSECUTIVE_HOURS} hours in a row, so that one odd hour is not called regular.",
            f"The card is raised when this happened within the last {C.REST_HR_RECENT_HOURS} hours of the person's data; older times are listed as history.",
            "Hourly averages: a short burst is missed, and an hour with few beats recorded can read high.",
        ],
    },
    {
        "id": "rhythm_uneven",
        "title": "Uneven beat-to-beat timing",
        "basis": "population",
        "rule": (
            f"In runs of {C.RHYTHM_SEGMENT_BEATS} beats in a row, the beat-to-beat variation "
            f"(RMSSD divided by the mean interval) is above {C.RHYTHM_NRMSSD:g} in more than half of a day's runs, "
            f"with at least {C.RHYTHM_MIN_SEGMENTS_PER_DAY} runs that day."
        ),
        "needs": f"Raw beat intervals with at least {C.RHYTHM_MIN_SEGMENTS_PER_DAY} unbroken {C.RHYTHM_SEGMENT_BEATS}-beat runs in a day. Only the raw export has these.",
        "source": "Lee, Reyes, McManus, Mathias & Chon 2013, IEEE Trans Biomed Eng 60(1):203-206; Perez et al. 2019, N Engl J Med 381:1909-1917 (Apple Heart Study).",
        "source_url": "https://biosignal.uconn.edu/wp-content/uploads/sites/2503/2018/09/07_Lee_2013_TBME.pdf",
        "evidence": (
            "Lee et al. used 64-beat pulse segments and a cut-off of 0.115 for this measure as one of "
            "three tests. In the Apple Heart Study 0.52% of 419,297 people got an irregular pulse "
            "notification (0.16% of those aged 22 to 40), and 34% of those who then wore an ECG patch "
            "had the rhythm confirmed."
        ),
        "may_mean": (
            "Your pulse timing was more uneven than usual in several readings. Movement, a loose band "
            "and harmless extra beats can all cause this."
        ),
        "what_to_do": (
            "A wrist band cannot tell you what your heart rhythm is. If this keeps appearing, or you "
            "feel fluttering, pounding or skipped beats, ask a clinician about an ECG."
        ),
        "our_choices": [
            "Only one of the paper's three tests is run (the other two could not be confirmed in enough detail), so this is a coarser screen than the published method.",
            f"At least {C.RHYTHM_MIN_SEGMENTS_PER_DAY} runs in a day and more than half above the line; the Apple study only says that requiring several irregular readings improves accuracy.",
            "The band stores beats in short bursts, so long unbroken runs are rare and may be the calmest moments. No card does not mean an even rhythm.",
        ],
    },
]

# One-tap dismissal of a raised card. The apps store dismissed flag_key values per
# person on the device or account only; nothing about it goes into git or logs.
DISMISS = {
    "rest_hr_high": {"label": "This was exercise",
                     "done": "Dismissed by you as exercise. The reading is kept in your history."},
    "night_hr_up": {"label": "I know the reason",
                    "done": "Dismissed by you. The nights are kept in your history."},
    "rhythm_uneven": {"label": "I was moving or the band was loose",
                      "done": "Dismissed by you. The readings are kept in your history."},
    "sleep_short": None,   # a count of nights, not a possible false alarm
}
for _rule in RULES:
    _rule["dismiss"] = DISMISS[_rule["id"]]

# Self-rated sleepiness: the Karolinska Sleepiness Scale (Akerstedt & Gillberg
# 1990), the same 1 to 9 scale the three-process model predicts. One tap stores
# what the person feels beside the model's prediction for that hour.
KSS_LABELS = [
    "Extremely alert", "Very alert", "Alert", "Fairly alert", "Neither alert nor sleepy",
    "Some signs of sleepiness", "Sleepy, but no effort to keep alert",
    "Sleepy, some effort to keep alert", "Very sleepy, great effort to keep alert",
]
RATING_MIN_PAIRS = 5      # ours: fewer pairs than this are listed but not summarised
RATING_CLOSE = 1.0        # ours: "close" = within one point of the scale

SELF_RATING = {
    "question": "How sleepy do you feel right now?",
    "scale": [{"value": i + 1, "label": label} for i, label in enumerate(KSS_LABELS)],
    "source": "Karolinska Sleepiness Scale: Akerstedt & Gillberg 1990, Int J Neurosci 52:29-37. Predicted values: Akerstedt, Folkard & Portin 2004; Ingre et al. 2014.",
    "record": {
        "t": "time of the tap, ISO 8601 with offset",
        "hour": "start of that hour, same format as timeline rows",
        "felt": "1 to 9",
        "predicted": "the model's kss for that hour (timeline kss, or the look-ahead for a live reading), or null",
    },
    "storage": "Per person on the device or account, next to dismissed cards. Never in the repository, logs or analytics.",
    "min_pairs": RATING_MIN_PAIRS,
    "close_points": RATING_CLOSE,
    "title": "Predicted against how you felt",
    "collecting": "Rate a few more times: the comparison appears after {need} ratings that have a prediction ({have} so far).",
    "summary": "Over {n} ratings you felt {direction} than predicted by {gap} points on average; {close} of {n} were within 1 point.",
    "caveat": (
        "A first check on a handful of your own ratings, not a validation. The model is a group "
        "average built from sleep timing only, and a rating is how you feel, not a performance test."
    ),
}


def compare_ratings(records):
    """records: [{"felt": 1-9, "predicted": number or None}]. The same arithmetic the apps show."""
    pairs = [(float(r["felt"]), float(r["predicted"])) for r in records
             if r.get("predicted") is not None and 1 <= r.get("felt", 0) <= 9]
    out = {"ratings": len(records), "pairs": len(pairs), "need": RATING_MIN_PAIRS, "ready": len(pairs) >= RATING_MIN_PAIRS}
    if not out["ready"]:
        return out
    diffs = np.array([felt - predicted for felt, predicted in pairs])
    out.update(
        mean_difference=round(float(diffs.mean()), 2),          # felt minus predicted
        mean_gap=round(float(np.abs(diffs).mean()), 2),
        close=int((np.abs(diffs) <= RATING_CLOSE).sum()),
        direction="sleepier" if diffs.mean() > 0 else "more alert" if diffs.mean() < 0 else "the same",
    )
    return out


NOT_AVAILABLE = [
    {
        "signal": "Breathing pauses in sleep",
        "reason": "Needs blood oxygen or airflow. The band data has neither, so this cannot be done.",
    },
    {
        "signal": "Breathing rate",
        "reason": "Not in the export or the API. Natarajan et al. 2020 found it the strongest sign of illness on a wearable, so it is the most useful signal we do not have.",
    },
    {
        "signal": "Skin temperature shift",
        "reason": "Only in the raw export, not the live API. The one published wrist or finger threshold (Smarr et al. 2020) is described by its authors as a proof of concept that was not tuned or validated, so no card is raised.",
    },
    {
        "signal": "Heart rate variability drop",
        "reason": "Published work shows it falls with illness (Natarajan et al. 2020) but gives no fixed cut-off. It is shown beside the night-time heart rate card as context and never raises a card by itself.",
    },
    {
        "signal": "Low heart rate",
        "reason": "A sleeping heart rate in the 40s or 50s is normal in fit people (Mayo Clinic) and no published cut-off fits sleep, so no card is raised.",
    },
]


# ---- loading ---------------------------------------------------------------

def _to_bool(series):
    if series.dtype == bool:
        return series
    return series.astype(str).str.strip().str.lower().isin(["true", "1", "yes"])


def load_table(path_or_frame):
    """Hourly table in the feed/ shape -> typed frame, local time."""
    df = path_or_frame.copy() if isinstance(path_or_frame, pd.DataFrame) else pd.read_csv(path_or_frame)
    out = pd.DataFrame({"alias": df["alias"].astype(str)})
    out["ts"] = pd.to_datetime(df["timestamp"], utc=True, errors="coerce").dt.tz_convert(C.TIMEZONE).dt.floor("h")
    for column in ("hr", "rmssd", "steps"):
        out[column] = pd.to_numeric(df[column], errors="coerce")
    out["asleep"] = _to_bool(df["asleep"])
    out["workout"] = _to_bool(df["workout"]) if "workout" in df else False
    for column in ("sleep_onset", "wake_time"):
        raw = df[column] if column in df else pd.Series([None] * len(df))
        out[column] = pd.to_datetime(raw, utc=True, errors="coerce").dt.tz_convert(C.TIMEZONE)
    out = out.dropna(subset=["ts"]).sort_values(["alias", "ts"]).drop_duplicates(["alias", "ts"], keep="last")
    return out.reset_index(drop=True)


def _r(value, digits=1):
    return None if value is None or value != value else round(float(value), digits)


# ---- nights ----------------------------------------------------------------

def nights(rows):
    """One row per calendar day: sleep length and the night's sleeping heart rate and HRV."""
    sessions = rows.dropna(subset=["sleep_onset", "wake_time"])[["sleep_onset", "wake_time"]].drop_duplicates()
    sessions = sessions[sessions["wake_time"] > sessions["sleep_onset"]]
    hours = (sessions["wake_time"] - sessions["sleep_onset"]).dt.total_seconds() / 3600
    sleep = hours.groupby(sessions["wake_time"].dt.strftime("%Y-%m-%d")).sum()

    asleep = rows[rows["asleep"] & ~rows["ts"].dt.hour.between(C.NAP_HOURS[0], C.NAP_HOURS[1] - 1)]
    night_of = (asleep["ts"] + pd.Timedelta(hours=6)).dt.strftime("%Y-%m-%d")
    hr = asleep["hr"].groupby(night_of).mean()
    rmssd = asleep["rmssd"].groupby(night_of).median()

    out = []
    for date in sorted(set(sleep.index) | set(hr.dropna().index)):
        out.append({
            "date": date,
            "sleep_hours": _r(sleep.get(date), 2),
            "sleep_hr": _r(hr.get(date)),
            "sleep_rmssd": _r(rmssd.get(date)),
        })
    return out


def _consecutive(date_a, date_b):
    return (pd.Timestamp(date_b) - pd.Timestamp(date_a)).days == 1


# ---- rules -----------------------------------------------------------------

def night_hr_signal(night_rows):
    usable = [n for n in night_rows if n["sleep_hr"] is not None]
    have = len(usable)
    events, baseline = [], None
    above = []
    for index, night in enumerate(usable):
        baseline = float(np.median([n["sleep_hr"] for n in usable[: index + 1]]))
        above.append(night["sleep_hr"] - baseline >= C.NIGHT_HR_RISE_BPM)
        run = index + 1 >= C.NIGHT_HR_CONSECUTIVE and all(
            above[index - k] and (k == 0 or _consecutive(usable[index - k]["date"], usable[index - k + 1]["date"]))
            for k in range(C.NIGHT_HR_CONSECUTIVE)
        )
        if run and index + 1 >= C.BASELINE_MIN_NIGHTS:
            events.append({"date": night["date"], "value": night["sleep_hr"], "baseline": _r(baseline),
                           "key": f"night_hr_up:{night['date']}"})
    signal = {"rule": "night_hr_up", "have": have, "need": C.BASELINE_MIN_NIGHTS, "events": events}
    if have < C.BASELINE_MIN_NIGHTS:
        signal["status"] = "collecting"
        signal["headline"] = f"Still learning your baseline: {have} of {C.BASELINE_MIN_NIGHTS} nights."
        if have:
            signal["detail"] = (
                f"Last night's sleeping heart rate was {usable[-1]['sleep_hr']:g} bpm; the median of your "
                f"{have} night{'s' if have != 1 else ''} so far is {_r(baseline):g} bpm."
            )
        return signal
    latest = usable[-1]
    signal["value"], signal["baseline"] = latest["sleep_hr"], _r(baseline)
    if events and events[-1]["date"] == latest["date"]:
        signal["status"] = "flag"
        signal["flag_key"] = events[-1]["key"]
        signal["headline"] = (
            f"Your sleeping heart rate has been {latest['sleep_hr'] - baseline:.0f} bpm or more above your usual "
            f"for {C.NIGHT_HR_CONSECUTIVE} nights."
        )
        hrv = [n["sleep_rmssd"] for n in usable if n["sleep_rmssd"] is not None]
        if latest["sleep_rmssd"] is not None and len(hrv) >= C.BASELINE_MIN_NIGHTS:
            side = "below" if latest["sleep_rmssd"] < np.median(hrv) else "at or above"
            signal["context"] = (
                f"Heart rate variability last night was {latest['sleep_rmssd']:g} ms, {side} your median of "
                f"{_r(np.median(hrv)):g} ms. Shown for context only."
            )
    else:
        signal["status"] = "clear"
        signal["headline"] = "Night-time heart rate is within 4 bpm of your usual."
    signal["detail"] = f"Last night {latest['sleep_hr']:g} bpm; your baseline is {_r(baseline):g} bpm over {have} nights."
    return signal


def sleep_signal(night_rows):
    recorded = [n for n in night_rows if n["sleep_hours"] is not None]
    window = recorded[-C.SLEEP_WINDOW_NIGHTS:]
    have = len(window)
    signal = {"rule": "sleep_short", "have": have, "need": C.SLEEP_MIN_NIGHTS, "events": []}
    if have < C.SLEEP_MIN_NIGHTS:
        signal["status"] = "collecting"
        signal["headline"] = f"Still collecting: {have} of {C.SLEEP_MIN_NIGHTS} days of sleep recorded."
        return signal
    short = [n for n in window if n["sleep_hours"] < C.SLEEP_MIN_HOURS]
    signal["events"] = [{"date": n["date"], "value": n["sleep_hours"]} for n in short]
    signal["value"] = _r(float(np.mean([n["sleep_hours"] for n in window])), 2)
    signal["threshold"] = C.SLEEP_MIN_HOURS
    counts = f"Under 7 hours on {len(short)} of your last {have} recorded days (average {signal['value']:g} h)."
    if len(short) > have / 2:
        signal["status"] = "flag"
        signal["headline"] = counts
    else:
        signal["status"] = "clear"
        signal["headline"] = "Sleep length is mostly at or above 7 hours."
        signal["detail"] = counts
    return signal


def minute_heart_rate(beats):
    """Raw beats -> median heart rate per minute, for minutes with enough beats. Local time index."""
    if beats is None or len(beats) == 0:
        return None
    hr = pd.Series(60000.0 / beats["ibi_ms"].to_numpy(float), index=beats["ts"].dt.tz_convert(C.TIMEZONE))
    grouped = hr.groupby(hr.index.floor("min"))
    return grouped.median()[grouped.size() >= C.MINUTE_MIN_BEATS]


def exercise_checks(awake, timeline_rows=(), minute_hr=None, hr_moderate=None):
    """Every waking hour above 100 bpm with few steps, with a verdict on whether it
    was probably exercise without steps and the reason in plain words."""
    active = {pd.Timestamp(r["t"]).tz_convert(C.TIMEZONE) for r in timeline_rows if r.get("state") == "active"}
    active |= set(awake.loc[awake["workout"], "ts"])
    after = {t + pd.Timedelta(hours=1) for t in active}
    hot = awake[(awake["hr"] > C.REST_HR_HIGH_BPM) & (awake["steps"] < C.STILL_STEPS_PER_HOUR)]
    out = []
    for ts, hr, steps in zip(hot["ts"], hot["hr"], hot["steps"]):
        check = {"t": ts.isoformat(), "hr": _r(hr), "steps": int(steps), "exercise_likely": False,
                 "basis": "hourly", "minutes": 0, "exercise_minutes": 0}
        minutes = None
        if minute_hr is not None and hr_moderate:
            minutes = minute_hr[(minute_hr.index >= ts) & (minute_hr.index < ts + pd.Timedelta(hours=1))]
            check.update(minutes=int(len(minutes)), exercise_minutes=int((minutes >= hr_moderate).sum()))
        if ts in active:
            check.update(exercise_likely=True, basis="state",
                         reason="Looks like exercise: this hour is already labelled Active or a workout. Not flagged.")
        elif ts in after:
            check.update(exercise_likely=True, basis="after_exercise",
                         reason="The hour after exercise, when heart rate can still be raised. Not flagged.")
        elif minutes is not None and len(minutes) and check["exercise_minutes"] >= C.EXERCISE_MIN_MINUTES:
            check.update(exercise_likely=True, basis="minute_heart_rate", reason=(
                f"Looks like exercise without steps: heart rate reached your moderate-exercise level "
                f"({hr_moderate:g} bpm) in {check['exercise_minutes']} of {len(minutes)} recorded minutes. Not flagged."))
        elif minutes is not None and len(minutes):
            check.update(basis="minute_heart_rate", reason=(
                f"Almost no steps and a steady high heart rate: {minutes.min():.0f} to {minutes.max():.0f} bpm over "
                f"{len(minutes)} recorded minutes, below your moderate-exercise level ({hr_moderate:g} bpm)."))
        else:
            level = f", below your moderate-exercise level ({hr_moderate:g} bpm)" if hr_moderate else ""
            check["reason"] = f"Almost no steps and an hourly average of {hr:.0f} bpm{level}. Only the hourly average is available."
        out.append(check)
    return out


def rest_hr_signal(rows, night_rows, timeline_rows=(), minute_hr=None, hr_moderate=None):
    events = []
    for night in night_rows:
        if night["sleep_hr"] is not None and night["sleep_hr"] > C.REST_HR_HIGH_BPM:
            events.append({"kind": "night", "date": night["date"], "t": f"{night['date']}T00:00:00",
                           "hours": None, "value": night["sleep_hr"]})
    awake = rows[~rows["asleep"]]
    checks = exercise_checks(awake, timeline_rows, minute_hr, hr_moderate)
    still = [c for c in checks if not c["exercise_likely"]]
    run = []
    def close(run):
        if len(run) >= C.REST_HR_CONSECUTIVE_HOURS:
            events.append({"kind": "awake", "date": run[0]["t"][:10], "t": run[-1]["t"],
                           "hours": len(run), "value": _r(float(np.mean([c["hr"] for c in run]))),
                           "reason": run[-1]["reason"]})
    for check in still:
        if run and (pd.Timestamp(check["t"]) - pd.Timestamp(run[-1]["t"])) != pd.Timedelta(hours=1):
            close(run)
            run = []
        run.append(check)
    close(run)
    events.sort(key=lambda e: e["t"])
    with_hr = rows.dropna(subset=["hr"])
    signal = {"rule": "rest_hr_high", "have": int(len(with_hr)), "need": C.REST_HR_CONSECUTIVE_HOURS,
              "threshold": C.REST_HR_HIGH_BPM}
    if len(with_hr) < C.REST_HR_CONSECUTIVE_HOURS:
        signal.update(status="collecting", headline="Still collecting heart rate readings.", events=[])
        return signal
    last = with_hr["ts"].max()
    recent = [e for e in events
              if e["kind"] == "awake" and last - pd.Timestamp(e["t"]) <= pd.Timedelta(hours=C.REST_HR_RECENT_HOURS)]
    recent += [e for e in events
               if e["kind"] == "night" and (last.normalize().tz_localize(None) - pd.Timestamp(e["date"])).days <= 1]
    for event in events:
        event.pop("t")
        event["key"] = f"rest_hr_high:{event['date']}:{event['kind']}"
    signal["events"] = events
    signal["hours_checked"] = checks
    skipped = sum(c["exercise_likely"] for c in checks)
    if skipped:
        signal["context"] = (
            f"{skipped} high heart rate hour{'s' if skipped != 1 else ''} with few steps looked like exercise and "
            f"{'were' if skipped != 1 else 'was'} not counted."
        )
    if recent:
        event = recent[-1]
        signal["status"] = "flag"
        signal["value"] = event["value"]
        signal["flag_key"] = event["key"]
        if event.get("reason"):
            signal["detail"] = event["reason"]
        signal["headline"] = (
            f"Your sleeping heart rate averaged {event['value']:g} bpm on the night of {event['date']}."
            if event["kind"] == "night" else
            f"Heart rate averaged {event['value']:g} bpm for {event['hours']} hours in a row with almost no steps ({event['date']})."
        )
    else:
        signal["status"] = "clear"
        signal["headline"] = "No recent stretch above 100 bpm with very little movement."
        if events:
            signal["detail"] = f"It happened {len(events)} time{'s' if len(events) != 1 else ''} earlier in your record."
    return signal


def beat_runs(ts_seconds, ibi_ms):
    """Split beats into unbroken runs: each beat must start where the last one ended."""
    ts_seconds, ibi_ms = np.asarray(ts_seconds, float), np.asarray(ibi_ms, float)
    if len(ts_seconds) == 0:
        return []
    gap = np.abs(np.diff(ts_seconds) - ibi_ms[1:] / 1000.0)
    return np.split(np.arange(len(ts_seconds)), np.where(gap > C.RHYTHM_GAP_SECONDS)[0] + 1)


def nrmssd(ibi_ms):
    ibi_ms = np.asarray(ibi_ms, float)
    return float(np.sqrt(np.mean(np.diff(ibi_ms) ** 2)) / ibi_ms.mean())


def rhythm_signal(beats):
    """beats: frame[ts (tz-aware), ibi_ms] or None when only hourly data exists."""
    signal = {"rule": "rhythm_uneven", "need": C.RHYTHM_MIN_SEGMENTS_PER_DAY, "threshold": C.RHYTHM_NRMSSD, "events": []}
    if beats is None:
        signal.update(status="unavailable", have=0,
                      headline="Not checked: this needs raw beat intervals, which the live feed does not carry.")
        return signal
    beats = beats.sort_values("ts")
    seconds = beats["ts"].astype("int64").to_numpy() / 1e9
    ibi = beats["ibi_ms"].to_numpy(float)
    local_day = beats["ts"].dt.tz_convert(C.TIMEZONE).dt.strftime("%Y-%m-%d").to_numpy()
    per_day = {}
    for run in beat_runs(seconds, ibi):
        for start in range(0, len(run) - C.RHYTHM_SEGMENT_BEATS + 1, C.RHYTHM_SEGMENT_BEATS):
            piece = run[start:start + C.RHYTHM_SEGMENT_BEATS]
            per_day.setdefault(local_day[piece[0]], []).append(nrmssd(ibi[piece]) > C.RHYTHM_NRMSSD)
    segments = sum(len(v) for v in per_day.values())
    over = sum(sum(v) for v in per_day.values())
    usable_days = [d for d, v in per_day.items() if len(v) >= C.RHYTHM_MIN_SEGMENTS_PER_DAY]
    signal.update(have=segments, segments=segments, segments_over=int(over), days_checked=len(usable_days))
    signal["events"] = [
        {"date": d, "segments": len(per_day[d]), "over": int(sum(per_day[d])), "key": f"rhythm_uneven:{d}"}
        for d in sorted(usable_days) if sum(per_day[d]) > C.RHYTHM_SHARE * len(per_day[d])
    ]
    if not usable_days:
        signal["status"] = "collecting"
        signal["headline"] = (
            f"Not enough unbroken beat runs to check ({segments} found; needs {C.RHYTHM_MIN_SEGMENTS_PER_DAY} in one day)."
        )
    elif signal["events"] and signal["events"][-1]["date"] == max(usable_days):
        signal["status"] = "flag"
        last = signal["events"][-1]
        signal["flag_key"] = last["key"]
        signal["headline"] = f"Beat timing was uneven in {last['over']} of {last['segments']} readings on {last['date']}."
    else:
        signal["status"] = "clear"
        signal["headline"] = f"No uneven timing in {segments} readings over {len(usable_days)} day{'s' if len(usable_days) != 1 else ''}."
        signal["detail"] = "The band only keeps short bursts of beats, so this covers a small part of the day."
    return signal


# ---- own normal ranges -----------------------------------------------------

def _band(values):
    values = np.asarray([v for v in values if v is not None and v == v], float)
    if len(values) == 0:
        return None
    low, mid, high = np.percentile(values, [C.PATTERN_LOW, 50, C.PATTERN_HIGH])
    return {"low": _r(low), "median": _r(mid), "high": _r(high), "n": int(len(values))}


def _holdout(rows, field):
    """Leave one day out: learn the range on the other days, count held-out hours inside it."""
    by_day = {}
    for row in rows:
        if row.get(field) is not None:
            by_day.setdefault(row["t"][:10], []).append(row[field])
    inside = total = days = 0
    for day, held in by_day.items():
        rest = [v for other, values in by_day.items() if other != day for v in values]
        if len(held) < C.PATTERN_HOLDOUT_MIN_HOURS or len(rest) < C.PATTERN_MIN_HOURS:
            continue
        low, high = np.percentile(rest, [C.PATTERN_LOW, C.PATTERN_HIGH])
        inside += sum(low <= v <= high for v in held)
        total += len(held)
        days += 1
    if not total:
        return None
    return {"days": days, "hours": total, "inside": int(inside), "share": round(inside / total, 2)}


def patterns(timeline_rows):
    """Per state: the person's own usual heart rate and HRV range, once there are enough hours."""
    states = []
    for state, label in STATE_LABELS.items():
        rows = [r for r in timeline_rows if r.get("state") == state and r.get("hr") is not None]
        entry = {"state": state, "label": label, "hours": len(rows), "need": C.PATTERN_MIN_HOURS,
                 "ready": len(rows) >= C.PATTERN_MIN_HOURS}
        if entry["ready"]:
            entry["hr"] = _band([r["hr"] for r in rows])
            entry["rmssd"] = _band([r.get("rmssd") for r in rows])
            entry["holdout_hr"] = _holdout(rows, "hr")
        states.append(entry)
    ready = [s for s in states if s["ready"]]
    out = {"status": "ready" if ready else "collecting", "states": states, "latest": None}
    total = sum(s["hours"] for s in states)
    out["headline"] = (
        f"Learned {len(ready)} of your states from {total} hours of wear."
        if ready else f"Still collecting: {total} hours so far. A state needs {C.PATTERN_MIN_HOURS} hours before its range is shown."
    )
    latest = next((r for r in reversed(timeline_rows) if r.get("hr") is not None and r.get("state")), None)
    if latest:
        entry = next((s for s in states if s["state"] == latest["state"]), None)
        note = {"t": latest["t"], "state": latest["state"], "hr": latest["hr"], "status": "collecting"}
        if entry and entry["ready"]:
            band = entry["hr"]
            if latest["hr"] > band["high"]:
                note["status"] = "above"
            elif latest["hr"] < band["low"]:
                note["status"] = "below"
            else:
                note["status"] = "inside"
            where = {"above": "above", "below": "below", "inside": "inside"}[note["status"]]
            note["text"] = (
                f"Heart rate {latest['hr']:g} bpm is {where} {entry['label'].lower()} range "
                f"({band['low']:g} to {band['high']:g} bpm)."
            )
        out["latest"] = note
    return out


# ---- first check of the sleepiness prediction --------------------------------

def onset_check(table):
    """For every stretch awake that ends in recorded sleep: when did the model first
    predict KSS 7 had the person stayed awake, and when did the band record sleep?
    The prediction uses the wake-up time and earlier sleep only, never that sleep onset."""
    periods = []
    for alias, rows in table.groupby("alias", sort=True):
        ts, asleep = rows["ts"].tolist(), rows["asleep"].tolist()
        s = wake = s_wake = None
        for i, (is_asleep, when) in enumerate(zip(asleep, ts)):
            if s is None and is_asleep:
                s = C.TPM_S_AT_SLEEP_ONSET
            if s is None:
                continue
            if i and asleep[i - 1] and not is_asleep:
                wake, s_wake = i, s
            if i and is_asleep and not asleep[i - 1] and wake is not None:
                unbroken = all(ts[k + 1] - ts[k] == pd.Timedelta(hours=1) for k in range(wake, i))
                predicted = next((h for h in range(48) if model.kss(model.alertness(
                    model.s_awake(s_wake, h + 0.5), (ts[wake].hour + h) % 24 + 0.5)) >= C.KSS_SEVERE), None)
                if unbroken and predicted is not None:
                    awake_hours = (when - ts[wake]).total_seconds() / 3600
                    start, end = C.ONSET_NIGHT_HOURS
                    periods.append({"alias": alias, "night": when.hour >= start or when.hour < end,
                                    "awake_hours": awake_hours, "gap": awake_hours - predicted})
                wake = None
            s = (model.s_asleep if is_asleep else model.s_awake)(s, 1.0)
    def count(items):
        close = sum(abs(p["gap"]) <= C.ONSET_WINDOW_HOURS for p in items)
        plain = sum(abs(p["awake_hours"] - C.CRITICAL_WAKE_HOURS) <= C.ONSET_WINDOW_HOURS for p in items)
        return {"periods": len(items), "close": close, "close_plain_rule": plain,
                "median_gap_hours": _r(float(np.median([p["gap"] for p in items]))) if items else None}
    nights_only = [p for p in periods if p["night"]]
    result = {"all": count(periods), "nights": count(nights_only),
              "by_person": {a: count([p for p in nights_only if p["alias"] == a])
                            for a in sorted({p["alias"] for p in periods})},
              "window_hours": C.ONSET_WINDOW_HOURS}
    n = result["nights"]
    if n["periods"]:
        result["sentence"] = (
            f"On {n['close']} of {n['periods']} recorded nights, the band recorded sleep within "
            f"{C.ONSET_WINDOW_HOURS} hours of when the model first predicted severe sleepiness."
        )
        result["comparison"] = (
            f"A plain rule of {C.CRITICAL_WAKE_HOURS:g} hours after waking manages {n['close_plain_rule']} of {n['periods']}. "
            f"Counting naps too, the model is close on {result['all']['close']} of {result['all']['periods']}."
        )
    result["method"] = (
        "For each stretch awake that ends in recorded sleep, the three-process model is run forward from the "
        "wake-up time as if the person stayed awake, and the first hour it predicts sleepiness of 7 or more is "
        "compared with the hour the band recorded sleep. That sleep onset is not an input to the prediction."
    )
    result["caveat"] = (
        "A first check, not a validation. When someone falls asleep is partly a choice, people sleep at night "
        "anyway and the model's body-clock term also points at night, so some agreement is expected. Times are "
        "whole hours. Nobody's sleepiness was measured."
    )
    return result


# ---- possibly asleep ---------------------------------------------------------

POSSIBLY_ASLEEP = {
    "label": "Possibly asleep",
    "rule": (
        "A reading with 0 steps in the hour, a heart rate at or below the top of the person's own sleeping "
        "range, at a clock hour when they are usually asleep, is shown as possibly asleep instead of a waking state."
    ),
    "note": (
        "The band reports a sleep only after it ends, so a live reading can still count as awake while "
        "the person sleeps. Hours awake and predicted sleepiness are not reliable for this reading."
    ),
    "our_choices": [
        "All three conditions are ours. No published sleeping heart rate range is used: the range is the person's own asleep hours (5th to 95th percentile), or the sample group's when they have under 24 asleep hours.",
        "Usual asleep hours come from the person's own record, or the sample group's.",
    ],
}


def asleep_range(timeline_rows, usual_states=None):
    values = [r["hr"] for r in timeline_rows if r.get("state") == "asleep" and r.get("hr") is not None]
    if len(values) < C.ASLEEP_MIN_HOURS or not usual_states:
        return None
    return {"hr_high": _r(float(np.percentile(values, C.PATTERN_HIGH))),
            "usual_hours": [h for h, state in enumerate(usual_states) if state == "asleep"]}


def possibly_asleep(reading, check):
    """reading: {hr, steps, hour (0-23 local)}. check: asleep_range() output."""
    return bool(check and reading.get("hr") is not None and reading.get("steps") == 0
                and reading["hr"] <= check["hr_high"] and reading["hour"] in check["usual_hours"])


def possibly_asleep_block(timeline, usual_by_alias, group_usual):
    block = dict(POSSIBLY_ASLEEP)
    everyone = [r for rows in timeline.values() for r in rows]
    block["group"] = asleep_range(everyone, group_usual)
    block["people"] = {a: asleep_range(rows, usual_by_alias.get(a)) for a, rows in sorted(timeline.items())}
    awake = asleep = awake_hit = asleep_hit = 0
    for alias, rows in timeline.items():
        check = block["people"].get(alias)
        for r in rows:
            if r.get("hr") is None or not check:
                continue
            hit = possibly_asleep({"hr": r["hr"], "steps": r["steps"], "hour": int(r["t"][11:13])}, check)
            if r["state"] == "asleep":
                asleep, asleep_hit = asleep + 1, asleep_hit + hit
            else:
                awake, awake_hit = awake + 1, awake_hit + hit
    block["on_snapshot"] = {"awake_hours": awake, "awake_called_possibly_asleep": awake_hit,
                            "asleep_hours": asleep, "asleep_meeting_rule": asleep_hit}
    return block


# ---- assembly --------------------------------------------------------------

def build_signals(table, timeline, beats_by_alias=None, hr_moderate=None, usual_by_alias=None, group_usual=None):
    """table: load_table() frame. timeline: timeline.json dict. beats_by_alias: {alias: frame} or None.
    hr_moderate: {alias: bpm at 40% of heart rate reserve} from people.json, or None."""
    hr_moderate = hr_moderate or {}
    people = {}
    for alias in sorted(set(table["alias"]) | set(timeline)):
        rows = table[table["alias"] == alias]
        night_rows = nights(rows)
        beats = None if beats_by_alias is None else beats_by_alias.get(alias)
        people[alias] = {
            "nights": night_rows,
            "signals": [
                night_hr_signal(night_rows),
                sleep_signal(night_rows),
                rest_hr_signal(rows, night_rows, timeline.get(alias, []), minute_heart_rate(beats),
                               hr_moderate.get(alias)),
                rhythm_signal(beats),
            ],
            "patterns": patterns(timeline.get(alias, [])),
        }
    summary = {}
    for rule in RULES:
        entries = [next(s for s in p["signals"] if s["rule"] == rule["id"]) for p in people.values()]
        summary[rule["id"]] = {
            "people": len(entries),
            "flag_now": sum(s["status"] == "flag" for s in entries),
            "collecting": sum(s["status"] == "collecting" for s in entries),
            "unavailable": sum(s["status"] == "unavailable" for s in entries),
            "people_with_events": sum(bool(s["events"]) for s in entries),
            "events": sum(len(s["events"]) for s in entries),
        }
    held = [s["holdout_hr"] for p in people.values() for s in p["patterns"]["states"] if s.get("holdout_hr")]
    summary["patterns"] = {
        "people_ready": sum(p["patterns"]["status"] == "ready" for p in people.values()),
        "states_ready": sum(s["ready"] for p in people.values() for s in p["patterns"]["states"]),
        "holdout_hours": sum(h["hours"] for h in held),
        "holdout_inside": sum(h["inside"] for h in held),
        "holdout_share": round(sum(h["inside"] for h in held) / sum(h["hours"] for h in held), 2) if held else None,
        "expected_share": (C.PATTERN_HIGH - C.PATTERN_LOW) / 100,
    }
    as_of = table["ts"].max()
    return {
        "as_of": as_of.isoformat() if as_of == as_of else None,
        "product": PRODUCT,
        "disclaimer": DISCLAIMER,
        "urgent": URGENT,
        "settings": {
            "night_hr_rise_bpm": C.NIGHT_HR_RISE_BPM, "night_hr_consecutive": C.NIGHT_HR_CONSECUTIVE,
            "baseline_min_nights": C.BASELINE_MIN_NIGHTS, "nap_hours": list(C.NAP_HOURS),
            "sleep_min_hours": C.SLEEP_MIN_HOURS, "sleep_window_nights": C.SLEEP_WINDOW_NIGHTS,
            "sleep_min_nights": C.SLEEP_MIN_NIGHTS, "rest_hr_high_bpm": C.REST_HR_HIGH_BPM,
            "still_steps_per_hour": C.STILL_STEPS_PER_HOUR, "rest_hr_consecutive_hours": C.REST_HR_CONSECUTIVE_HOURS,
            "rest_hr_recent_hours": C.REST_HR_RECENT_HOURS, "rhythm_segment_beats": C.RHYTHM_SEGMENT_BEATS,
            "rhythm_nrmssd": C.RHYTHM_NRMSSD, "pattern_min_hours": C.PATTERN_MIN_HOURS,
            "pattern_percentiles": [C.PATTERN_LOW, C.PATTERN_HIGH],
        },
        "rules": RULES,
        "self_rating": SELF_RATING,
        "onset_check": onset_check(table),
        "possibly_asleep": possibly_asleep_block(timeline, usual_by_alias or {}, group_usual),
        "not_available": NOT_AVAILABLE,
        "pattern_method": {
            "labels": "States are the engine's fixed rules (see engine/SOURCES.md), not clusters found by a model.",
            "range": f"The middle {C.PATTERN_HIGH - C.PATTERN_LOW}% of the person's own hours in that state ({C.PATTERN_LOW}th to {C.PATTERN_HIGH}th percentile).",
            "needs": f"{C.PATTERN_MIN_HOURS} hours with heart rate in a state.",
            "check": (
                "Leave one day out: the range is learned on the other days and we count how many of the "
                "held-out day's hours fall inside it. This shows how steady the range is. It is not accuracy: "
                "nobody recorded what state people were really in."
            ),
            "by_construction": f"About {100 - (C.PATTERN_HIGH - C.PATTERN_LOW)}% of ordinary hours fall outside a {C.PATTERN_HIGH - C.PATTERN_LOW}% range, so 'outside your usual range' is a note, not a warning.",
        },
        "people": people,
        "summary": summary,
    }


def load_beats(export_dir, aliases_path):
    """Raw export -> {alias: frame[ts, ibi_ms]}. Ids never leave this function."""
    table = pd.read_csv(aliases_path, dtype=str)
    id_column = next(c for c in table.columns if c != "alias")
    alias_of = dict(zip(table[id_column], table["alias"]))
    out = {}
    for path in sorted(Path(export_dir).rglob("bbi_and_temp/*.csv")):
        alias = alias_of.get(path.stem.split(" (")[0].strip())
        if alias is None:
            continue
        frame = pd.read_csv(path, usecols=["ts(ns)", "bbiVal"]).dropna()
        out[alias] = pd.DataFrame({
            "ts": pd.to_datetime(pd.to_numeric(frame["ts(ns)"]), unit="ns", utc=True),
            "ibi_ms": pd.to_numeric(frame["bbiVal"]),
        })
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--hourly", default=str(C.DEFAULT_HOURLY))
    parser.add_argument("--timeline", default=str(C.DEFAULT_OUT / "timeline.json"))
    parser.add_argument("--export-dir", default=None, help="raw export folder; enables the beat-timing screen")
    parser.add_argument("--aliases", default=str(C.REPO_ROOT / "data" / "aliases.csv"))
    parser.add_argument("--out", default=str(C.DEFAULT_OUT / "signals.json"))
    args = parser.parse_args(argv)

    table = load_table(args.hourly)
    timeline = json.loads(Path(args.timeline).read_text(encoding="utf-8"))
    beats = load_beats(args.export_dir, args.aliases) if args.export_dir else None
    people_path = Path(args.timeline).with_name("people.json")
    moderate, usual, group_usual = {}, {}, None
    if people_path.exists():
        people_meta = json.loads(people_path.read_text(encoding="utf-8"))
        moderate = {p["alias"]: p.get("hr_moderate") for p in people_meta}
        usual = {p["alias"]: p.get("usual_states") for p in people_meta}
    map_path = Path(args.timeline).with_name("map.json")
    if map_path.exists():
        group_usual = json.loads(map_path.read_text(encoding="utf-8")).get("group_usual_states")
    payload = build_signals(table, timeline, beats, moderate, usual, group_usual)

    from .validate import check_signals
    problems = check_signals(payload)
    if problems:
        raise SystemExit("signals.json failed its check:\n  " + "\n  ".join(problems))
    Path(args.out).write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    for rule, counts in payload["summary"].items():
        print(f"  {rule}: {counts}")
    return payload


if __name__ == "__main__":
    main()
