import Foundation

/// Three-process model of alertness (Akerstedt & Folkard), with the default parameters
/// listed in Ingre et al. 2014 (PLoS ONE 9:e108679). A line-for-line port of
/// `engine/alertness.py`; the unit tests check it against values from the Python.
///
/// Alertness = S + C + U on the model's own scale (about 1 to 21).
///   S  sleep pressure: falls while awake, recovers during sleep.
///   C  24 h body-clock rhythm.
///   U  12 h rhythm that gives the afternoon dip.
/// Predicted Karolinska Sleepiness Scale (KSS, 1 to 9) = 10.6 - 0.6 x alertness.
enum ThreeProcess {

    /// S after `hours` awake: exponential fall toward the lower asymptote.
    static func sAwake(_ s: Double, hours: Double) -> Double {
        Science.tpmLowerAsymptote + (s - Science.tpmLowerAsymptote) * exp(-Science.tpmWakeRate * hours)
    }

    /// S after `hours` asleep. Below the breakpoint, recovery is a straight line at the
    /// speed the exponential has at the breakpoint (the "brake"); above it, S rises
    /// exponentially toward the upper asymptote.
    static func sAsleep(_ s: Double, hours: Double) -> Double {
        var s = s
        var hours = hours
        if s < Science.tpmBreakpoint {
            let speed = Science.tpmSleepRate * (Science.tpmUpperAsymptote - Science.tpmBreakpoint)
            let toBreak = (Science.tpmBreakpoint - s) / speed
            if hours <= toBreak { return s + speed * hours }
            s = Science.tpmBreakpoint
            hours -= toBreak
        }
        return Science.tpmUpperAsymptote - (Science.tpmUpperAsymptote - s) * exp(-Science.tpmSleepRate * hours)
    }

    /// 24 h rhythm, highest at the acrophase (16.8 h by default).
    static func processC(_ clockHour: Double, acrophase: Double = Science.tpmAcrophase) -> Double {
        Science.tpmCAmplitude * cos(2 * .pi * (clockHour - acrophase) / 24)
    }

    /// 12 h rhythm, lowest 3 h before the acrophase of C (the afternoon dip).
    static func processU(_ clockHour: Double, acrophase: Double = Science.tpmAcrophase) -> Double {
        Science.tpmUMesor + Science.tpmUAmplitude * cos(2 * .pi * (clockHour - acrophase - Science.tpmULag) / 12)
    }

    static func alertness(s: Double, clockHour: Double, acrophase: Double = Science.tpmAcrophase) -> Double {
        s + processC(clockHour, acrophase: acrophase) + processU(clockHour, acrophase: acrophase)
    }

    /// Predicted Karolinska Sleepiness Scale, kept within its 1 to 9 range.
    static func kss(alertness: Double) -> Double {
        min(9.0, max(1.0, Science.tpmKSSConstant + Science.tpmKSSSlope * alertness))
    }

    /// Predicted KSS as a share of the severe-sleepiness line (KSS 7). A display rescale.
    static func fatigueRisk(kss: Double) -> Double { kss / Science.kssSevere }

    /// True at or past the severe line.
    static func isSevere(kss: Double?) -> Bool {
        guard let kss, kss.isFinite else { return false }
        return kss >= Science.kssSevere
    }

    struct HourValue: Equatable {
        /// S at the middle of the hour. Nil before the first observed sleep.
        var s: Double?
        /// Nil asleep and before the first observed sleep.
        var alertness: Double?
        var kss: Double?
    }

    /// Runs the model along a run of consecutive hours, exactly as `add_alertness` does:
    /// hours before the first observed sleep are left empty, because S has no known
    /// starting value until then; at that first sleep onset S starts from the model
    /// default. Each waking hour is scored at its midpoint.
    /// - Parameters:
    ///   - asleep: one flag per hour.
    ///   - clockHours: the local clock hour (0 to 23) each hour starts at.
    static func runHourly(asleep: [Bool], clockHours: [Int]) -> [HourValue] {
        precondition(asleep.count == clockHours.count)
        var out: [HourValue] = []
        out.reserveCapacity(asleep.count)
        var s: Double?
        for (isAsleep, hour) in zip(asleep, clockHours) {
            if s == nil && isAsleep { s = Science.tpmSAtSleepOnset }
            guard let current = s else {
                out.append(HourValue())
                continue
            }
            let step: (Double, Double) -> Double = isAsleep ? { sAsleep($0, hours: $1) } : { sAwake($0, hours: $1) }
            let middle = step(current, 0.5)
            var value = HourValue(s: middle)
            if !isAsleep {
                let a = alertness(s: middle, clockHour: Double(hour) + 0.5)
                value.alertness = a
                value.kss = kss(alertness: a)
            }
            out.append(value)
            s = step(current, 1.0)
        }
        return out
    }

