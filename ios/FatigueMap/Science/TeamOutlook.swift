import Foundation

/// The sleepiness model along a person's recorded sleeps, with usual nights assumed where
/// nothing is recorded. Shared by the wearer's own screens and the team list.
enum ForecastBuilder {
    /// A recorded sleep is used only if it ended in the 30 hours before `moment` (as the
    /// website does); older than that, hours awake would be a guess.
    static func make(sleeps: [SleepEpisode], lastWake wake: Date?, habits: SleepHabits, at moment: Date,
                     stayAwakeUntil: Date, through: Date, timeZone: TimeZone = .current) -> Forecast {
        var recorded = sleeps.filter { $0.start < moment }
        var basis: SleepBasis = .assumed
        var lastWake: Date?
        if let last = recorded.last, moment.timeIntervalSince(min(last.end, moment)) <= 30 * 3600 {
            basis = .recorded(last)
        } else {
            recorded = []
            if let wake, wake <= moment, moment.timeIntervalSince(wake) <= 48 * 3600 {
                lastWake = wake
                basis = .wakeTimeOnly(wake)
            }
        }
        let episodes = SleepPlan.episodes(recorded: recorded, now: moment, habits: habits, stayAwakeUntil: stayAwakeUntil,
                                          through: through, lastWake: lastWake, timeZone: timeZone)
        return Forecast(curve: SleepinessCurve(episodes: episodes, now: moment), habits: habits, basis: basis, now: moment)
    }
}

/// One person on the team list "heading for a tired stretch".
struct TiredAhead: Identifiable, Equatable {
    var alias: String
    /// Always an alias, never a real name.
    var label: String
    var state: BodyState
    /// The end of the person's newest recorded hour: "now" for this person in the stored data.
    var asOf: Date
    var kssNow: Double?
    /// True when the person is Fatigued, or predicted sleepiness is 7 or more, already at `asOf`.
    var already: Bool
    /// When predicted sleepiness first reaches 7 if they stay awake (equal to `asOf` when `already`).
    var crossAt: Date
    var id: String { alias }
}

/// The team's look-ahead. It asks, for each person, exactly what the Now screen asks for
/// the wearer (OutlookBuilder.describe): is predicted sleepiness at 7 of 9 already, or
/// does the model reach 7 within the look-ahead (Science.horizonHours) if they stay awake.
/// It is the published group-average model carried forward, not a measurement.
enum TeamOutlook {
    /// Usual times used for a person with no recorded main sleep.
    static let fallbackHabits = SleepHabits(bedHour: Science.fallbackBedHour, wakeHour: Science.fallbackWakeHour, basis: .settings)

    /// People who are tired now or reach the severe line within the look-ahead, soonest first.
    /// People asleep at their newest hour, and people with no rows, are left out.
    static func headingForTired(_ people: [TeamPerson], timeZone: TimeZone = .current) -> [TiredAhead] {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        var out: [TiredAhead] = []
        for person in people {
            guard let last = person.rows.last else { continue }
            let asOf = last.start.addingTimeInterval(3600)
            let sleeps = Pipeline.sleeps(in: person.rows.map { HourlyRecord(start: $0.start, asleep: $0.state == .asleep) })
            let habits = SleepHabits.from(recorded: sleeps, timeZone: timeZone) ?? fallbackHabits
            let forecast = ForecastBuilder.make(sleeps: sleeps, lastWake: nil, habits: habits, at: asOf,
                                                stayAwakeUntil: asOf.addingTimeInterval(Double(OutlookBuilder.aheadHours + 1) * 3600),
                                                through: asOf.addingTimeInterval(24 * 3600), timeZone: timeZone)
            let outlook = OutlookBuilder.describe(who: person.label, second: false, state: last.state, now: asOf,
                                                  curve: forecast.curve, rows: person.rows, calendar: cal)
            guard outlook.verdict == .now || outlook.verdict == .soon, let cross = outlook.crossAt else { continue }
            out.append(TiredAhead(alias: person.alias, label: person.label, state: last.state, asOf: asOf,
                                  kssNow: forecast.curve.kss(at: asOf), already: outlook.verdict == .now, crossAt: cross))
        }
        return out.sorted { a, b in
            if a.already != b.already { return a.already }
            let la = a.crossAt.timeIntervalSince(a.asOf), lb = b.crossAt.timeIntervalSince(b.asOf)
            return la != lb ? la < lb : a.label < b.label
        }
    }
}

