"""Constants for the state engine. Tune here, not in Tarun's pipeline files."""
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
PIPELINE_DIR = REPO_ROOT / "sensorbio-mapper"
DEFAULT_HOURLY = REPO_ROOT / "data" / "hourly.csv"
DEFAULT_OUT = REPO_ROOT / "web" / "public" / "data"
DEFAULT_CHART = REPO_ROOT / "engine" / "output" / "hrv_by_state.png"

TIMEZONE = "America/Chicago"

# The five features the map is built on. They are the ones a single live
# reading can supply, so the website can place a fresh reading without Python.
FEATURES = ["hr", "rmssd", "steps", "temp", "hours_awake"]

STATES = [
    {"key": "rested", "label": "Rested", "color": "#4c9f70"},
    {"key": "active", "label": "Active", "color": "#3b82c4"},
    {"key": "recovering", "label": "Recovering", "color": "#d9a441"},
    {"key": "fatigued", "label": "Fatigued", "color": "#c0504d"},
]
STATE_KEYS = [s["key"] for s in STATES]
ASLEEP = "asleep"

# Mapper. The lens (body clock circle), cover and per-person z-scoring are
# Tarun's. The clusterer is Ward linkage instead of DBSCAN: on this data DBSCAN
# merges each time-of-day cube into one blob, so circles were only "times of
# day". Ward splits a cube into the distinct body states inside it.
WARD_DISTANCE_THRESHOLD = 7.0
MIN_NODE_HOURS = 3          # smaller circles are dropped; their hours go to the nearest circle

# A person needs this many usable waking hours before they are scaled against
# their own history. Below it (the band wearer on day one) the group is used.
MIN_OWN_HOURS = 24

# State rules, applied to each circle's averages (z = within-person z-score).
ACTIVE_STEPS_Z = 0.75        # high steps ...
ACTIVE_STEPS_Z_ALONE = 1.25  # ... or very high steps whatever the heart rate
RECOVERING_POST_SHARE = 0.35  # share of the circle's hours that follow a workout
POST_WORKOUT_HOURS = 2       # "after a workout" = within this many hours
RECOVERING_HR_Z = 0.4        # or: heart rate raised ...
RECOVERING_RMSSD_Z = -0.3    # ... HRV low ...
RECOVERING_EXCESS_Z = 0.25   # ... and HR above what clock + movement predict, early in the day
FATIGUED_RMSSD_Z = -0.3      # low HRV
FATIGUED_EXCESS_Z = 0.25     # heart rate above what clock + movement predict
FATIGUED_HOURS_AWAKE = 10.0  # many hours awake (raw hours)

# Sleep-only baseline: what you would guess from sleep and wake times alone.
SLEEP_ONLY_AWAKE_LIMIT = 16.0   # awake this long -> fatigued
SLEEP_ONLY_SHORT_SLEEP = 5.0    # slept less than this ...
SLEEP_ONLY_SHORT_AWAKE = 10.0   # ... and awake this long -> fatigued

# Used only by the temporary export adapter until feed/ provides `workout`.
WORKOUT_STEPS_PER_HOUR = 2500
WORKOUT_HR = 130