    /// Predicted KSS `lag` hours after a waking moment, if the person stays awake
    /// (website: `kssAhead`). `alertness` is the model value at clock hour `clockHour`.
    static func kssAhead(alertness a: Double, clockHour: Double, lag: Double) -> Double {
        let s = a - processC(clockHour) - processU(clockHour)
        return kss(alertness: alertness(s: sAwake(s, hours: lag), clockHour: clockHour + lag))
    }
}

/// One stretch of sleep. `assumed` is true when the app filled it in from the usual
/// bed and wake times rather than from a recording.
struct SleepEpisode: Equatable, Hashable {
    var start: Date
    var end: Date
    var assumed: Bool = false
    var hours: Double { end.timeIntervalSince(start) / 3600 }
}

/// The same model run in continuous time along a list of sleep episodes, so the app can
/// ask for predicted sleepiness at any minute (an event's start, the next half hour).
/// It uses the same closed-form steps as the hourly run, so the two agree wherever the
/// sleep and wake times fall on whole hours.
struct SleepinessCurve {
    struct Point: Equatable {
        var date: Date
        var asleep: Bool
        var s: Double
        /// Nil while asleep.
        var alertness: Double?
        var kss: Double?
        /// True when this point rests on an assumed (not recorded) sleep, or lies in the future.
        var projected: Bool
    }

    let episodes: [SleepEpisode]
    let timeZone: TimeZone
    /// Anything after this moment is a projection.
    let now: Date

    init(episodes: [SleepEpisode], timeZone: TimeZone = .current, now: Date = Date()) {
        // Sorted, with overlaps merged, so the walk below is well defined.
        var merged: [SleepEpisode] = []
        for e in episodes.filter({ $0.end > $0.start }).sorted(by: { $0.start < $1.start }) {
            if var last = merged.last, e.start <= last.end {
                last.end = max(last.end, e.end)
                last.assumed = last.assumed && e.assumed
                merged[merged.count - 1] = last
            } else {
                merged.append(e)
            }
        }
        self.episodes = merged
        self.timeZone = timeZone
        self.now = now
    }

    /// Local clock hour as a fraction, 0 to 24.
    func clockHour(_ date: Date) -> Double {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        let c = cal.dateComponents([.hour, .minute, .second], from: date)
        return Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60 + Double(c.second ?? 0) / 3600
    }

    /// The model at one moment. Nil before the first sleep the app knows of.
    func point(at date: Date) -> Point? {
        guard let first = episodes.first, date >= first.start else { return nil }
        var s = Science.tpmSAtSleepOnset
        var cursor = first.start
        var restsOnAssumed = false
        for e in episodes {
            if e.start > date { break }
            // awake from the cursor to this sleep
            s = ThreeProcess.sAwake(s, hours: e.start.timeIntervalSince(cursor) / 3600)
            if e.assumed { restsOnAssumed = true }
            if date < e.end {
                let value = ThreeProcess.sAsleep(s, hours: date.timeIntervalSince(e.start) / 3600)
                return Point(date: date, asleep: true, s: value, alertness: nil, kss: nil, projected: restsOnAssumed || date > now)
            }
            s = ThreeProcess.sAsleep(s, hours: e.hours)
            cursor = e.end
        }
        s = ThreeProcess.sAwake(s, hours: date.timeIntervalSince(cursor) / 3600)
        let a = ThreeProcess.alertness(s: s, clockHour: clockHour(date))
        return Point(date: date, asleep: false, s: s, alertness: a, kss: ThreeProcess.kss(alertness: a), projected: restsOnAssumed || date > now)
    }

    func kss(at date: Date) -> Double? { point(at: date)?.kss }

    /// Points from `start` up to (not including) `end`, every `step` seconds.
    func points(from start: Date, to end: Date, step: TimeInterval = 1800) -> [Point] {
        var out: [Point] = []
        var t = start
        while t < end {
            if let p = point(at: t) { out.append(p) }
            t = t.addingTimeInterval(step)
        }
        return out
    }

    /// Mean predicted KSS over a waking window, sampled every 15 minutes. Nil if any part
    /// of the window is asleep or before the model starts.
    func meanKSS(from start: Date, to end: Date) -> Double? {
        var sum = 0.0
        var n = 0
        var t = start
        repeat {
            guard let k = kss(at: t) else { return nil }
            sum += k
            n += 1
            t = t.addingTimeInterval(900)
        } while t < end
        return n > 0 ? sum / Double(n) : nil
    }

    /// Highest predicted KSS inside a window, sampled every 15 minutes. Nil if the window
    /// touches sleep or lies before the model starts.
    func peakKSS(from start: Date, to end: Date) -> Double? {
        var peak: Double?
        var t = start
        repeat {
            guard let k = kss(at: t) else { return nil }
            peak = max(peak ?? k, k)
            t = t.addingTimeInterval(900)
        } while t < end
        return peak
    }
}
