"""Load the hourly table (feed/ contract) and add what the engine needs."""
import contextlib
import io

import numpy as np
import pandas as pd

from .config import HRMAX, MIN_ASLEEP_HOURS_FOR_REST, MODERATE_HRR, FEATURES, MIN_OWN_HOURS, RECOVERY_WINDOW_HOURS, SLEEP_NEED_HOURS, TIMEZONE
from .reuse import circadian, mapper

REQUIRED = ["alias", "timestamp", "hr", "rmssd", "steps", "temp", "asleep", "workout"]


def _to_bool(series):
    if series.dtype == bool:
        return series
    return series.astype(str).str.strip().str.lower().isin(["true", "1", "yes"])


def _local(series):
    return pd.to_datetime(series, utc=True, errors="coerce").dt.tz_convert(TIMEZONE)


def load_hourly(path):
    """Read data/hourly.csv: alias, timestamp, hr, rmssd, steps, temp, asleep,
    workout, sleep_onset, wake_time. Returns one row per person per hour."""
    df = pd.read_csv(path)
    missing = sorted(set(REQUIRED) - set(df.columns))
    if missing:
        raise ValueError(f"{path} is missing columns: {', '.join(missing)}")
    return normalise(df)


def normalise(df):
    df = df.copy()
    df["person"] = df["alias"].astype(str)
    df["timestamp"] = _local(df["timestamp"]).dt.floor("h")
    df = df.dropna(subset=["timestamp"])
    for column in ("hr", "rmssd", "steps", "temp"):
        df[column] = pd.to_numeric(df[column], errors="coerce")
    df["asleep"] = _to_bool(df["asleep"])
    df["workout"] = _to_bool(df["workout"])
    for column in ("sleep_onset", "wake_time"):
        if column not in df.columns:
            df[column] = None
        df[column] = _local(df[column])
    df = (
        df.sort_values(["person", "timestamp"])
        .drop_duplicates(["person", "timestamp"], keep="last")
        .reset_index(drop=True)
    )
    df["hour"] = df["timestamp"].dt.hour
    df["date"] = df["timestamp"].dt.strftime("%Y-%m-%d")
    df["hours_awake"] = _hours_awake(df)
    df["sleep_hours"] = (df["wake_time"] - df["sleep_onset"]).dt.total_seconds() / 3600
    df.loc[~df["sleep_hours"].between(0, 24), "sleep_hours"] = np.nan
    debt = (SLEEP_NEED_HOURS - df["sleep_hours"]).clip(lower=0).fillna(0)
    df["effective_awake"] = df["hours_awake"] + debt
    df["ln_rmssd"] = np.log(df["rmssd"].where(df["rmssd"] > 0))
    df["post_workout"] = _post_workout(df)
    df["hr_rest"] = df["person"].map(resting_hr(df))
    df["hr_reserve"] = (df["hr"] - df["hr_rest"]) / (HRMAX - df["hr_rest"])
    df["active_by_hr"] = (df["hr_reserve"] >= MODERATE_HRR) & ~df["asleep"]
    if "n_pairs" not in df.columns:
        df["n_pairs"] = 20  # feed/ has already applied the beat-quality filter
    return df


def resting_hr(df):
    """Resting heart rate per person: median over hours asleep. People with too
    few asleep hours get the median of the others."""
    asleep = df[df["asleep"] & df["hr"].notna()].groupby("person")["hr"]
    rest = asleep.median()[asleep.size() >= MIN_ASLEEP_HOURS_FOR_REST]
    fallback = rest.median() if len(rest) else 60.0
    return {person: float(rest.get(person, fallback)) for person in df["person"].unique()}


def moderate_hr(hr_rest):
    """Heart rate at the lower edge of moderate intensity (40% of reserve)."""
    return hr_rest + MODERATE_HRR * (HRMAX - hr_rest)


def _hours_awake(df):
    """Hours since the last wake-up. Uses wake_time when it is given and in the
    past; otherwise counts from the end of the last asleep run."""
    from_wake = (df["timestamp"] - df["wake_time"]).dt.total_seconds() / 3600
    from_wake = from_wake.where(from_wake.between(0, 72))

    last_asleep = df["timestamp"].where(df["asleep"]).groupby(df["person"]).ffill()
    from_flags = (df["timestamp"] - last_asleep).dt.total_seconds() / 3600 - 1
    from_flags = from_flags.where(from_flags.between(0, 72))

    hours = from_wake.fillna(from_flags)
    return hours.where(~df["asleep"])


def _post_workout(df):
    """True for waking, non-workout hours within RECOVERY_WINDOW_HOURS of a workout."""
    last_workout = df["timestamp"].where(df["workout"]).groupby(df["person"]).ffill()
    gap = (df["timestamp"] - last_workout).dt.total_seconds() / 3600
    return gap.between(1, RECOVERY_WINDOW_HOURS) & ~df["workout"] & ~df["asleep"]


def usable_mask(df):
    """Waking hours with every map feature present (the rows Mapper can use)."""
    return (~df["asleep"]) & df[FEATURES].notna().all(axis=1) & (df["hr"] < 150)


def split_history(df):
    """People with enough of their own data vs people scaled against the group."""
    counts = df.loc[usable_mask(df)].groupby("person").size()
    own = sorted(counts[counts >= MIN_OWN_HOURS].index)
    thin = sorted(set(df["person"]) - set(own))
    return own, thin


def add_body_clock(df, own_people):
    """Tarun's circadian fit per person. People with thin history get the
    group's median phase so they still have a body clock."""
    fit_rows = df[df["person"].isin(own_people)]
    fits = circadian.fit_all(fit_rows).astype(float)
    group = fits.median()
    for person in sorted(set(df["person"]) - set(fits.index)):
        fits.loc[person] = group
    with_clock = circadian.add_body_clock(df, fits)

    predicted = circadian.hr_model(
        (with_clock["hour"] + 0.5, with_clock["steps"].fillna(0)),
        with_clock["person"].map(fits["baseline"]),
        with_clock["person"].map(fits["amp"]),
        with_clock["person"].map(fits["phi"]),
        with_clock["person"].map(fits["d"]),
    )
    with_clock["hr_excess"] = with_clock["hr"] - predicted
    return with_clock, fits


def prepare_for_map(df, own_people):
    """Tarun's `prepare` filters on the engine's five features."""
    mapper.FEATURES = list(FEATURES)
    rows = df[df["person"].isin(own_people)]
    with contextlib.redirect_stdout(io.StringIO()):
        prepared = mapper.prepare(rows)
    return prepared


def scaling_stats(prepared, people):
    """Per-person mean/std of each feature, with the group's for thin history.
    Returns (per_person: {alias: {"mean":{}, "std":{}}}, group: same shape)."""
    def stats(frame):
        std = frame[FEATURES].std().replace(0, np.nan).fillna(1.0)
        return {"mean": frame[FEATURES].mean().to_dict(), "std": std.to_dict()}

    group = stats(prepared)
    per_person = {}
    for person in people:
        own = prepared[prepared["person"] == person]
        per_person[person] = stats(own) if len(own) >= MIN_OWN_HOURS else group
    return per_person, group
