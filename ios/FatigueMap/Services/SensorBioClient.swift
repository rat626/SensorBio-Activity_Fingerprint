import Foundation

/// How a request to the Sensor Bio REST API is authorised.
enum SensorBioAuth: Equatable {
    /// A key the wearer pasted in Settings. `userId` is sent as `user_id` when set
    /// (an organization key reads one member at a time).
    case apiKey(String, userId: String?)
    /// A per-user OAuth access token. It reads only its owner, so it takes no user id.
    case bearer(String)
}

/// Client for https://api.sensorbio.com, following web/lib/server/sensorbio.ts and the
/// OpenAPI document at https://developers.sensorbio.com/swagger_3_0.json.
///
/// Observed by the website's server code with a real key (Dec 5):
///  - /v1/biometrics is oldest-first after `last-timestamp` (ms); `bpm` is set, `hrv` is often 0.
///  - /v1/step/details?granularity=day gives hourly buckets whose `time` ends in Z but holds the local hour.
///  - /v1/sleep can return several sessions for one date.
struct SensorBioClient {
    static let api = URL(string: "https://api.sensorbio.com")!

    var auth: SensorBioAuth
    var session: URLSession = .shared

    struct Biometric: Equatable {
        var time: Date
        var bpm: Double
        var hrv: Double
    }

