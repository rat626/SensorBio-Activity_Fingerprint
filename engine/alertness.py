"""Three-process model of alertness (Akerstedt & Folkard), with the default
parameters listed in Ingre et al. 2014 (PLoS ONE 9:e108679). Sources and what
could not be confirmed: engine/SOURCES.md.

Alertness = S + C + U on the model's own scale (about 1 to 21).
  S  sleep pressure: falls while awake, recovers during sleep.
  C  24 h body-clock rhythm.
  U  12 h rhythm that gives the afternoon dip.
Predicted Karolinska Sleepiness Scale (KSS, 1 to 9) = 10.6 - 0.6 x alertness.
"""
import math

import numpy as np

from . import config as C


def s_awake(s, hours):
    """S after `hours` awake: exponential fall toward the lower asymptote."""
    return C.TPM_LA + (s - C.TPM_LA) * math.exp(-C.TPM_WAKE_RATE * hours)


def s_asleep(s, hours):
    """S after `hours` asleep. Below the breakpoint, recovery is a straight
    line at the speed the exponential has at the breakpoint (the "brake");
    above it, S rises exponentially toward the upper asymptote."""
    if s < C.TPM_BREAKPOINT:
        speed = C.TPM_SLEEP_RATE * (C.TPM_HA - C.TPM_BREAKPOINT)
        to_break = (C.TPM_BREAKPOINT - s) / speed
        if hours <= to_break:
            return s + speed * hours
        s, hours = C.TPM_BREAKPOINT, hours - to_break
    return C.TPM_HA - (C.TPM_HA - s) * math.exp(-C.TPM_SLEEP_RATE * hours)


def process_c(clock_hour, acrophase=None):
    """24 h rhythm, highest at the acrophase (16.8 h by default)."""
    p = C.TPM_ACROPHASE if acrophase is None else acrophase
    return C.TPM_C_AMPLITUDE * math.cos(2 * math.pi * (clock_hour - p) / 24)


def process_u(clock_hour, acrophase=None):
    """12 h rhythm, lowest 3 h before the acrophase of C (the afternoon dip)."""
    p = C.TPM_ACROPHASE if acrophase is None else acrophase
    return C.TPM_U_MESOR + C.TPM_U_AMPLITUDE * math.cos(
        2 * math.pi * (clock_hour - p - C.TPM_U_LAG) / 12
    )


def alertness(s, clock_hour, acrophase=None):
    return s + process_c(clock_hour, acrophase) + process_u(clock_hour, acrophase)


def kss(alertness_score):
    """Predicted Karolinska Sleepiness Scale, kept within its 1 to 9 range."""
    value = C.TPM_KSS_CONSTANT + C.TPM_KSS_SLOPE * alertness_score
    return min(9.0, max(1.0, value))


def fatigue_risk(kss_value):
    """Predicted KSS as a share of the severe-sleepiness line (KSS 7), so 1.0
    or more means the model predicts severe sleepiness. A display rescale."""
    return kss_value / C.KSS_SEVERE


def add_alertness(df, fits=None):
    """Run the model along each person's hours. Adds tpm_s, alertness, kss, and
    alertness_personal / kss_personal (acrophase moved to 12 h after the
    person's fitted heart-rate low: our adaptation). Hours before a person's
    first observed sleep are left empty, because S has no known starting value
    until then; at that first sleep onset S starts from the model default."""
    df = df.sort_values(["person", "timestamp"]).copy()
    columns = {name: np.full(len(df), np.nan) for name in
               ("tpm_s", "alertness", "kss", "alertness_personal", "kss_personal")}
    position = 0
    for person, rows in df.groupby("person", sort=False):
        own_phase = None
        if fits is not None and person in fits.index:
            own_phase = (float(fits.loc[person, "phi"]) + 12.0) % 24
        s = None
        for asleep, hour in zip(rows["asleep"].to_numpy(), rows["hour"].to_numpy()):
            if s is None and asleep:
                s = C.TPM_S_AT_SLEEP_ONSET
            if s is not None:
                step = s_asleep if asleep else s_awake
                middle = step(s, 0.5)
                columns["tpm_s"][position] = middle
                if not asleep:
                    clock = hour + 0.5
                    a = alertness(middle, clock)
                    columns["alertness"][position] = a
                    columns["kss"][position] = kss(a)
                    if own_phase is not None:
                        a_own = alertness(middle, clock, own_phase)
                        columns["alertness_personal"][position] = a_own
                        columns["kss_personal"][position] = kss(a_own)
                s = step(s, 1.0)
            position += 1
    for name, values in columns.items():
        df[name] = values
    return df
