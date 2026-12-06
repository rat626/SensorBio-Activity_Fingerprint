import Foundation

/// Reads the Vigil website: the live route and the public data files.
/// The site only ever sends aliases ("Participant A", "Live"), never names.
struct FeedClient {
    static let defaultBase = "https://fatigue-map-gamma.vercel.app"

    var base: URL
    var session: URLSession = .shared

    init(base: String = FeedClient.defaultBase) {
        self.base = URL(string: base.trimmingCharacters(in: .whitespacesAndNewlines)) ?? URL(string: FeedClient.defaultBase)!
    }

    private func get(_ path: String, timeout: TimeInterval = 15) async throws -> (Data, Int) {
        var req = URLRequest(url: base.appendingPathComponent(path))
        req.timeoutInterval = timeout
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, resp) = try await session.data(for: req)
            return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            throw SourceError.network("The Vigil site could not be reached.")
        }
    }

    /// GET /api/now. Throws with the site's own message when live mode has nothing to show.
    func now() async throws -> FeedNow {
        let (data, status) = try await get("api/now")
        let body = try? JSONDecoder().decode(FeedNow.self, from: data)
        guard status == 200, let body else {
            let msg = body?.message ?? "The live route answered \(status)."
            if status == 404 { throw SourceError.noRecentReading(msg) }
            if status == 503 { throw SourceError.notConfigured(msg) }
            throw SourceError.badResponse(msg)
        }
        return body
    }

    func timeline() async throws -> [String: [FeedTimelineRow]] {
        let (data, status) = try await get("data/timeline.json", timeout: 30)
        guard status == 200, let body = try? JSONDecoder().decode([String: [FeedTimelineRow]].self, from: data) else {
            throw SourceError.badResponse("timeline.json could not be read (status \(status)).")
        }
        return body
    }

    func people() async throws -> [FeedPerson] {
        let (data, status) = try await get("data/people.json")
        guard status == 200, let body = try? JSONDecoder().decode([FeedPerson].self, from: data) else {
            throw SourceError.badResponse("people.json could not be read (status \(status)).")
        }
        return body
    }

    func map() async throws -> FeedMap {
        let (data, status) = try await get("data/map.json")
        guard status == 200, let body = try? JSONDecoder().decode(FeedMap.self, from: data) else {
            throw SourceError.badResponse("map.json could not be read (status \(status)).")
        }
        return body
    }

    /// The engine's body signals and own normal ranges, by alias. Nil when the site does not
    /// serve the file yet (404) or it cannot be read: the screens then say "not available yet".
    func signals() async -> SignalsFile? {
        guard let (data, status) = try? await get("data/signals.json", timeout: 30), status == 200 else { return nil }
        return SignalsFile.decode(data)
    }

    /// The team board: every person in timeline.json, labelled from people.json.
    func team() async throws -> (TeamBoard, [FeedPerson]) {
        async let t = timeline()
        async let p = people()
        let (timeline, people) = try await (t, p)
        let labels = Dictionary(people.map { ($0.alias, $0.displayLabel) }, uniquingKeysWith: { a, _ in a })
        let list = timeline.keys.sorted().map { alias in
            TeamPerson(alias: alias,
                       label: labels[alias] ?? (alias.count <= 2 ? "Participant \(alias)" : alias),
                       rows: (timeline[alias] ?? []).compactMap(\.hourRow).sorted { $0.start < $1.start })
        }
        return (TeamBoard(people: list, isSample: false, fetchedAt: Date()), people)
    }
}
