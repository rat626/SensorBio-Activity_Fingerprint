# Sources for the state rules

Every physiological cut-off in `engine/config.py` is listed here with the
published source it comes from, and what the source actually says. Where a
number is not from a paper, this file says so. Checked on 2026-12-05; the alertness model on 2026-12-06.

## Thresholds taken from published research

| Setting | Value | Used for | Source and what it says |
| --- | --- | --- | --- |
| `CRITICAL_WAKE_HOURS` | 15.84 h | Fatigued rule; sleep-only baseline | Van Dongen et al. 2003 [1]: "cumulative wakefulness in excess of a 15.84 h predicted performance lapses across all four experimental conditions". The authors give the estimate as 15.84 ± 0.73 h [2]. Williamson & Feyer 2000 [3] agree in size: after 17 to 19 hours without sleep, performance on some tests matched or was worse than at a blood alcohol level of 0.05%. |
| `SLEEP_NEED_HOURS` | 8.16 h | Sleep shortfall added to hours awake | Van Dongen et al. 2003 [1]: "the average value for human sleep need to prevent cumulative neurobehavioral deficits would appear to be 8.16 h" (24 − 15.84). The same paper found that 4 h or 6 h of sleep per night for 14 days gave significant cumulative deficits. |
| `SWC_SD` | 0.5 × own SD | "HRV low" and "heart rate high" | Buchheit 2014 [4] reviews the smallest worthwhile change for Ln rMSSD as a fraction of the person's own variation: 0.5 × CV (Le Meur et al. 2013) or 1 × CV (Plews et al. 2012, 2013). We use the 0.5 version on Ln rMSSD. |
| Recovering = strained | (uses `SWC_SD`) | Recovering rule | Stanley, Peake & Buchheit 2013 [5] use cardiac parasympathetic activity (HRV) as the marker of recovery status: it returns "up to 24 h following low-intensity exercise", 24 to 48 h after threshold-intensity and at least 48 h after high-intensity exercise. Michael et al. 2017 [6] likewise report slower HRV recovery after harder exercise, up to 48 h. |
| `RECOVERY_WINDOW_HOURS` | 24 h | Reporting only | Same source [5]. Used to count how many Recovering hours follow a detected workout. It is not part of any rule, because the export has no workout record. |
| Three-process model of alertness (`TPM_*`) | see the table below | `alertness`, `kss`, `fatigue_risk`; Fatigued rule | Åkerstedt, Folkard & Portin 2004 [12] and Ingre et al. 2014 [13]. Predicted alertness is the sum of a sleep-pressure process S, a 24 h body-clock process C and a 12 h process U. Borbély 1982 [8] is the two-process model it grew from. |
| `KSS_SEVERE` | KSS 7 | Flag on `fatigue_risk`; Fatigued rule | Ingre et al. 2014 [13] report "probabilities for severe sleepiness (KSS≥7)". Åkerstedt et al. 2004 [12] mark the matching level on the model's own scale: "7" is "a sleepiness threshold" and "indicates the level of risk". |
| `MODERATE_CADENCE` | 100 steps/min | Active rule; workout flag | Tudor-Locke et al. 2018 [7]: "≥100 steps/min is a consistent heuristic" for moderate intensity (3 METs) in adults. |
| `MODERATE_HRR` | 40% of heart rate reserve | Active rule (heart-rate route) | Garber et al. 2011 [9], the ACSM position stand: moderate intensity is 40 to 59% of heart rate reserve (equivalently 64 to 76% of maximum heart rate). Heart rate reserve = maximum heart rate − resting heart rate, so the moderate line for a person is resting + 0.40 × (maximum − resting). The ranges were read from a table that reproduces the position stand [10], because the original was not retrievable. |
| `HRMAX_INTERCEPT`, `HRMAX_PER_YEAR` | 208 − 0.7 × age | Maximum heart rate | Tanaka, Monahan & Seals 2001 [11]: a meta-analysis of 351 studies and a laboratory study of 514 adults both gave HRmax = 208 − 0.7 × age, and found the older 220 − age rule underestimates HRmax in older adults. |

