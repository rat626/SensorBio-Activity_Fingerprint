import Foundation

/// One hour of raw band data, before any state is worked out.
struct HourlyRecord: Equatable {
    /// Start of the hour.
    var start: Date
    /// Mean heart rate in the hour, bpm.
    var hr: Double?
    /// Mean rMSSD in the hour, ms (readings of 0 are left out before averaging).
    var rmssd: Double?
    var steps: Double?
    var asleep: Bool
}

/// One hour with its state and the numbers behind it. Used by every screen.
struct HourRow: Identifiable, Equatable {
    var start: Date
    var state: BodyState
    var hr: Double?
    var rmssd: Double?
    var steps: Double?
    /// Predicted Karolinska Sleepiness Scale (1 to 9) at the middle of the hour.
    var kss: Double?
    var alertness: Double?
    var hoursAwake: Double?
    /// The reading's own values from the state engine, when the feed sends them.
    var sleepHours: Double?
    var effectiveAwake: Double?
    /// How the state was decided, for the "why" line.
    var basis: StateBasis = .engine
    var id: Date { start }
    var fatigueRisk: Double? { kss.map { ThreeProcess.fatigueRisk(kss: $0) } }
}

enum StateBasis: String, Equatable {
    /// Labelled by the state engine (the website's data).
    case engine
    /// The phone applied the published rules against the wearer's own baseline.
    case rules
    /// Not enough history for a personal baseline: movement rules, then sleep timing only.
    case sleepOnly
    /// The band or feed said asleep.
    case asleep
}

/// The wearer's own averages, worked out on the phone from whatever history is available.
struct Baseline: Equatable {
    /// Usable waking hours behind the numbers.
    var usableHours: Int
    var lnRmssdMean: Double
    var lnRmssdSD: Double
    var hrMean: Double
    var hrSD: Double
    /// Heart rate predicted from clock time and steps: baseline - amp*cos(2π(t - phi)/24) + d*steps.
    var fit: CircadianFit
    var excessMean: Double
    var excessSD: Double
}

/// The engine's circadian fit of heart rate (sensorbio-mapper/circadian.py):
/// HR = baseline - amp * cos(2π(t - phi) / 24) + d * steps.
struct CircadianFit: Equatable {
    var baseline: Double
    var amp: Double
    /// Clock hour of the daily heart-rate low.
    var phi: Double
    var d: Double

    func predict(clockHour t: Double, steps: Double) -> Double {
        baseline - amp * cos(2 * .pi * (t - phi) / 24) + d * steps
    }

    /// Least squares on [1, cos, sin, steps]. The model is linear in those terms, so this
    /// gives the same curve as the engine's fit whenever the engine's bounds are not hit.
    static func fit(clockHours: [Double], steps: [Double], hr: [Double]) -> CircadianFit? {
        let n = hr.count
        guard n >= 8, clockHours.count == n, steps.count == n else { return nil }
        var ata = Array(repeating: Array(repeating: 0.0, count: 4), count: 4)
        var atb = Array(repeating: 0.0, count: 4)
        for i in 0..<n {
            let w = 2 * Double.pi * clockHours[i] / 24
            let x = [1.0, cos(w), sin(w), steps[i]]
            for r in 0..<4 {
                atb[r] += x[r] * hr[i]
                for c in 0..<4 { ata[r][c] += x[r] * x[c] }
            }
        }
        // A touch of ridge on the steps term keeps the system solvable when steps are all 0.
        ata[3][3] += 1e-9
        guard let beta = solve(ata, atb) else { return nil }
        // HR = b0 + b1 cos(wt) + b2 sin(wt) + d steps, and -amp cos(w(t - phi)) = -amp cos(w phi) cos(wt) - amp sin(w phi) sin(wt)
        let amp = (beta[1] * beta[1] + beta[2] * beta[2]).squareRoot()
        var phi = atan2(-beta[2], -beta[1]) / (2 * .pi) * 24
        if phi < 0 { phi += 24 }
        return CircadianFit(baseline: beta[0], amp: amp, phi: phi, d: beta[3])
    }

