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

# ---------------------------------------------------------------------------
# State rules. Every physiological cut-off below comes from a published source;
# engine/SOURCES.md has the full references and says where no published value
# exists. z = within-person z-score (the person's own mean and SD).
# ---------------------------------------------------------------------------

# Time awake. Van Dongen et al. 2003 (Sleep 26:117-126): "cumulative wakefulness
# in excess of a 15.84 h predicted performance lapses", and the sleep needed to
# prevent cumulative deficits "would appear to be 8.16 h" (24 - 15.84).
# Consistent with Williamson & Feyer 2000: after 17-19 h without sleep,
# performance matched a blood alcohol level of 0.05%.
CRITICAL_WAKE_HOURS = 15.84
SLEEP_NEED_HOURS = 8.16

# HRV and heart rate. A change counts only beyond the smallest worthwhile
# change, taken as 0.5 x the person's own variation of Ln rMSSD (Le Meur et al.
# 2013, as reviewed in Buchheit 2014, Front Physiol 5:73). The same 0.5 SD
# convention is applied to heart rate above what clock + movement predict.
SWC_SD = 0.5

# Predicted alertness: the three-process model (Akerstedt & Folkard), default
# parameters as listed in Ingre et al. 2014 (PLoS ONE 9:e108679) and Akerstedt,
# Folkard & Portin 2004 (Aviat Space Environ Med 75(3 Suppl):A75-83).
# Alertness = S + C + U on the model's scale; KSS = 10.6 - 0.6 x alertness.
TPM_HA = 14.3                 # upper asymptote of S
TPM_LA = 2.4                  # lower asymptote of S
TPM_WAKE_RATE = 0.0353        # per hour, fall of S while awake
TPM_SLEEP_RATE = 0.3813       # per hour, recovery of S during sleep
TPM_BREAKPOINT = 12.2         # below this, recovery speed is capped (the "brake")
TPM_S_AT_SLEEP_ONSET = 7.96   # model default S at retiring; used once, at the first observed sleep
TPM_C_AMPLITUDE = 2.5
TPM_ACROPHASE = 16.8          # default clock hour of the peak of C
TPM_U_AMPLITUDE = 0.5
TPM_U_MESOR = -0.5
TPM_U_LAG = 3.0               # U is lowest 3 h before the acrophase of C
TPM_KSS_CONSTANT = 10.6
TPM_KSS_SLOPE = -0.6
KSS_SEVERE = 7.0              # "severe sleepiness (KSS>=7)", Ingre et al. 2014
FATIGUE_RISK_THRESHOLD = 1.0  # fatigue_risk = predicted KSS / 7; 1.0 or more is flagged

# Body clock: Tarun's circadian fit. body_clock = hours since the person's
# fitted HR low, clock_cos = cos(2*pi*body_clock/24). Used as the map lens and
# for the personal-phase variant of the alertness model (our adaptation).

# After exercise. Stanley, Peake & Buchheit 2013 (Sports Med 43:1259-77) use
# cardiac parasympathetic activity (HRV) as the marker of recovery status: it
# takes "up to 24 h following low-intensity exercise" to return, longer after
# harder sessions. So a strained circle that is not past the critical wake
# period is Recovering. The 24 h window is only used to report how many of
# those hours follow a detected workout; the export has no workout record.
RECOVERY_WINDOW_HOURS = 24

# Movement. Tudor-Locke et al. 2018 (Br J Sports Med 52:776-788): >=100
# steps/min is the heuristic threshold for moderate intensity. The table is
# hourly, so cadence is not visible; these are step counts that 10 and 30
# minutes at that cadence produce. No published hourly-step threshold exists.
MODERATE_CADENCE = 100
ACTIVE_STEPS_PER_HOUR = 10 * MODERATE_CADENCE

# Movement without steps (cycling, weights, rowing). ACSM classifies moderate
# intensity as 40-59% of heart rate reserve (Garber et al. 2011, Med Sci Sports
# Exerc 43:1334-59). Reserve = HRmax - resting HR, with HRmax = 208 - 0.7 x age
# (Tanaka et al. 2001, J Am Coll Cardiol 37:153-6).
# Two inputs are NOT in the data and are engineering fallbacks: the export has
# no ages, so ASSUMED_AGE stands in for everyone; and resting HR is taken as
# the person's median heart rate over hours asleep.
MODERATE_HRR = 0.40
HRMAX_INTERCEPT, HRMAX_PER_YEAR = 208.0, 0.7
ASSUMED_AGE = 25
HRMAX = HRMAX_INTERCEPT - HRMAX_PER_YEAR * ASSUMED_AGE
MIN_ASLEEP_HOURS_FOR_REST = 3   # below this, use the group's resting HR

# Used only by the temporary export adapter until feed/ provides `workout`.
WORKOUT_STEPS_PER_HOUR = 30 * MODERATE_CADENCE