/// What the team list says about one person's next hours. A mirror of `sleepyOutlook` in the
/// website's web/lib/outlook.ts, so the phone and the website word and order the list alike.
struct SleepyOutlook: Equatable {
    enum Tone: Equatable { case alert, warn, calm, muted }
    /// Lower sorts first: severe now, then the soonest crossing, then no forecast, old readings and asleep.
    var rank: Double
    /// "Severe sleepiness now", "Tired from about 9 PM", "Last seen 5 AM, likely tired", or empty.
    var words: String
    var tone: Tone
    /// An old reading whose predicted sleepiness was already 7 of 9 or more.
    var likelyTired = false
    /// The reading is more than 90 minutes old: nothing is said about now.
    var stale = false
}

/// One line of the team list: a person at their newest hour, and what is said about them.
struct TeamAttention: Identifiable, Equatable {
    var alias: String
    var label: String
    var state: BodyState
    /// The start of the person's newest recorded hour.
    var hour: Date
    var outlook: SleepyOutlook?
    var id: String { alias }
    /// Severe now, within the look-ahead, or likely tired at an old last reading.
    var flagged: Bool { (outlook?.rank ?? 99) <= Double(Science.horizonHours) }
    /// The second line under the name. An old reading leads with when it was; the body state comes second.
    var detail: String {
        guard let o = outlook, o.stale else { return state.label }
        return "\(o.words) · \(state.label) by heart readings then"
    }
}

extension TeamOutlook {
    /// How close to the usual bedtime a predicted crossing counts as ordinary bedtime sleepiness.
    /// Our own setting, the same as the website's BEDTIME_WINDOW_HOURS.
    static let bedtimeWindowHours = 2

    /// "9 PM": a clock hour said the way people say it.
    static func aboutHour(_ hour: Int) -> String { "\(hour % 12 == 0 ? 12 : hour % 12) \(hour % 24 < 12 ? "AM" : "PM")" }

    /// The usual hour of falling asleep, 0 to 23: the circular mean of the first hour of each
    /// main sleep (3 hours or longer; a gap of one missing hour does not split a sleep). Nil with no main sleep.
    static func usualBedHour(_ rows: [HourRow], calendar: Calendar) -> Int? {
        var starts: [Date] = [], lengths: [Int] = []
        var last: Date?
        for r in rows where r.state == .asleep {
            if let l = last, r.start.timeIntervalSince(l) <= 2 * 3600 + 1 { lengths[lengths.count - 1] += 1 }
            else { starts.append(r.start); lengths.append(1) }
            last = r.start
        }
        let hours = zip(starts, lengths).filter { $0.1 >= 3 }.map { Double(calendar.component(.hour, from: $0.0)) }
        guard !hours.isEmpty else { return nil }
        let x = hours.reduce(0) { $0 + cos($1 / 24 * 2 * .pi) }, y = hours.reduce(0) { $0 + sin($1 / 24 * 2 * .pi) }
        let mean = atan2(y, x) / (2 * .pi) * 24
        return Int(((mean + 24).truncatingRemainder(dividingBy: 24)).rounded()) % 24
    }

    /// How loaded a state is: 0 is the heaviest, so Recovering sorts before Rested.
    static func load(_ state: BodyState) -> Int {
        switch state {
        case .fatigued: return 0
        case .recovering: return 1
        case .active: return 2
        case .rested: return 3
        case .asleep: return 4
        default: return 5
        }
    }

    /// Severe now or within the look-ahead first, then by state, then by the soonest crossing;
    /// no forecast, old readings and people asleep last. The order is our own choice (the website's).
    static func attentionRank(_ outlook: SleepyOutlook?, load: Int) -> Double {
        let r = outlook?.rank ?? 85
        if r <= Double(Science.horizonHours) { return r }
        if r >= 80 { return 1000 + r }
        return 100 + Double(load) * 100 + r
    }

