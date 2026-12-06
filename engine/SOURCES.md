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
