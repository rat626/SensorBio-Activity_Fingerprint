import Foundation

/// "Ask about my day": the request the phone sends to the Fatigue Map website, which adds
/// its fixed rules and asks Groq. The shape matches `web/lib/chat.ts` (ChatContext) and
/// `web/app/api/chat/route.ts` exactly. The server copies only these fields and drops
/// anything else.
///
/// No key of any kind is in the app: the Groq key lives on the website's server only.
/// Not sent: names, emails, ids, heart rate or HRV numbers.
struct ChatContext: Codable, Equatable {
    struct Now: Codable, Equatable {
        var state: String
        var sleepiness: Double?
        var reading_age_minutes: Double?
    }
    struct Hour: Codable, Equatable {
        var h: Int
        var state: String
        var sleepiness: Double?
    }
    struct Day: Codable, Equatable {
        var date: String
        var hours: [Hour]
    }
    struct Sleep: Codable, Equatable {
        var usual_bed_hour: Double?
        var usual_wake_hour: Double?
        var average_hours: Double?
        var nights: Int
    }
    struct Event: Codable, Equatable {
        var title: String
        var day: String
        var start: String
        var end: String
        var flagged: Bool
    }

    /// "You", or the alias the screen shows. Never a real name.
    var subject: String
    /// True when the screen shows sample data or a stored participant, not the reader.
    var sample: Bool
    var as_of: String
    var now: Now
    var headline: String?
    var advice: String?
    var evidence: [String]?
    var calendar_line: String?
    var day: Day?
    var sleep: Sleep?
    var events: [Event]?
}

struct ChatTurn: Codable, Equatable {
    var role: String   // "user" or "assistant"
    var content: String
}

struct ChatRequest: Codable, Equatable {
    var question: String
    var context: ChatContext
    var history: [ChatTurn]
}

struct ChatAnswer: Codable, Equatable {
    var answer: String
    var model: String?
}

enum ChatError: LocalizedError, Equatable {
    /// HTTP 429: too many questions, or Groq is busy.
    case slowDown
    case message(String)
    case unreachable

    var errorDescription: String? {
        switch self {
        case .slowDown: return "The assistant is busy. Try again in a minute."
        case .message(let m): return m
        case .unreachable: return "The assistant could not be reached. The numbers in the app are unaffected."
        }
    }
}

/// The states the website's chat route accepts (CHAT_STATES). "No clear state" is not one.
enum ChatLimits {
    static let states: Set<String> = ["asleep", "rested", "active", "recovering", "fatigued"]
    static let question = 400
    static let events = 12
    static let title = 80
    static let sentence = 400
    static let evidence = 4
    static let historyTurns = 6
}

protocol ChatService {
    /// Whether the assistant is set up on the server. False on any failure, so the entry stays hidden.
    func isEnabled() async -> Bool
    func ask(_ request: ChatRequest) async throws -> ChatAnswer
}

/// Talks to the website's chat route.
struct FatigueMapChat: ChatService {
    /// The one place the route's path is written.
    static let path = "api/chat"

    var base: URL
    var session: URLSession = .shared

    init(base: String = FeedClient.defaultBase) {
        self.base = URL(string: base.trimmingCharacters(in: .whitespacesAndNewlines)) ?? URL(string: FeedClient.defaultBase)!
    }

    var url: URL { base.appendingPathComponent(Self.path) }

    func isEnabled() async -> Bool {
        var req = URLRequest(url: url)
        req.timeoutInterval = 10
        req.cachePolicy = .reloadIgnoringLocalCacheData
        struct Body: Decodable { var enabled: Bool? }
        guard let (data, resp) = try? await session.data(for: req), (resp as? HTTPURLResponse)?.statusCode == 200,
              let body = try? JSONDecoder().decode(Body.self, from: data) else { return false }
        return body.enabled == true
    }

    static func urlRequest(url: URL, _ request: ChatRequest) throws -> URLRequest {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 40
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(request)
        return req
    }

    /// Turns the route's reply into an answer or the right error. 429 is always "try again in a minute".
    static func parse(status: Int, data: Data) throws -> ChatAnswer {
        struct Problem: Decodable { var message: String? }
        if status == 429 { throw ChatError.slowDown }
        if status == 200, let a = try? JSONDecoder().decode(ChatAnswer.self, from: data), !a.answer.isEmpty { return a }
        let message = (try? JSONDecoder().decode(Problem.self, from: data))?.message
        throw ChatError.message(message ?? "The assistant could not answer just now.")
    }

