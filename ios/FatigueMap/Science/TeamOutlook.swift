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
