import Foundation

/// Usual bed and wake times as clock hours (0 to 24), and where they came from.
struct SleepHabits: Equatable {
    enum Basis: Equatable {
        /// Circular mean over this many recorded main sleeps.
        case recorded(nights: Int)
        /// Typed into Settings by the wearer.
        case settings
    }
    var bedHour: Double
    var wakeHour: Double
    var basis: Basis

    /// Length of the usual night in hours.
    var hours: Double { (wakeHour - bedHour + 24).truncatingRemainder(dividingBy: 24) }

    /// Usual times from recorded main sleeps (3 h or longer), as the website's
    /// `sleepSummary` does; nil when there are none.
    static func from(recorded episodes: [SleepEpisode], timeZone: TimeZone) -> SleepHabits? {
        let main = episodes.filter { !$0.assumed && $0.hours >= Science.mainSleepHours }
        guard !main.isEmpty else { return nil }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        func clock(_ d: Date) -> Double {
            let c = cal.dateComponents([.hour, .minute], from: d)
            return Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60
        }
        func circularMean(_ hours: [Double]) -> Double {
            let x = hours.reduce(0) { $0 + cos($1 / 24 * 2 * .pi) }
            let y = hours.reduce(0) { $0 + sin($1 / 24 * 2 * .pi) }
            let mean = atan2(y, x) / (2 * .pi) * 24
            // rounded to the nearest 5 minutes: a usual time is not known more finely than that
            return ((mean + 24).truncatingRemainder(dividingBy: 24) * 12).rounded() / 12
        }
        return SleepHabits(bedHour: circularMean(main.map { clock($0.start) }),
                           wakeHour: circularMean(main.map { clock($0.end) }),
                           basis: .recorded(nights: main.count))
    }
}

/// Builds the list of sleeps the model runs along: the recorded ones, then assumed ones
/// at the usual times for the nights the app has no recording of.
///
/// ENGINEERING: assuming the usual bed and wake times for nights that have not happened
/// yet is our own choice so that tomorrow's events can be checked. The screens say when a
/// value rests on it.
enum SleepPlan {

    /// - Parameters:
    ///   - recorded: sleeps from the band or the feed (may be empty).
    ///   - now: the moment "now".
    ///   - habits: usual bed and wake times.
    ///   - stayAwakeUntil: the next assumed sleep does not start before this. Pass the end
    ///     of today to get the "if you stay awake" line for the rest of today.
    ///   - through: assumed nights are added until this moment is covered.
    ///   - lastWake: when known without a sleep record (a feed's hours awake), the time the
    ///     person last woke.
    static func episodes(recorded: [SleepEpisode], now: Date, habits: SleepHabits, stayAwakeUntil: Date,
                         through: Date, lastWake: Date? = nil, timeZone: TimeZone = .current) -> [SleepEpisode] {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        var out = recorded.filter { $0.start < now }.map { e -> SleepEpisode in
            var e = e
            if e.end > now { e.end = now }   // still asleep: the recording ends at now
            return e
        }.sorted { $0.start < $1.start }

        let night = max(1, habits.hours)

        if let lastWake, lastWake <= now, (out.last?.end ?? .distantPast) < lastWake.addingTimeInterval(-1800) {
            // The feed says when the person woke but not when they fell asleep.
            out.append(SleepEpisode(start: lastWake.addingTimeInterval(-night * 3600), end: lastWake, assumed: true))
        }
        if out.isEmpty {
            // Nothing recorded: assume the most recent usual night that has already ended.
            let wake = occurrence(ofClockHour: habits.wakeHour, onOrBefore: now, calendar: cal)
            out.append(SleepEpisode(start: wake.addingTimeInterval(-night * 3600), end: wake, assumed: true))
        }

        // If it is already past the usual bedtime and before the usual wake time, and the
        // person has not slept in this window yet, the rest of the window is the next sleep.
        if let window = currentSleepWindow(now: now, habits: habits, calendar: cal),
           (out.last?.end ?? .distantPast) <= window.start {
            let start = max(now, stayAwakeUntil)
            if start < window.end.addingTimeInterval(-3600) {
                out.append(SleepEpisode(start: start, end: window.end, assumed: true))
            }
        }

        // Future nights at the usual times.
        var after = max(out.last?.end ?? now, now)
        var guardCount = 0
        while after < through && guardCount < 14 {
            guardCount += 1
            // The next usual bedtime at least 6 h after the last wake (so a nap or a late
            // wake does not put the person straight back to bed).
            let earliest = max(after, (out.last?.end ?? now).addingTimeInterval(6 * 3600))
            let bed = occurrence(ofClockHour: habits.bedHour, onOrAfter: earliest, calendar: cal)
            let wake = bed.addingTimeInterval(night * 3600)
            let start = max(bed, stayAwakeUntil, now)
            if start < wake.addingTimeInterval(-3600) {
                out.append(SleepEpisode(start: start, end: wake, assumed: true))
            }
            after = wake
        }
        return out
    }

    /// The usual sleep window that contains `now`, if it does.
    static func currentSleepWindow(now: Date, habits: SleepHabits, calendar: Calendar) -> (start: Date, end: Date)? {
        let end = occurrence(ofClockHour: habits.wakeHour, onOrAfter: now, calendar: calendar)
        let start = end.addingTimeInterval(-max(1, habits.hours) * 3600)
        return now >= start && now < end ? (start, end) : nil
    }

    /// The latest moment at or before `date` whose local clock reads `hour`.
    static func occurrence(ofClockHour hour: Double, onOrBefore date: Date, calendar: Calendar) -> Date {
        let day = calendar.startOfDay(for: date)
        let candidate = day.addingTimeInterval(hour * 3600)
        return candidate <= date ? candidate : (calendar.date(byAdding: .day, value: -1, to: day) ?? day).addingTimeInterval(hour * 3600)
    }

    /// The earliest moment at or after `date` whose local clock reads `hour`.
    static func occurrence(ofClockHour hour: Double, onOrAfter date: Date, calendar: Calendar) -> Date {
        let day = calendar.startOfDay(for: date)
        let candidate = day.addingTimeInterval(hour * 3600)
        return candidate >= date ? candidate : (calendar.date(byAdding: .day, value: 1, to: day) ?? day).addingTimeInterval(hour * 3600)
    }
}