    /// Gaussian elimination with partial pivoting.
    private static func solve(_ a: [[Double]], _ b: [Double]) -> [Double]? {
        var a = a, b = b
        let n = b.count
        for col in 0..<n {
            var pivot = col
            for r in col + 1..<n where abs(a[r][col]) > abs(a[pivot][col]) { pivot = r }
            guard abs(a[pivot][col]) > 1e-12 else { return nil }
            a.swapAt(col, pivot)
            b.swapAt(col, pivot)
            for r in col + 1..<n {
                let f = a[r][col] / a[col][col]
                for c in col..<n { a[r][c] -= f * a[col][c] }
                b[r] -= f * b[col]
            }
        }
        var x = Array(repeating: 0.0, count: n)
        for r in stride(from: n - 1, through: 0, by: -1) {
            var sum = b[r]
            for c in r + 1..<n { sum -= a[r][c] * x[c] }
            x[r] = sum / a[r][r]
        }
        return x
    }
}

/// Turns raw hourly band data into states on the phone, following the engine:
/// engine/table.py for the derived columns, engine/alertness.py for the sleepiness
/// model, engine/labels.py for the rules.
///
/// Differences from the engine, shown in the app under Settings > Sources:
///  - the rules are applied to single hours, not to circles of similar hours on the map;
///  - skin temperature is not needed for an hour to count as usable (the API reading has none);
///  - an hour no rule covers is shown as "No clear state" instead of taking a neighbour's.
enum Pipeline {

    struct Output: Equatable {
        var rows: [HourRow]
        /// Nil until there are 24 usable waking hours.
        var baseline: Baseline?
        var usableHours: Int
        /// Median heart rate over hours asleep; nil with fewer than 3 asleep hours.
        var restingHR: Double?
        /// Recorded sleeps, from the asleep flags.
        var sleeps: [SleepEpisode]
    }

    static func mean(_ xs: [Double]) -> Double { xs.reduce(0, +) / Double(xs.count) }

    /// Sample standard deviation (n - 1), as pandas uses.
    static func sd(_ xs: [Double]) -> Double {
        guard xs.count > 1 else { return .nan }
        let m = mean(xs)
        return (xs.reduce(0) { $0 + ($1 - m) * ($1 - m) } / Double(xs.count - 1)).squareRoot()
    }

    static func median(_ xs: [Double]) -> Double? {
        guard !xs.isEmpty else { return nil }
        let s = xs.sorted()
        return s.count % 2 == 1 ? s[s.count / 2] : (s[s.count / 2 - 1] + s[s.count / 2]) / 2
    }

    /// Runs of asleep hours as sleep episodes. A single missing hour does not split a run.
    static func sleeps(in records: [HourlyRecord]) -> [SleepEpisode] {
        var out: [SleepEpisode] = []
        for r in records where r.asleep {
            let end = r.start.addingTimeInterval(3600)
            if var last = out.last, r.start.timeIntervalSince(last.end) <= 3600 {
                last.end = end
                out[out.count - 1] = last
            } else {
                out.append(SleepEpisode(start: r.start, end: end))
            }
        }
        return out
    }