## The alertness model, number by number

`engine/alertness.py` runs the three-process model along each person's real asleep and awake hours.

| Part | Formula | Values and where they were read |
| --- | --- | --- |
| S while awake | S = la + (S at waking − la) × e^(−0.0353 × hours awake) | la = 2.4 and rate 0.0353 per hour: both [12] and [13]. |
| S while asleep | S = ha − (ha − S at sleep onset) × e^(−0.3813 × hours asleep) | ha = 14.3: [12], [13]. Rate 0.381 in [12]; [13] gives how it is derived, "g = log((ha − 14.0)/(ha − 7.96))/8 ≈ −0.3813". |
| Brake on recovery | Below S = 12.2, S rises in a straight line at the speed the curve has at 12.2 | [13]: the first sleep function applies while "S' < bl = 12.2". [12] describes the same limit with a critical value of 12.5; we use the later paper's 12.2. |
| C | 2.5 × cos(2π × (clock hour − 16.8) / 24) | [13]: "a period of 24 h with a default circadian phase (p = 16.8), amplitude (Ca = 2.5) and mesor (Cm = 0)". Amplitude 2.5 also in [12]. |
| U | −0.5 + 0.5 × cos(2π × (clock hour − 16.8 − 3) / 12) | [13]: "a period of 12 h with amplitude (Ua = .5) and a mesor (Um = -.5)". [12]: added "to simulate the afternoon dip", "set 3 h before the acrophase of C". |
| Alertness | S + C + U | [12], [13]. In [12] the scale "ranges normally from 1–21"; 3 is extreme sleepiness, 14 high alertness, 7 the sleepiness threshold. |
| Predicted KSS | 10.6 − 0.6 × alertness, kept within 1 to 9 | [13]: "one constant (a = 10.6) and one coefficient (b = -.6)". The Karolinska Sleepiness Scale runs from 1 (very alert) to 9 (very sleepy). |
| `fatigue_risk` | predicted KSS / 7 | 1.0 or more means predicted KSS ≥ 7. This is only a rescale so existing screens keep working. |

## How the rules use them

Each circle is labelled from its averages, in this order.

1. **Active**: mean steps per hour ≥ 1,000, **or** mean heart rate at or above 40% of heart rate reserve (moderate intensity). The heart-rate route catches exercise without steps, such as cycling or weights.
2. **Fatigued**: strained, effective hours awake ≥ 15.84, and the circle's mean predicted KSS ≥ 7 (three-process model).
3. **Recovering**: strained, but not past the critical wake period, or past it while predicted KSS is below 7.
4. **Rested**: HRV at or above, and heart rate at or below, the person's own average.
5. Otherwise the circle takes the state of the nearest rule-labelled circle (`labelled_by: "nearest"` in map.json).

*Strained* means Ln rMSSD at least 0.5 SD below the person's own average **and** heart rate at least 0.5 SD above what the circadian fit and step count predict.

*Effective hours awake* = hours since waking + max(0, 8.16 − hours slept last night). This is Van Dongen's "excess wakefulness" counted over one night: wakefulness is in excess once this sum passes 15.84 h.

*Body clock* = hours since the person's fitted heart-rate low. `clock_cos` = cos(2π · body clock / 24): +1 at the low, −1 at the daytime peak.

*Heart rate reserve used* = (heart rate − resting) / (maximum − resting), with maximum = 208 − 0.7 × age and resting = the person's median heart rate over their asleep hours. A single waking hour whose own heart rate is at or above the 40% line is placed on the nearest Active circle, even if its steps are low. `people.json` gives each person's `hr_rest` and `hr_moderate` (the heart rate at the 40% line); `map.json` gives a group `hr_moderate` for someone with no history.

