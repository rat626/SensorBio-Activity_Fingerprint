import Foundation

/// Every number the app's science uses, in one place.
///
/// These mirror `engine/config.py`. The full references, with what each paper
/// actually says, are in `engine/SOURCES.md` in the repository, and the same
/// list is shown in the app under Settings > Sources.
///
/// Each constant is marked either
///   PUBLISHED   the value is taken from the cited paper, or
///   ENGINEERING our own choice, with no published value behind it.
enum Science {

    // MARK: Time awake

    /// PUBLISHED. Van Dongen, Maislin, Mullington & Dinges 2003 (Sleep 26:117-126):
    /// "cumulative wakefulness in excess of a 15.84 h predicted performance lapses".
    static let criticalWakeHours = 15.84

    /// PUBLISHED. Same paper: the sleep needed to prevent cumulative deficits
    /// "would appear to be 8.16 h" (24 - 15.84). Default for Settings > Sleep need.
    static let sleepNeedHours = 8.16

    // MARK: HRV and heart rate against the person's own baseline

    /// PUBLISHED for HRV. Smallest worthwhile change = 0.5 x the person's own variation
    /// of Ln rMSSD (Le Meur et al. 2013, as reviewed in Buchheit 2014, Front Physiol 5:73).
    /// ENGINEERING for heart rate: the engine applies the same 0.5 SD to heart rate
    /// above what the clock and movement predict.
    static let smallestWorthwhileChangeSD = 0.5

    /// ENGINEERING. Usable waking hours a person needs before readings are compared
    /// with their own mean and SD (engine: MIN_OWN_HOURS).
    static let minOwnHours = 24

    /// ENGINEERING. Hours above this heart rate are left out of the baseline (engine: usable_mask).
    static let maxUsableHeartRate = 150.0

    // MARK: Three-process model of alertness
    // Akerstedt, Folkard & Portin 2004 (Aviat Space Environ Med 75(3 Suppl):A75-83) and the
    // default parameters listed in Ingre et al. 2014 (PLoS ONE 9:e108679).
    // Alertness = S + C + U on the model's own scale. All PUBLISHED.

    /// Upper asymptote of S (ha).
    static let tpmUpperAsymptote = 14.3
    /// Lower asymptote of S (la).
    static let tpmLowerAsymptote = 2.4
    /// Fall of S per hour awake.
    static let tpmWakeRate = 0.0353
    /// Recovery of S per hour asleep. Ingre et al. 2014: "g = log((ha - 14.0)/(ha - 7.96))/8 ≈ -0.3813".
    static let tpmSleepRate = 0.3813
    /// Below this, recovery speed is capped (the "brake"). Ingre et al. 2014: "bl = 12.2".
    static let tpmBreakpoint = 12.2
    /// Model default S at going to bed. Used once, at the first sleep the app knows of.
    static let tpmSAtSleepOnset = 7.96
    /// Amplitude of the 24 h rhythm C.
    static let tpmCAmplitude = 2.5
    /// Default clock hour of the peak of C.
    static let tpmAcrophase = 16.8
    /// Amplitude and mesor of the 12 h rhythm U (the afternoon dip).
    static let tpmUAmplitude = 0.5
    static let tpmUMesor = -0.5
    /// U is lowest 3 h before the peak of C.
    static let tpmULag = 3.0
    /// Predicted Karolinska Sleepiness Scale = 10.6 - 0.6 x alertness (Ingre et al. 2014).
    static let tpmKSSConstant = 10.6
    static let tpmKSSSlope = -0.6

    /// PUBLISHED. "Severe sleepiness (KSS >= 7)", Ingre et al. 2014.
    static let kssSevere = 7.0

    /// ENGINEERING (a display rescale). fatigue_risk = predicted KSS / 7; 1.0 or more is flagged.
    static let fatigueRiskThreshold = 1.0

    // MARK: Movement

    /// PUBLISHED. Tudor-Locke et al. 2018 (Br J Sports Med 52:776-788): 100 steps/min or more
    /// is the heuristic threshold for moderate intensity.
    static let moderateCadence = 100.0

    /// ENGINEERING. The data is hourly, so cadence is not visible. 1,000 is the count that
    /// 10 minutes at the moderate cadence produces. No published hourly-step threshold exists.
    static let activeStepsPerHour = 10 * moderateCadence

    /// PUBLISHED. ACSM position stand (Garber et al. 2011, Med Sci Sports Exerc 43:1334-59):
    /// moderate intensity is 40 to 59% of heart rate reserve.
    static let moderateHeartRateReserve = 0.40

    /// PUBLISHED. Tanaka, Monahan & Seals 2001 (J Am Coll Cardiol 37:153-6): HRmax = 208 - 0.7 x age.
    static let hrMaxIntercept = 208.0
    static let hrMaxPerYear = 0.7

    /// ENGINEERING. The export has no ages, so the engine assumes 25. The app lets the
    /// wearer set their real age in Settings; 25 is only the starting value.
    static let assumedAge = 25

    /// ENGINEERING. Resting heart rate is the median over hours asleep; with fewer asleep
    /// hours than this it is not taken from the person.
    static let minAsleepHoursForRest = 3

    // MARK: The app's own choices (all ENGINEERING, none published)

    /// How far ahead "what is likely next" looks (website: HORIZON_HOURS).
    static let horizonHours = 3
    /// A sleep of this many hours or more counts as a main sleep (website: sleepSummary).
    static let mainSleepHours = 3.0
    /// A live reading older than this is called out as old (website: 90 minutes).
    static let staleReadingMinutes = 90.0
    /// Used only when no sleep has been recorded and none is set in Settings.
    static let fallbackBedHour = 23.0
    static let fallbackWakeHour = 7.0

    /// HRmax for an age (Tanaka et al. 2001).
    static func hrMax(age: Int) -> Double { hrMaxIntercept - hrMaxPerYear * Double(age) }

    /// Heart rate at the lower edge of moderate intensity: resting + 40% of the reserve.
    static func moderateHeartRate(resting: Double, age: Int) -> Double {
        resting + moderateHeartRateReserve * (hrMax(age: age) - resting)
    }
}
