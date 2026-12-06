import Foundation

/// One value from the band at one moment.
struct BandSample: Equatable {
    var time: Date
    var value: Double
}

/// What the Sensor Bio SDK hands over, in plain types, so the mapping below can be tested
/// without the SDK or a band.
struct BandHistory: Equatable {
    /// Heart rate, bpm (SDK: getHRPoints).
    var hr: [BandSample] = []
    /// rMSSD, ms (SDK: getHRVPoints, "rMSSD in ms").
    var hrv: [BandSample] = []
    /// Steps per stored interval (SDK: getStepsPoints). Nil when the read failed, which is
    /// different from an empty day.
    var steps: [BandSample]? = nil
    /// Sleeps (SDK: getSleepSessions).
    var sleeps: [SleepEpisode] = []
}

/// Turns band readings into the same hourly table every other source uses, then runs the
/// same pipeline. Nothing is invented: an hour with no heart rate or no HRV stays empty,
/// and the notes say what the states could and could not use.
enum BandMapping {
    static let historyHours = 72

    /// The SDK documents these as epoch milliseconds. Seconds are accepted too, in case a
    /// field is not what the docs say.
    static func date(epoch: Int64) -> Date {
        Date(timeIntervalSince1970: epoch > 100_000_000_000 ? Double(epoch) / 1000 : Double(epoch))
    }

    static func records(_ h: BandHistory, now: Date, hours: Int = historyHours) -> [HourlyRecord] {
        let end = now.hourStart
        return (0..<hours).reversed().map { i in
            let start = end.addingTimeInterval(-Double(i) * 3600)
            let stop = start.addingTimeInterval(3600)
            let mid = start.addingTimeInterval(1800)
            func mean(_ xs: [BandSample]) -> Double? {
                let v = xs.filter { $0.time >= start && $0.time < stop && $0.value > 0 }.map(\.value)
                return v.isEmpty ? nil : v.reduce(0, +) / Double(v.count)
            }
            let steps = h.steps.map { $0.filter { $0.time >= start && $0.time < stop }.map(\.value).reduce(0, +) }
            return HourlyRecord(start: start, hr: mean(h.hr), rmssd: mean(h.hrv), steps: steps,
                                asleep: h.sleeps.contains { mid >= $0.start && mid < $0.end })
        }
    }

    /// - Parameters:
    ///   - liveHR / liveHRV: the newest values from the Bluetooth stream, if any arrived.
    static func snapshot(_ h: BandHistory, liveHR: BandSample?, liveHRV: BandSample?, now: Date, age: Int, sleepNeed: Double,
                         groupModerateHR: Double?, timeZone: TimeZone = .current) throws -> MySnapshot {
        let stale = Science.staleReadingMinutes * 60
        let newestStored = h.hr.filter { $0.value > 0 && $0.time <= now }.max { $0.time < $1.time }
        let hrNow = [liveHR, newestStored].compactMap { $0 }.max { $0.time < $1.time }
        guard let hrNow else {
            throw SourceError.noRecentReading("The band is paired but has not delivered a heart rate yet. Keep the app open with the band nearby while it syncs.")
        }
        let hrvNow = [liveHRV, h.hrv.filter { $0.value > 0 && $0.time <= now }.max { $0.time < $1.time }].compactMap { $0 }.max { $0.time < $1.time }

        var records = records(h, now: now)
        // The current, unfinished hour is judged on the newest reading rather than a part-hour mean.
        if var last = records.last, !last.asleep {
            last.hr = now.timeIntervalSince(hrNow.time) <= stale ? hrNow.value : nil
            if let v = hrvNow, now.timeIntervalSince(v.time) <= stale { last.rmssd = v.value }
            records[records.count - 1] = last
        }
        let out = Pipeline.run(records, age: age, sleepNeed: sleepNeed, groupModerateHR: groupModerateHR, timeZone: timeZone)

        var notes = ["Read from the band over Bluetooth by the Sensor Bio SDK. The state is worked out on this phone."]
        if h.hrv.isEmpty && liveHRV == nil {
            notes.append("The band has given no HRV yet. Rested, Recovering and Fatigued need HRV, so only Active and the sleep-timing states can show until it does.")
        }
        if h.steps == nil { notes.append("Steps could not be read from the band, so the steps route to Active is off.") }
        if h.sleeps.isEmpty { notes.append("No sleep has come from the band yet, so hours awake is not known.") }
        if out.baseline == nil {
            notes.append("Only \(out.usableHours) usable waking hours so far. The app needs \(Science.minOwnHours) before it compares readings with your own averages; until then the state comes from movement and sleep timing only.")
        }
        let lastWake = h.sleeps.map(\.end).filter { $0 <= now }.max()
        let stepsNow = records.last?.steps
        let reading = LiveReading(time: hrNow.time, hr: (hrNow.value * 10).rounded() / 10, rmssd: hrvNow?.value, rmssdTime: hrvNow?.time,
                                  steps: stepsNow, hoursAwake: lastWake.map { min(48, now.timeIntervalSince($0) / 3600) })
        let last = out.rows.last
        return MySnapshot(personLabel: "You", state: last?.state ?? .unknown, stateBasis: last?.basis ?? .rules, reading: reading,
                          rows: out.rows, sleeps: h.sleeps.filter { $0.start < now }.sorted { $0.start < $1.start },
                          baseline: out.baseline, usableHours: out.usableHours, restingHR: out.restingHR, isLive: true, asOf: now, notes: notes)
    }
}
