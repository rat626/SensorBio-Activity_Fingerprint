import Foundation

/// Invented data for the simulator, for judges with no network, and for trying the app
/// without a band. Nothing here comes from any participant: every number is produced by
/// the formulas below from a fixed seed, and the screens label it "Sample data".
///
/// The invented hours go through the same pipeline as real band data (Pipeline.run),
/// so the states and the predicted sleepiness on screen are worked out, not typed in.
enum SampleData {

    /// A small fixed-seed generator so the sample looks the same on every launch.
    struct Random {
        var state: UInt64
        mutating func next() -> Double {
            state &+= 0x9E3779B97F4A7C15
            var z = state
            z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
            z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
            z ^= z >> 31
            return Double(z >> 11) / Double(1 << 53)
        }
        /// Uniform in -1...1.
        mutating func noise() -> Double { next() * 2 - 1 }
    }

    struct Profile {
        var seed: UInt64
        var bedHour: Double
        var wakeHour: Double
        var restingHR: Double
        var rmssd: Double
        /// Hours cut from the most recent night, to show what a short night does.
        var lastNightShortBy: Double
        var workoutHour: Int
    }

    static let me = Profile(seed: 7, bedHour: 23.0, wakeHour: 6.5, restingHR: 54, rmssd: 58, lastNightShortBy: 3.0, workoutHour: 17)

    static let team: [(String, Profile)] = [
        ("A", Profile(seed: 11, bedHour: 23.0, wakeHour: 7.0, restingHR: 52, rmssd: 64, lastNightShortBy: 0, workoutHour: 7)),
        ("B", Profile(seed: 12, bedHour: 0.5, wakeHour: 8.0, restingHR: 58, rmssd: 49, lastNightShortBy: 3, workoutHour: 18)),
        ("C", Profile(seed: 13, bedHour: 22.5, wakeHour: 6.0, restingHR: 50, rmssd: 71, lastNightShortBy: 0, workoutHour: 6)),
        ("D", Profile(seed: 14, bedHour: 1.5, wakeHour: 9.0, restingHR: 61, rmssd: 44, lastNightShortBy: 1.5, workoutHour: 20)),
        // E has a short night and an early start, so the sample team has someone on the "heading for a tired stretch" list.
        ("E", Profile(seed: 15, bedHour: 22.5, wakeHour: 5.0, restingHR: 55, rmssd: 55, lastNightShortBy: 4, workoutHour: 12)),
        ("F", Profile(seed: 16, bedHour: 0.0, wakeHour: 7.5, restingHR: 57, rmssd: 60, lastNightShortBy: 0, workoutHour: 17)),
    ]

    /// `hours` consecutive invented hours ending with the hour that contains `now`.
    static func records(_ p: Profile, now: Date, hours: Int = 120, calendar: Calendar = .current) -> [HourlyRecord] {
        var rng = Random(state: p.seed)
        let end = now.hourStart
        let lastWake = SleepPlan.occurrence(ofClockHour: p.wakeHour, onOrBefore: now, calendar: calendar)
        let night = (p.wakeHour - p.bedHour + 24).truncatingRemainder(dividingBy: 24)
        var out: [HourlyRecord] = []
        for i in stride(from: hours - 1, through: 0, by: -1) {
            let start = end.addingTimeInterval(-Double(i) * 3600)
            let mid = start.addingTimeInterval(1800)
            let h = calendar.component(.hour, from: start)
            let dayIndex = calendar.ordinality(of: .day, in: .era, for: start) ?? 0

            // Asleep if the middle of the hour falls in that night's sleep.
            let wake = SleepPlan.occurrence(ofClockHour: p.wakeHour, onOrAfter: mid, calendar: calendar)
            let isLastNight = abs(wake.timeIntervalSince(lastWake)) < 60
            let bed = wake.addingTimeInterval(-(night - (isLastNight ? p.lastNightShortBy : 0)) * 3600)
            let asleep = mid >= bed && mid < wake

            var hr: Double, rmssd: Double, steps: Double
            if asleep {
                hr = p.restingHR + 2 * rng.noise()
                rmssd = p.rmssd * 1.35 + 6 * rng.noise()
                steps = 0
            } else {
                let workout = h == p.workoutHour && dayIndex % 2 == 0
                if workout {
                    steps = 4800 + 600 * rng.noise()
                } else if h == 8 || h == 12 || h == 18 {
                    steps = 850 + 450 * rng.noise()
                } else {
                    steps = 220 + 180 * rng.noise()
                }
                steps = max(0, steps.rounded())
                hr = p.restingHR + 16 - 2.5 * cos(2 * .pi * (Double(h) + 0.5 - 4) / 24) + 0.004 * steps + 2 * rng.noise()
                rmssd = p.rmssd * (1.05 + 0.07 * rng.noise())
                if workout { hr = 136 + 5 * rng.noise(); rmssd = p.rmssd * 0.45 }
                // Load in the hours after a workout and late in the evening: HRV down, heart rate up.
                let afterWorkout = dayIndex % 2 == 0 && h > p.workoutHour && h <= p.workoutHour + 3
                let late = h >= 21 || h < 4
                if afterWorkout || late {
                    hr += 9 + 3 * rng.noise()
                    rmssd *= 0.62
                }
            }
            out.append(HourlyRecord(start: start, hr: (hr * 10).rounded() / 10, rmssd: (rmssd * 10).rounded() / 10, steps: steps, asleep: asleep))
        }
        return out
    }

    static func snapshot(now: Date, age: Int, sleepNeed: Double) -> MySnapshot {
        let recs = records(me, now: now)
        let out = Pipeline.run(recs, age: age, sleepNeed: sleepNeed)
        let last = out.rows.last
        let reading = LiveReading(time: now.addingTimeInterval(-4 * 60), hr: last?.hr, rmssd: last?.rmssd,
                                  rmssdTime: now.addingTimeInterval(-9 * 60), steps: last?.steps, hoursAwake: last?.hoursAwake)
        return MySnapshot(personLabel: "Sample person", state: last?.state ?? .unknown, stateBasis: last?.basis ?? .rules,
                          reading: reading, rows: out.rows, sleeps: out.sleeps, baseline: out.baseline,
                          usableHours: out.usableHours, restingHR: out.restingHR, isLive: true, asOf: now,
                          notes: ["Sample data: invented numbers, not a real person."])
    }

    static func teamBoard(now: Date, age: Int, sleepNeed: Double) -> TeamBoard {
        let people = team.map { alias, profile in
            TeamPerson(alias: alias, label: "Sample \(alias)",
                       rows: Pipeline.run(records(profile, now: now, hours: 72), age: age, sleepNeed: sleepNeed).rows)
        }
        return TeamBoard(people: people, isSample: true, fetchedAt: now)
    }
}