    /// - Parameters:
    ///   - ageMinutes: how much older this person's newest hour is than the board's newest hour.
    ///   - crossLag: hours from the newest hour to the first predicted 7 of 9 if they stay awake, if any.
    ///   - hasForecast: false when the model has no value to carry forward.
    static func sleepyOutlook(state: BodyState, hour: Int, tiredNow: Bool, ageMinutes: Double?, crossLag: Int?, hasForecast: Bool, bedHour: Int?) -> SleepyOutlook {
        if let age = ageMinutes, age >= Science.staleReadingMinutes {
            let severe = state != .asleep && tiredNow
            return SleepyOutlook(rank: severe ? 0.5 : 90, words: "Last seen \(aboutHour(hour))\(severe ? ", likely tired" : "")",
                                 tone: severe ? .warn : .muted, likelyTired: severe, stale: true)
        }
        if state == .asleep { return SleepyOutlook(rank: 95, words: "Asleep", tone: .muted) }
        if state == .fatigued || tiredNow { return SleepyOutlook(rank: 0, words: "Severe sleepiness now", tone: .alert) }
        guard hasForecast else { return SleepyOutlook(rank: 80, words: "No forecast yet", tone: .muted) }
        guard let lag = crossLag else { return SleepyOutlook(rank: 70, words: "", tone: .calm) }
        // Hours from the newest reading to the usual bedtime. A bedtime at this very hour counts as now.
        if let bed = bedHour, lag >= (bed - hour + 24) % 24 - bedtimeWindowHours {
            return SleepyOutlook(rank: 60 + Double(lag) / 100, words: "", tone: .calm)
        }
        return SleepyOutlook(rank: Double(lag), words: "Tired from about \(aboutHour((hour + lag) % 24))", tone: lag <= Science.horizonHours ? .warn : .calm)
    }

    /// Everyone with a reading, in the website's order of who needs attention first.
    /// `reference` is the board's "now": by default the newest hour anyone has.
    static func attention(_ people: [TeamPerson], reference: Date? = nil, timeZone: TimeZone = .current) -> [TeamAttention] {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        let newest = reference ?? people.compactMap { $0.rows.last?.start }.max()
        let all = people.enumerated().compactMap { index, p -> (Int, TeamAttention)? in
            guard let last = p.rows.last else { return nil }
            let asOf = last.start.addingTimeInterval(3600)
            let sleeps = Pipeline.sleeps(in: p.rows.map { HourlyRecord(start: $0.start, asleep: $0.state == .asleep) })
            let habits = SleepHabits.from(recorded: sleeps, timeZone: timeZone) ?? fallbackHabits
            let ahead = OutlookBuilder.aheadHours
            let forecast = ForecastBuilder.make(sleeps: sleeps, lastWake: nil, habits: habits, at: asOf,
                                                stayAwakeUntil: last.start.addingTimeInterval(Double(ahead + 2) * 3600),
                                                through: last.start.addingTimeInterval(Double(ahead + 26) * 3600), timeZone: timeZone)
            let kssNow = last.kss ?? forecast.curve.kss(at: asOf)
            var lag: Int?
            var seen = false
            if last.state != .asleep {
                let clock = Double(cal.component(.hour, from: last.start)) + 0.5   // the middle of the hour, as the engine stores it
                for k in 1...ahead {
                    // As the website does: carry the engine's stored value for the newest hour forward
                    // when the row has one. Only without it, the phone's own run from the recorded sleeps.
                    let v: Double
                    if let a = last.alertness, a.isFinite {
                        v = ThreeProcess.kssAhead(alertness: a, clockHour: clock, lag: Double(k))
                    } else if let own = forecast.curve.kss(at: last.start.addingTimeInterval(Double(k) * 3600)) {
                        v = own
                    } else { break }
                    seen = true
                    if v >= Science.kssSevere { lag = k; break }
                }
            }
            let outlook = sleepyOutlook(state: last.state, hour: cal.component(.hour, from: last.start),
                                        tiredNow: last.state == .fatigued || ThreeProcess.isSevere(kss: kssNow),
                                        ageMinutes: newest.map { $0.timeIntervalSince(last.start) / 60 },
                                        crossLag: lag, hasForecast: seen, bedHour: usualBedHour(p.rows, calendar: cal))
            return (index, TeamAttention(alias: p.alias, label: p.label, state: last.state, hour: last.start, outlook: outlook))
        }
        return all.sorted { a, b in
            let ra = attentionRank(a.1.outlook, load: load(a.1.state)), rb = attentionRank(b.1.outlook, load: load(b.1.state))
            if ra != rb { return ra < rb }
            let la = load(a.1.state), lb = load(b.1.state)
            return la != lb ? la < lb : a.0 < b.0
        }.map(\.1)
    }
}