    func request(_ path: String, _ params: [String: String]) -> URLRequest {
        var comps = URLComponents(url: Self.api.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        var items = params.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        var req: URLRequest
        switch auth {
        case .apiKey(let key, let userId):
            if let userId, !userId.isEmpty { items.append(URLQueryItem(name: "user_id", value: userId)) }
            comps.queryItems = items
            req = URLRequest(url: comps.url!)
            req.setValue("APIKey \(key)", forHTTPHeaderField: "Authorization")
        case .bearer(let token):
            comps.queryItems = items
            req = URLRequest(url: comps.url!)
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.timeoutInterval = 12
        req.cachePolicy = .reloadIgnoringLocalCacheData
        return req
    }

    /// Returns the parsed JSON object, or nil for 204 and empty bodies.
    private func get(_ path: String, _ params: [String: String]) async throws -> [String: Any]? {
        let data: Data, resp: URLResponse
        do {
            (data, resp) = try await session.data(for: request(path, params))
        } catch {
            throw SourceError.network("Sensor Bio could not be reached.")
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 || status == 403 { throw SourceError.unauthorized }
        if status == 204 || data.isEmpty { return nil }
        guard (200..<300).contains(status) else { throw SourceError.badResponse("Sensor Bio answered \(status) for \(path).") }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// Seconds or milliseconds since 1970, whichever the field holds.
    static func date(_ any: Any?) -> Date? {
        guard let n = (any as? NSNumber)?.doubleValue, n > 0 else { return nil }
        return Date(timeIntervalSince1970: n < 1e11 ? n : n / 1000)
    }

    static func parseBiometrics(_ json: [String: Any]?) -> [Biometric] {
        ((json?["data"] as? [[String: Any]]) ?? []).compactMap { d in
            guard let t = date(d["timestamp"]) else { return nil }
            return Biometric(time: t, bpm: (d["bpm"] as? NSNumber)?.doubleValue ?? 0, hrv: (d["hrv"] as? NSNumber)?.doubleValue ?? 0)
        }
    }

    /// Readings after `since`, oldest first, following the cursor for up to `maxPages` pages.
    func biometrics(since: Date, maxPages: Int = 40) async throws -> [Biometric] {
        var all: [Biometric] = []
        var cursor = Int64(since.timeIntervalSince1970 * 1000)
        for _ in 0..<maxPages {
            let rows = Self.parseBiometrics(try await get("v1/biometrics", ["last-timestamp": String(cursor), "limit": "50"]))
            if rows.isEmpty { break }
            all.append(contentsOf: rows)
            let last = Int64((rows.map(\.time).max() ?? since).timeIntervalSince1970 * 1000)
            if last <= cursor || rows.count < 50 { break }
            cursor = last
        }
        return all.sorted { $0.time < $1.time }
    }

    static func parseSleep(_ json: [String: Any]?) -> [SleepEpisode] {
        ((json?["data"] as? [[String: Any]]) ?? []).compactMap { s in
            guard let start = date(s["sleep_onset"]) ?? date(s["start_timestamp"]),
                  let end = date(s["wakeup_time"]) ?? date(s["end_timestamp"]), end > start else { return nil }
            return SleepEpisode(start: start, end: end)
        }
    }

    /// Sleep sessions for a local wake date (YYYY-MM-DD). Empty when there are none.
    func sleep(date: String) async throws -> [SleepEpisode] {
        Self.parseSleep(try await get("v1/sleep", ["date": date]))
    }

    /// Hour of day (0 to 23) to steps, for one local date.
    static func parseSteps(_ json: [String: Any]?) -> [Int: Double] {
        let metrics = (json?["metrics"] as? [[String: Any]]) ?? []
        let steps = metrics.first { ($0["type"] as? String) == "Steps" || ($0["name"] as? String) == "Steps" }
        var out: [Int: Double] = [:]
        for p in (steps?["timeseries"] as? [[String: Any]]) ?? [] {
            // `time` ends in Z but holds the local hour, so the hour is read straight from the text.
            guard let time = p["time"] as? String, time.count >= 13,
                  let hour = Int(time.dropFirst(11).prefix(2)), (0..<24).contains(hour) else { continue }
            out[hour] = (p["value"] as? NSNumber)?.doubleValue ?? 0
        }
        return out
    }

    func steps(date: String) async throws -> [Int: Double] {
        Self.parseSteps(try await get("v1/step/details", ["date": date, "granularity": "day"]))
    }

    /// The wearer's birthday from GET /v1/user, when the token or key may read it.
    func birthday() async throws -> Date? {
        let json = try await get("v1/user", [:])
        guard let s = (json?["data"] as? [String: Any])?["birthday"] as? String else { return nil }
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.timeZone = TimeZone(identifier: "UTC")
        return f.date(from: s)
    }
}

/// Builds the "me" snapshot from the REST API: about three days of history for the
/// wearer's own baseline, then the newest reading on top.
actor SensorBioSource {
    private var cached: [SensorBioClient.Biometric] = []
    private var cachedFor: String?

    static let historyHours = 72

    func reset() { cached = []; cachedFor = nil }

    func load(client: SensorBioClient, identity: String, now: Date, age: Int, sleepNeed: Double,
              groupModerateHR: Double?, timeZone: TimeZone = .current) async throws -> MySnapshot {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        if cachedFor != identity { cached = []; cachedFor = identity }

        let windowStart = now.hourStart.addingTimeInterval(-Double(Self.historyHours - 1) * 3600)
        // First load: the whole window. After that: only what is newer than the last reading held.
        let since = cached.last.map { max($0.time, windowStart) } ?? windowStart
        let fresh = try await client.biometrics(since: since)
        let known = Set(cached.map(\.time))
        cached = (cached + fresh.filter { !known.contains($0.time) }).filter { $0.time >= windowStart }.sorted { $0.time < $1.time }

        let dayFormat = DateFormatter()
        dayFormat.calendar = cal
        dayFormat.timeZone = timeZone
        dayFormat.dateFormat = "yyyy-MM-dd"
        let days = (0...3).compactMap { cal.date(byAdding: .day, value: -$0, to: now) }
        var sleeps: [SleepEpisode] = []
        var stepsByDay: [String: [Int: Double]] = [:]
        var notes: [String] = []
        for day in days {
            let key = dayFormat.string(from: day)
            do { sleeps += try await client.sleep(date: key) } catch SourceError.unauthorized { throw SourceError.unauthorized } catch {}
            do { stepsByDay[key] = try await client.steps(date: key) } catch SourceError.unauthorized { throw SourceError.unauthorized } catch {}
        }
        sleeps = Array(Set(sleeps)).filter { $0.start < now }.sorted { $0.start < $1.start }
        if sleeps.isEmpty { notes.append("No sleep was returned for the last four days, so hours awake is not known.") }

        // The newest reading (web/lib/server/sensorbio.ts: fetchLiveReading).
        let withHR = cached.filter { $0.bpm > 0 }
        let newest = withHR.last
        let recent = newest.map { n in withHR.filter { $0.time >= n.time.addingTimeInterval(-15 * 60) } } ?? []
        let hrNow = recent.isEmpty ? nil : recent.map(\.bpm).reduce(0, +) / Double(recent.count)
        let newestHRV = cached.last { $0.hrv > 0 }
        let today = stepsByDay[dayFormat.string(from: now)]
        let hour = cal.component(.hour, from: now)
        let minute = cal.component(.minute, from: now)
        // Steps over about the last hour: this hour so far plus the unexpired share of the previous hour.
        let stepsNow: Double? = today.map { t in ((t[hour] ?? 0) + (hour > 0 ? (t[hour - 1] ?? 0) * (1 - Double(minute) / 60) : 0)).rounded() }
        let lastWake = sleeps.map(\.end).filter { $0 <= now }.max()
        let hoursAwake = lastWake.map { min(48, now.timeIntervalSince($0) / 3600) }

        // Hourly table for the baseline and the past-hours strip.
        var records: [HourlyRecord] = []
        for i in 0..<Self.historyHours {
            let start = windowStart.addingTimeInterval(Double(i) * 3600)
            let end = start.addingTimeInterval(3600)
            let mid = start.addingTimeInterval(1800)
            let inHour = cached.filter { $0.time >= start && $0.time < end }
            let hrs = inHour.map(\.bpm).filter { $0 > 0 }
            let hrvs = inHour.map(\.hrv).filter { $0 > 0 }
            let daySteps = stepsByDay[dayFormat.string(from: start)]
            records.append(HourlyRecord(start: start,
                                        hr: hrs.isEmpty ? nil : hrs.reduce(0, +) / Double(hrs.count),
                                        rmssd: hrvs.isEmpty ? nil : hrvs.reduce(0, +) / Double(hrvs.count),
                                        steps: daySteps.map { $0[cal.component(.hour, from: start)] ?? 0 },
                                        asleep: sleeps.contains { mid >= $0.start && mid < $0.end }))
        }
        // The current, unfinished hour is judged on the newest reading rather than a part-hour mean.
        if var last = records.last, !last.asleep {
            last.hr = (newest.map { now.timeIntervalSince($0.time) <= Science.staleReadingMinutes * 60 } ?? false) ? hrNow : nil
            last.rmssd = newestHRV?.hrv ?? last.rmssd
            last.steps = stepsNow ?? last.steps
            records[records.count - 1] = last
        }
        let out = Pipeline.run(records, age: age, sleepNeed: sleepNeed, groupModerateHR: groupModerateHR, timeZone: timeZone)

        guard let newest else {
            throw SourceError.noRecentReading("Sensor Bio returned no heart-rate readings for the last \(Self.historyHours) hours. Open the Sensor Bio app so the band syncs.")
        }
        if out.baseline == nil {
            notes.append("Only \(out.usableHours) usable waking hours so far. The app needs \(Science.minOwnHours) before it compares readings with your own averages; until then the state comes from movement and sleep timing only.")
        }
        if out.restingHR == nil {
            notes.append("Fewer than \(Science.minAsleepHoursForRest) hours of sleep with a heart rate, so your own resting heart rate is not known yet\(groupModerateHR == nil ? " and the heart-rate route to Active is off." : "; the group's Active line is used.")")
        }
        let reading = LiveReading(time: newest.time, hr: hrNow.map { ($0 * 10).rounded() / 10 }, rmssd: newestHRV?.hrv,
                                  rmssdTime: newestHRV?.time, steps: stepsNow, hoursAwake: hoursAwake)
        let last = out.rows.last
        return MySnapshot(personLabel: "You", state: last?.state ?? .unknown, stateBasis: last?.basis ?? .rules, reading: reading,
                          rows: out.rows, sleeps: sleeps, baseline: out.baseline, usableHours: out.usableHours,
                          restingHR: out.restingHR, isLive: true, asOf: now, notes: notes)
    }
}