Active is checked first, so an hour at moderate-intensity heart rate is Active whatever the time of day. The strained test is relative (0.5 SD above the person's prediction) and sits far below the 40% line, so ordinary stress or late-night strain does not reach Active by heart rate: it would need the whole hour's average at exercise level.

Each waking hour carries `alertness`, `kss` and `fatigue_risk` from the three-process model, and `kss_personal` (see the personal-phase note below). The Fatigued rule uses the model only through the circle's mean `kss`.

The sleep-only baseline deliberately has no body-clock term and does not use the alertness model, so it stays the comparison. It uses only effective hours awake: fatigued when effective hours awake ≥ 15.84, otherwise rested.

## Where there is no published number

These are stated so nobody mistakes them for findings.

- **1,000 steps per hour for Active, 3,000 for a workout.** The published threshold is a cadence (100 steps/min). The table is hourly, so cadence is not visible. 1,000 and 3,000 are the counts that 10 and 30 minutes at that cadence produce. No published hourly-step threshold was found.
- **Age is assumed to be 25.** The export has no ages, and the Tanaka formula needs one. 25 gives a maximum of 190.5 bpm for everyone. For a 45-year-old the true line would be about 6 bpm lower, so the heart-rate route is slightly strict for older wearers. Set `ASSUMED_AGE` if ages become available.
- **Resting heart rate is the median over asleep hours.** The ACSM method uses a seated resting measurement. Sleeping heart rate is usually a few beats lower, which lowers the 40% line slightly. A person with fewer than 3 asleep hours takes the group median.
- **The hour average is compared with the 40% line.** The source defines intensity for the minutes of exercise. An hourly mean dilutes a short session, so a 20-minute workout inside a quiet hour is still missed. Only hours whose average reaches moderate intensity count. The reverse error is also possible: heart rate can be raised for an hour by heat, illness or stimulants without exercise.
- **0.5 SD for heart rate.** The source [4] gives 0.5 × CV for HRV. Applying the same fraction to heart rate above prediction is our extension. Buchheit also notes there is "currently no evidence that changes greater than any fraction of the CV would actually be meaningful in practice".
- **The model's equations were read from text, not from the typeset formulas.** In [13] the equations are images, and in the copy of [12] we could read, the symbols were damaged. Every number above appears in the papers' sentences, quoted where possible. The form of U (lowest at 16.8 − 3 = 13.8 h, repeating every 12 h) is rebuilt from the sentences quoted above. A recalled constant of 10.9 for the KSS formula could not be found in either paper, so 10.6 from [13] is used.
- **Starting value of S.** S needs a starting point. Hours before a person's first recorded sleep are left unscored (29 of 618 waking hours on the Dec 5 snapshot). At that first sleep onset S starts at 7.96, the model's default value at bedtime. The effect of this fades over the first night or two.
- **Hourly steps.** Sleep and wake are taken from the hourly asleep flag, and each waking hour is scored at its midpoint.
- **No sleep inertia.** The model's wake-up process W is left out. [12] excludes it, and [13] found it made the fit worse.
- **Default parameters, not fitted to us.** [13] found that on airline crew the best-fitting values differed from the defaults (KSS = 9.68 − 0.46 × alertness, and a phase near 15 h). We have no sleepiness ratings to fit, so we use the published defaults. The predictions are a group-average model, not a measurement of any one person.
- **`kss_personal` is our adaptation.** It moves the peak of C from 16.8 h to 12 hours after the person's fitted heart-rate low. [12] treats the phase as adjustable by person, but tying it to a heart-rate fit is ours and untested. It is exported next to the default-phase `kss` and sets no state and no flag.
- **Combining three conditions for Fatigued** (strained, past 15.84 h, predicted KSS ≥ 7) is our rule. Each part is published; the combination is not.
- **The body clock is a proxy.** φ is the low point of a cosine fitted to heart rate. The laboratory markers of circadian phase are core body temperature and melatonin. A single cosine also ignores the evening "second wind" and the post-lunch dip.
- **Recovering does not require a workout.** The sources describe low HRV with raised heart rate as incomplete recovery after exercise. The same pattern also appears with stress, illness, caffeine or alcohol, and the export has no workout record, so a Recovering hour means "the body is under load", not "this person exercised".
- **Hourly daytime HRV.** The sources measure HRV under standard conditions (on waking or during sleep). Buchheit [4] warns that within-person variation from readings at irregular times "is questionable and likely misleading". Our hourly waking values are noisier than that, and each person's baseline here rests on about five days.
- **Clustering settings** (Ward threshold, minimum circle size, 24 usable hours before a person is scaled against their own data) are engineering choices and carry no physiological claim.
- The states are not a validated fatigue measure. Nothing here was checked against a performance test.

## References

1. Van Dongen HPA, Maislin G, Mullington JM, Dinges DF. The cumulative cost of additional wakefulness: dose-response effects on neurobehavioral functions and sleep physiology from chronic sleep restriction and total sleep deprivation. *Sleep*. 2003;26(2):117-126. https://pubmed.ncbi.nlm.nih.gov/12683469/ (full text: https://www.med.upenn.edu/uep/assets/user-content/documents/VanDongen2003CumulativeCost.pdf)
2. Van Dongen HPA, Dinges DF. Response: Sleep debt and cumulative excess wakefulness. *Sleep*. 2003;26(3):249. https://www.med.upenn.edu/uep/assets/user-content/documents/Van_Dongen_Dinges_Sleep_26_3_2003.pdf
3. Williamson AM, Feyer A-M. Moderate sleep deprivation produces impairments in cognitive and motor performance equivalent to legally prescribed levels of alcohol intoxication. *Occup Environ Med*. 2000;57(10):649-655. https://pmc.ncbi.nlm.nih.gov/articles/PMC1739867
4. Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? *Front Physiol*. 2014;5:73. https://pmc.ncbi.nlm.nih.gov/articles/PMC3936188
5. Stanley J, Peake JM, Buchheit M. Cardiac parasympathetic reactivation following exercise: implications for training prescription. *Sports Med*. 2013;43(12):1259-1277. https://pubmed.ncbi.nlm.nih.gov/23912805
6. Michael S, Graham KS, Davis GM. Cardiac autonomic responses during exercise and post-exercise recovery using heart rate variability and systolic time intervals: a review. *Front Physiol*. 2017;8:301. https://pmc.ncbi.nlm.nih.gov/articles/PMC5447093
7. Tudor-Locke C, Han H, Aguiar EJ, et al. How fast is fast enough? Walking cadence (steps/min) as a practical estimate of intensity in adults: a narrative review. *Br J Sports Med*. 2018;52(12):776-788. https://pmc.ncbi.nlm.nih.gov/articles/PMC6029645
8. Borbély AA. A two process model of sleep regulation. *Hum Neurobiol*. 1982;1(3):195-204. PMID 7185792. Reviewed by the author in: Borbély A. The two-process model of sleep regulation: beginnings and outlook. *J Sleep Res*. 2022. https://pmc.ncbi.nlm.nih.gov/articles/PMC9540767
9. Garber CE, Blissmer B, Deschenes MR, et al. Quantity and quality of exercise for developing and maintaining cardiorespiratory, musculoskeletal, and neuromotor fitness in apparently healthy adults: guidance for prescribing exercise (ACSM position stand). *Med Sci Sports Exerc*. 2011;43(7):1334-1359. https://pubmed.ncbi.nlm.nih.gov/21694556/
10. Table reproducing the ACSM intensity classification from [9]: https://pmc.ncbi.nlm.nih.gov/articles/PMC9830234/table/table2-15598276211052277
11. Tanaka H, Monahan KD, Seals DR. Age-predicted maximal heart rate revisited. *J Am Coll Cardiol*. 2001;37(1):153-156. https://pubmed.ncbi.nlm.nih.gov/11153730/
12. Åkerstedt T, Folkard S, Portin C. Predictions from the three-process model of alertness. *Aviat Space Environ Med*. 2004;75(3 Suppl):A75-A83. Copy read: https://cdn.craft.cloud/ca2895c5-8327-4824-8f06-e3438db1d6b7/assets/1.-Three-Process-Model-of-Alertness-Akerstedt-Folkard-Portin-2004.pdf
13. Ingre M, Van Leeuwen W, Klemets T, Ullvetter C, Hough S, Kecklund G, Karlsson D, Åkerstedt T. Validating and extending the three process model of alertness in airline operations. *PLoS ONE*. 2014;9(10):e108679. https://pmc.ncbi.nlm.nih.gov/articles/PMC4203690

Not used: Dawson & Reid 1997 (*Nature* 388:235) is the usual citation for "17 hours awake equals 0.05% blood alcohol", but the figure could not be confirmed from the text available to us, so Williamson & Feyer [3] is cited instead.

# Sources for the body signals (`engine/signals.py`)

Checked on 2026-12-06. These are "worth checking" cards, not diagnoses. Each card is a fixed rule; no model decides anything. Every number below is either quoted from a source or listed under "our choices".

## What the published work says about each metric

| Metric | Published normal range | Published evidence for alerts | Used here |
| --- | --- | --- | --- |
| Resting heart rate | 60 to 100 bpm for adults; very fit people may be near 40 [S4]. Across 92,457 wearable users the mean daily value was 65 bpm, individual averages ranged from 40 to 109, and a person's own value moved by a median of 3 bpm from week to week [S5]. | "More than 100 beats per minute" at rest is too fast [S3]; talk with a professional if "regularly above 100" [S4]. | `rest_hr_high` |
| Sleeping heart rate against own baseline | No population range is useful: [S5] shows people differ by tens of bpm but each person is stable. | NightSignal [S1]: baseline = median of nightly averages for all nights so far; a red alert when two consecutive nights are at least 4 bpm above it. Alerts came at or before symptoms in 67 of 84 COVID-19 cases (80%), a median of 3 days early; 87.7% of nights without illness raised no alert. Stress, intense exercise and alcohol were the commonest other causes. | `night_hr_up` |
| Sleep length | Adults "should sleep 7 or more hours per night on a regular basis" [S2]. | The same consensus links regularly sleeping less to adverse health outcomes, impaired performance, more errors and greater risk of accidents, and says people concerned about their sleep "should consult their healthcare provider". | `sleep_short` |
| Beat-to-beat irregularity | No "normal range": breathing makes a healthy pulse vary. | Lee et al. [S6]: 64-beat pulse segments, RMSSD ÷ mean interval above 0.115 as one of three tests (with Shannon entropy and sample entropy) in their combined phone-camera analysis. Apple Heart Study [S7]: 0.52% of 419,297 people were notified (0.16% of those aged 22 to 40); 34% of notified people who wore an ECG patch had atrial fibrillation; one irregular reading alone was right 71% of the time. | `rhythm_uneven` (export only) |
| Heart rate variability | Varies widely by age and person; no cut-off. | Natarajan et al. [S8]: "Respiration rate and heart rate are typically elevated by illness, while HRV is decreased"; the paper gives no fixed thresholds, and its classifier caught 43.7% of cases at 95% specificity. | Context line only |
| Breathing rate | Not available from this band. | [S8] found it the strongest single sign. | Not possible |
| Skin temperature | Depends on room and band fit. | Smarr et al. [S9]: 38 of 50 people had fever-like days before symptoms, but the authors say "no attempt was made to optimize these thresholds" and the sensor is not calibrated. | Not used |

## The rules

| Card | Rule | Number from the source | Minimum data |
| --- | --- | --- | --- |
| `night_hr_up` | Sleeping heart rate ≥ 4 bpm above own baseline on 2 nights in a row | 4 bpm, 2 consecutive nights, median baseline [S1] | 7 nights |
| `sleep_short` | Under 7 h on more than half of the last 7 recorded days | 7 h [S2] | 3 recorded days |
| `rest_hr_high` | Night average above 100 bpm, or 2 waking hours in a row above 100 with under 100 steps each, leaving out Active and workout hours and the hour after | 100 bpm [S3][S4] | 1 night or 2 hours |
| `rhythm_uneven` | RMSSD ÷ mean interval above 0.115 in more than half of a day's 64-beat runs | 64 beats, 0.115 [S6] | 5 unbroken runs in a day |

## Our choices (no published value)

- `BASELINE_MIN_NIGHTS = 7`. [S1] reports the baseline settles "after seven nights" for over 80% of people but sets no minimum. We refuse to raise the card earlier.
- Night value = mean of the hourly heart rates of asleep hours. [S1] uses zero-step minutes from midnight to 7 AM. Asleep hours from 12:00 to 18:00 are treated as naps and left out.
- "Regular" short sleep = more than half of the last 7 recorded days, with at least 3. [S2] gives no count. Sleep per day is the time from sleep onset to waking, summed over sessions ending that day. This includes brief awakenings, so it errs towards silence.
- "At rest" while awake = under 100 steps in the hour; 2 hours in a row; the card stays up for 24 hours of data. None of these has a published value. The hourly data has no movement signal other than steps, so exercise without steps (weights, cycling, rowing) can be counted as rest; the card says so and tells the person to ignore it if they were exercising. Hours the engine labels Active (1,000+ steps or heart rate at 40% of reserve) or a workout, and the hour after one, are left out (added Dec 6 after saatvik's feedback; the 100 bpm line was not changed). Effect on the snapshot: none, the same two events remain (E raised now, D earlier).
- Beat timing: only one of the three tests in [S6] is run, because the other two could not be confirmed in enough detail to reproduce. At least 5 runs in a day and more than half above the line are ours ([S7] only says that needing several irregular readings improves accuracy). Runs are split wherever a beat does not start within 0.05 s of where the last one ended.
- Own normal ranges: 5th to 95th percentile, 24 hours per state before a range is shown, held-out days need 3 hours in the state.

## Exercise without steps, and the one-tap dismissal

Someone lifting weights, cycling or rowing has a high heart rate with few steps. Before a waking hour above 100 bpm counts towards `rest_hr_high`, the engine decides whether it was probably exercise (`hours_checked[]` in `signals.json`, with `exercise_likely`, `basis` and a plain `reason`):

1. The hour is already labelled Active or a workout: exercise.
2. It is the hour after one: exercise (ours).
3. Where raw beats exist, heart rate per minute (median, minutes with 10+ beats) reached the person's moderate-exercise line in at least 2 recorded minutes: exercise. The line is 40% of heart rate reserve, the published definition of moderate intensity (Garber et al. 2011 [9]); "2 recorded minutes" and "10 beats" are ours.
4. Otherwise the hour counts, and the card says what was seen ("almost no steps and a steady high heart rate, 104 to 114 bpm over 7 recorded minutes").

What this cannot do, checked on the export: `active_seconds` and step calories in the activity files are zero whenever steps are zero, so there is no movement signal other than steps. The band records beats for only about 4 to 12 minutes of each hour, so the shape of heart rate through a set-and-rest session cannot be seen and a workout can be missed. The REST API has a per-minute movement series (`activity-normalized`), but it is unitless with no published cut-off and is not in the export, so it is not used. Sleep remains the only near-certain rest.

Result on the snapshot: 8 waking hours were above 100 bpm with under 100 steps. 3 were read as exercise (all the hour after an Active hour) and 5 counted. The same two events remain (E raised now, D earlier); in those hours heart rate never reached the moderate-exercise line. The 100 bpm line was not changed.

Because the check can still be wrong, a raised card carries a `flag_key` and its rule a `dismiss` label ("This was exercise"). The apps remember dismissed keys on the device or account; nothing is written to the repository or logs. `sleep_short` has no dismissal: it is a count of nights.

## What cannot be done with this data, and what happened on the 8 participants

Snapshot: 8 participants, Nov 30 to Dec 5 noon, 5 to 6 nights each.

| Card | Result |
| --- | --- |
| `night_hr_up` | 0 of 8. Everyone is still "collecting" (5 or 6 of 7 nights). Ignoring the 7-night minimum would also have raised nothing. |
| `sleep_short` | 5 of 8 raised now (C, D, F, G, H). 29 of 46 recorded days were under 7 h. |
| `rest_hr_high` | 1 of 8 raised now (E: 2 still hours averaging 104.5 bpm on Dec 4). One earlier time for D (3 hours, 105.5 bpm, Dec 1). No night averaged above 100. |
| `rhythm_uneven` | 0 of 8. Only 3 people (D, E, G) had enough unbroken 64-beat runs to check on any day (224 runs between them, none above the line). 5 people could not be checked. |

- **Beat timing is close to unusable.** The band stores beats in bursts: the median unbroken run is 1 to 3 beats and the longest in six days is under 60 seconds. Published screens need 64 beats [S6], 1 minute [S7] or 2 minutes. The runs that are long enough are likely the calmest moments, so a quiet card is not reassurance. Raw beats are not in the REST API at all.
- **Breathing pauses in sleep: not possible.** There is no blood oxygen, airflow or breathing rate in the export or the API.
- **Skin temperature: no card.** Export only, uncalibrated, and the only published threshold is described by its own authors as unoptimised.
- **Low heart rate: no card.** Sleeping rates in the 40s and 50s are normal in fit people [S4]; no published cut-off fits sleep.
- **Hourly heart rate is thin during movement** (see feed/README.md), so the waking part of `rest_hr_high` uses only still hours.

## Own normal ranges ("pattern recognition")

States are the engine's fixed rules above, not clusters found by a model: this data has no natural clusters (see engine/README.md) and nobody recorded what state people were really in, so no accuracy can be measured. For each person and state with at least 24 hours, `signals.json` gives the 5th, 50th and 95th percentile of heart rate and HRV. Check: leave one day out, learn the range on the other days, count the held-out hours inside it. Result on the snapshot: 500 of 593 held-out hours (84%) fell inside, against 90% if the range were perfectly steady. That is a consistency figure, not accuracy. All 8 people have Asleep and Rested ranges; 2 also have Recovering; nobody has 24 Active or Fatigued hours yet.

## Body-signal references

- [S1] Alavi A, Bogu GK, Wang M, et al. Real-time alerting system for COVID-19 and other stress events using wearable data. *Nature Medicine* 2022;28:175-184. https://pmc.ncbi.nlm.nih.gov/articles/PMC8799466
- [S2] Watson NF, Badr MS, Belenky G, et al. Recommended amount of sleep for a healthy adult: a joint consensus statement of the American Academy of Sleep Medicine and Sleep Research Society. *Sleep* 2015;38(6):843-844. https://pmc.ncbi.nlm.nih.gov/articles/PMC4434546/
- [S3] American Heart Association. Tachycardia: Fast Heart Rate (last reviewed Sep 24, 2024). https://www.heart.org/en/health-topics/arrhythmia/about-arrhythmia/tachycardia--fast-heart-rate
- [S4] Mayo Clinic. Heart rate: What's normal? https://www.mayoclinic.org/healthy-lifestyle/fitness/expert-answers/heart-rate/faq-20057979
- [S5] Quer G, Gouda P, Galarnyk M, Topol EJ, Steinhubl SR. Inter- and intraindividual variability in daily resting heart rate and its associations with age, sex, sleep, BMI, and time of year. *PLoS ONE* 2020;15(2):e0227709. https://pmc.ncbi.nlm.nih.gov/articles/PMC7001906
- [S6] Lee J, Reyes BA, McManus DD, Mathias O, Chon KH. Atrial fibrillation detection using an iPhone 4S. *IEEE Trans Biomed Eng* 2013;60(1):203-206. https://biosignal.uconn.edu/wp-content/uploads/sites/2503/2018/09/07_Lee_2013_TBME.pdf
- [S7] Perez MV, Mahaffey KW, Hedlin H, et al. Large-scale assessment of a smartwatch to identify atrial fibrillation. *N Engl J Med* 2019;381(20):1909-1917. https://pmc.ncbi.nlm.nih.gov/articles/PMC8112605
- [S8] Natarajan A, Su H-W, Heneghan C. Assessment of physiological signs associated with COVID-19 measured using wearable devices. *npj Digital Medicine* 2020;3:156. https://pmc.ncbi.nlm.nih.gov/articles/PMC7705652
- [S9] Smarr BL, Aschbacher K, Fisher SM, et al. Feasibility of continuous fever monitoring using wearable devices. *Scientific Reports* 2020;10:21640. https://pmc.ncbi.nlm.nih.gov/articles/PMC7736301

Read from abstracts or page text rather than the full paper: [S6] (thresholds and segment length from the paper text; its results table was not readable) and [S7]. The 87.7% figure in [S1] is night-level, as reported.

## Self-rated sleepiness and the numbers behind a Fatigued label

- **Self-rating.** `signals.json` → `self_rating` defines a one-tap question on the Karolinska Sleepiness Scale (Åkerstedt T, Gillberg M. Subjective and objective sleepiness in the active individual. *Int J Neurosci* 1990;52:29-37; the nine labels were read from a table reproducing the scale, https://pmc.ncbi.nlm.nih.gov/articles/PMC8914892/table/sensors-22-02069-t001). It is the same 1 to 9 scale the three-process model predicts, so a rating can sit beside the predicted value for that hour. `engine.signals.compare_ratings` is the arithmetic the apps show: mean of felt minus predicted, mean gap, and how many ratings were within 1 point. Showing a summary only after 5 pairs, and "within 1 point", are ours. This is a first check on a person's own handful of ratings, not a validation. Ratings stay on the device or account and never enter the repository.
- **Why a reading can be Fatigued under 15.84 hours.** A state belongs to the circle a reading lands on, not to the reading. Timeline rows and `now.json` now carry the reading's own `hours_awake`, `sleep_hours` and `effective_awake` (hours awake + shortfall against 8.16 h). On the snapshot, 2 of the 7 Fatigued hours that have these numbers are under the line themselves (15.0 and 13.7 effective hours; the lowest has 11.5 hours awake), because their heart rate, HRV and steps put them nearest the Fatigued circle, whose members average 16.0 hours awake. Screens should show the reading's own number and say so when it is under 15.84, as they already do for predicted sleepiness.

## A first check of the sleepiness prediction against recorded sleep

Question: does the band record sleep near the time the model first predicts severe sleepiness?

Method (`engine.signals.onset_check`, written to `signals.json` → `onset_check`): for every stretch awake that ends in recorded sleep, the three-process model is run forward from the wake-up time as if the person stayed awake, and the first hour with predicted KSS of 7 or more is compared with the hour sleep was recorded. "Close" is within 2 hours (ours). A sleep starting between 20:00 and 08:00 counts as a night, others as naps (ours).

Leakage: none found. The prediction uses the wake-up time and the sleep before it, never the sleep onset being tested. The first observed sleep starts S at the model default.

Result on the snapshot (8 people, Nov 30 to Dec 5): **on 26 of 39 recorded nights (67%) sleep was recorded within 2 hours of the first predicted KSS 7**; the median person fell asleep 1 hour after it. A plain rule of 15.84 hours after waking manages 21 of 39. With 3 naps included the model is close on 26 of 42. By person it is uneven: A, C, E and G were close on every night, B on 4 of 5, H on 3 of 5, and D and F on none of 5 (both stayed up 3 to 6 hours past the prediction).

What this is not: a validation. When someone falls asleep is partly a choice, people sleep at night anyway, and the model's body-clock term also points at night, so some agreement is expected by construction. Times are whole hours. Nobody's sleepiness was measured.

## "Possibly asleep" for a live reading

The band reports a sleep session only after it ends, so a live reading taken during sleep still counts hours awake (a reading at 5:41 AM showed Rested at 19 hours awake, heart rate 62, 0 steps). Rule (`signals.json` → `possibly_asleep`, all three conditions ours): 0 steps in the hour, heart rate at or below the top of the person's own sleeping range (95th percentile of their asleep hours; the sample group's 83.7 bpm for someone with under 24 asleep hours), at a clock hour when they (or the group: 3 to 9 AM) are usually asleep. No published sleeping heart rate range was found that could be used, so none is claimed. On the snapshot 8 of 618 hours recorded as awake would be shown as possibly asleep, and 226 of 296 asleep hours meet the rule (same data the ranges came from, so that figure is optimistic). The label replaces the waking state on screen; hours awake and predicted sleepiness for that reading should be shown as unreliable.