    func ask(_ request: ChatRequest) async throws -> ChatAnswer {
        let req = try Self.urlRequest(url: url, request)
        let data: Data, resp: URLResponse
        do { (data, resp) = try await session.data(for: req) } catch { throw ChatError.unreachable }
        return try Self.parse(status: (resp as? HTTPURLResponse)?.statusCode ?? 0, data: data)
    }
}

/// Builds the context from the same values the screens show. Nothing is worked out here.
enum ChatContextBuilder {
    private static func round1(_ x: Double?) -> Double? { x.flatMap { $0.isFinite ? ($0 * 10).rounded() / 10 : nil } }
    private static func cut(_ s: String, _ n: Int) -> String { String(s.prefix(n)) }

    static func formatter(_ format: String, _ tz: TimeZone) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = tz
        f.dateFormat = format
        return f
    }

    /// Nil when the current state is "No clear state": the assistant has nothing to explain then.
    static func build(subject: String, sample: Bool, state: BodyState, sleepiness: Double?, readingAgeMinutes: Double?,
                      asOf: Date, outlook: Outlook?, rows: [HourRow], habits: SleepHabits, recordedSleeps: [SleepEpisode],
                      events: [EventAdvice], calendarLine: String?, timeZone: TimeZone = .current) -> ChatContext? {
        guard ChatLimits.states.contains(state.rawValue) else { return nil }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = timeZone
        let dayF = formatter("yyyy-MM-dd", timeZone), timeF = formatter("h:mm a", timeZone)

        var ctx = ChatContext(subject: cut(subject, 40), sample: sample, as_of: formatter("EEE MMM d, h:mm a", timeZone).string(from: asOf),
                              now: .init(state: state.rawValue, sleepiness: round1(sleepiness), reading_age_minutes: round1(readingAgeMinutes)))
        if let o = outlook {
            ctx.headline = cut(o.headline, ChatLimits.sentence)
            ctx.advice = o.advice.map { cut($0, ChatLimits.sentence) }
            let ev = o.evidence.prefix(ChatLimits.evidence).map { cut($0, ChatLimits.sentence) }
            if !ev.isEmpty { ctx.evidence = Array(ev) }
        }
        if let calendarLine { ctx.calendar_line = cut(calendarLine, ChatLimits.sentence) }

        // The day on show, hour by hour (hours with no clear state are left out).
        let dayStart = cal.startOfDay(for: asOf)
        let hours = rows.filter { $0.start >= dayStart && $0.start < dayStart.addingTimeInterval(24 * 3600) && ChatLimits.states.contains($0.state.rawValue) }
            .map { ChatContext.Hour(h: cal.component(.hour, from: $0.start), state: $0.state.rawValue, sleepiness: round1($0.kss)) }
        if !hours.isEmpty { ctx.day = .init(date: dayF.string(from: asOf), hours: hours) }

        let main = recordedSleeps.filter { !$0.assumed && $0.hours >= Science.mainSleepHours }
        ctx.sleep = .init(usual_bed_hour: round1(habits.bedHour), usual_wake_hour: round1(habits.wakeHour),
                          average_hours: main.isEmpty ? nil : round1(main.map(\.hours).reduce(0, +) / Double(main.count)), nights: main.count)

        let list = events.prefix(ChatLimits.events).map {
            ChatContext.Event(title: cut($0.event.title, ChatLimits.title), day: dayF.string(from: $0.event.start),
                              start: timeF.string(from: $0.event.start), end: timeF.string(from: $0.event.end), flagged: $0.status == .highRisk)
        }
        if !list.isEmpty { ctx.events = Array(list) }
        return ctx
    }

    /// The last three answered exchanges, as the website sends them.
    static func history(_ log: [(question: String, answer: String?)]) -> [ChatTurn] {
        log.filter { $0.answer != nil }.suffix(3).flatMap {
            [ChatTurn(role: "user", content: cut($0.question, 800)), ChatTurn(role: "assistant", content: cut($0.answer ?? "", 800))]
        }
    }
}