    /// - Parameters:
    ///   - records: consecutive hours, oldest first.
    ///   - age: the wearer's age, for HRmax (Tanaka et al. 2001).
    ///   - sleepNeed: hours, default 8.16 (Van Dongen et al. 2003).
    ///   - groupModerateHR: the website's group line for Active by heart rate, used only
    ///     when the wearer has too few asleep hours for a resting heart rate.
    static func run(_ records: [HourlyRecord], age: Int, sleepNeed: Double = Science.sleepNeedHours,
                    groupModerateHR: Double? = nil, timeZone: TimeZone = .current) -> Output {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        let clock = records.map { cal.component(.hour, from: $0.start) }
        let model = ThreeProcess.runHourly(asleep: records.map(\.asleep), clockHours: clock)

        // Hours awake and last sleep length, from the asleep flags (engine: _hours_awake).
        var hoursAwake = [Double?](repeating: nil, count: records.count)
        var lastSleepHours = [Double?](repeating: nil, count: records.count)
        var lastAsleepIndex: Int?
        var runLength = 0
        var lastRun: Int?
        for i in records.indices {
            if records[i].asleep {
                runLength = (lastAsleepIndex == i - 1) ? runLength + 1 : 1
                lastAsleepIndex = i
                lastRun = runLength
            } else if let last = lastAsleepIndex {
                let h = Double(i - last - 1)
                if h <= 72 { hoursAwake[i] = h }
                lastSleepHours[i] = lastRun.map(Double.init)
            }
        }

        // Resting heart rate: median over hours asleep (engine: resting_hr).
        let asleepHR = records.filter { $0.asleep }.compactMap(\.hr)
        let restingHR = asleepHR.count >= Science.minAsleepHoursForRest ? median(asleepHR) : nil
        let hrMax = Science.hrMax(age: age)

        // Usable waking hours (engine: usable_mask, without skin temperature).
        let usable = records.indices.filter { i in
            let r = records[i]
            guard !r.asleep, let hr = r.hr, let rm = r.rmssd, r.steps != nil, hoursAwake[i] != nil else { return false }
            return hr < Science.maxUsableHeartRate && rm > 0
        }

        var baseline: Baseline?
        if usable.count >= Science.minOwnHours {
            // The circadian fit uses all hours with a heart rate, sleep included.
            let fitIdx = records.indices.filter { records[$0].hr != nil && records[$0].steps != nil }
            if let fit = CircadianFit.fit(clockHours: fitIdx.map { Double(clock[$0]) + 0.5 },
                                          steps: fitIdx.map { records[$0].steps ?? 0 },
                                          hr: fitIdx.map { records[$0].hr ?? 0 }) {
                let ln = usable.map { log(records[$0].rmssd!) }
                let hrs = usable.map { records[$0].hr! }
                let excess = usable.map { records[$0].hr! - fit.predict(clockHour: Double(clock[$0]) + 0.5, steps: records[$0].steps ?? 0) }
                baseline = Baseline(usableHours: usable.count, lnRmssdMean: mean(ln), lnRmssdSD: sd(ln),
                                    hrMean: mean(hrs), hrSD: sd(hrs), fit: fit, excessMean: mean(excess), excessSD: sd(excess))
            }
        }

        func z(_ x: Double, _ m: Double, _ s: Double) -> Double? { s.isFinite && s > 0 ? (x - m) / s : nil }

        var rows: [HourRow] = []
        for i in records.indices {
            let r = records[i]
            var row = HourRow(start: r.start, state: .asleep, hr: r.hr, rmssd: r.rmssd, steps: r.steps,
                              kss: model[i].kss, alertness: model[i].alertness, hoursAwake: hoursAwake[i], basis: .asleep)
            if !r.asleep {
                var reserve: Double?
                if let hr = r.hr {
                    if let rest = restingHR {
                        reserve = (hr - rest) / (hrMax - rest)
                    } else if let line = groupModerateHR, hr >= line {
                        reserve = Science.moderateHeartRateReserve   // at or past the group's 40% line
                    }
                }
                var inputs = StateRules.Inputs(steps: r.steps ?? 0, hrReserve: reserve,
                                               effectiveAwake: StateRules.effectiveAwake(hoursAwake: hoursAwake[i], sleepHours: lastSleepHours[i], sleepNeed: sleepNeed),
                                               kss: model[i].kss)
                if let b = baseline, let hr = r.hr {
                    inputs.hrZ = z(hr, b.hrMean, b.hrSD)
                    inputs.hrExcessZ = z(hr - b.fit.predict(clockHour: Double(clock[i]) + 0.5, steps: r.steps ?? 0), b.excessMean, b.excessSD)
                    if let rm = r.rmssd, rm > 0 { inputs.hrvZ = z(log(rm), b.lnRmssdMean, b.lnRmssdSD) }
                }
                if let state = StateRules.ruleState(inputs) {
                    row.state = state
                    row.basis = (baseline == nil && state != .active) ? .sleepOnly : .rules
                } else if baseline == nil, hoursAwake[i] == nil {
                    // No sleep has been seen yet, so even the sleep-timing baseline has nothing to go on.
                    row.state = .unknown
                    row.basis = .sleepOnly
                } else if baseline == nil {
                    row.state = StateRules.sleepOnlyState(asleep: false, hoursAwake: hoursAwake[i], sleepHours: lastSleepHours[i], sleepNeed: sleepNeed)
                    row.basis = .sleepOnly
                } else {
                    row.state = .unknown
                    row.basis = .rules
                }
            }
            rows.append(row)
        }
        return Output(rows: rows, baseline: baseline, usableHours: usable.count, restingHR: restingHR, sleeps: sleeps(in: records))
    }
}
