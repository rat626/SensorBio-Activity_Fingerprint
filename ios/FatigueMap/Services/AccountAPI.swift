import Foundation

// The website's account routes, called with the signed-in person's session token
// (`Authorization: Bearer <token>`). Shapes follow web/app/api/account, /api/me/* and
// /api/teams/* as written; every field is read leniently. The token is never logged or stored
// here: it is asked for just before each request and dropped after it.

struct AccountLink: Decodable, Equatable {
    /// "oauth" or "email".
    var method: String?
    var linkedAt: Date?
    enum Keys: String, CodingKey { case method, linkedAt = "linked_at" }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        method = c.lenientString(.method)
        linkedAt = FeedDate.parse(c.lenientString(.linkedAt))
    }
}

struct AccountTeam: Decodable, Equatable, Identifiable {
    var key: String
    var name: String
    var role: String?
    var owner: String?
    var people: Int?
    var id: String { key }
    enum Keys: String, CodingKey { case key, name, role, owner, people }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        key = c.lenientString(.key) ?? ""
        name = c.lenientString(.name) ?? "Team"
        role = c.lenientString(.role)
        owner = c.lenientString(.owner)
        people = c.lenientDouble(.people).map { Int($0) }
    }
}

/// GET /api/account.
struct AccountInfo: Decodable, Equatable {
    /// False when the website has no sign-in set up.
    var auth: Bool
    var signedIn: Bool
    var name: String?
    var link: AccountLink?
    var age: Int?
    var mode: AppMode?
    var teams: [AccountTeam]
    var invites: [AccountTeam]
    /// Names the signed-in person gave to team members, by id ("s:<alias>@<team id>" for a
    /// sample member, "u:<user id>@<team id>" for a real one). For this person's eyes only:
    /// held in memory while signed in, never stored on the phone.
    var nicknames: [String: String]

    enum Keys: String, CodingKey { case auth, signedIn, name, link, age, mode, teams, invites, nicknames }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        auth = c.lenientBool(.auth) ?? false
        signedIn = c.lenientBool(.signedIn) ?? false
        name = c.lenientString(.name)
        link = c.lenient(.link)
        age = c.lenientDouble(.age).flatMap { $0 == $0.rounded() && $0 >= Double(AgeRule.minAge) && $0 <= Double(AgeRule.maxAge) ? Int($0) : nil }
        mode = c.lenientString(.mode).flatMap(AppMode.init(rawValue:))
        teams = c.lenientArray(.teams, of: AccountTeam.self).filter { !$0.key.isEmpty }
        invites = c.lenientArray(.invites, of: AccountTeam.self).filter { !$0.key.isEmpty }
        nicknames = AccountNames.clean((try? c.decode([String: String].self, forKey: .nicknames)) ?? [:])
    }
}

/// The website's rules for nickname ids and sample members (web/lib/nicknames.ts).
enum AccountNames {
    static let maxLength = 30
    static let maxSamples = 12

    /// The last 12 hex characters of a team key.
    static func teamId(of key: String) -> String? {
        guard let r = key.range(of: "-[a-f0-9]{12}$", options: .regularExpression) else { return nil }
        return String(key[r].dropFirst())
    }

    static func sampleId(alias: String, teamKey: String) -> String? { teamId(of: teamKey).map { "s:\(alias)@\($0)" } }
    static func memberId(user: String, teamKey: String) -> String? { teamId(of: teamKey).map { "u:\(user)@\($0)" } }

    /// Well-formed ids with a non-empty, one-line name of at most `maxLength` characters.
    static func clean(_ raw: [String: String]) -> [String: String] {
        var out: [String: String] = [:]
        for (id, name) in raw {
            guard id.range(of: "^[su]:[^@]+@[a-f0-9]{12}$", options: .regularExpression) != nil else { continue }
            let one = name.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
            let cut = String(one.prefix(maxLength)).trimmingCharacters(in: .whitespaces)
            if !cut.isEmpty { out[id] = cut }
        }
        return out
    }

    /// Sample aliases a team may hold: well formed, no repeats, at most `maxSamples`.
    static func samples(_ raw: [String]) -> [String] {
        var out: [String] = []
        for a in raw where a.range(of: "^[A-Za-z0-9_-]{1,12}$", options: .regularExpression) != nil && !out.contains(a) { out.append(a) }
        return Array(out.prefix(maxSamples))
    }
}

/// GET /api/teams/<key>: only the part the phone uses, the stored participants the owner added.
struct AccountTeamDetail: Decodable, Equatable {
    var samples: [String]
    enum Keys: String, CodingKey { case samples }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        samples = AccountNames.samples((try? c.decode([String].self, forKey: .samples)) ?? [])
    }
}

/// GET /api/me/timeline: the signed-in person's own hourly rows from their linked band.
struct AccountTimeline: Decodable, Equatable {
    var name: String?
    var asOf: Date?
    var rows: [HourRow]
    var readingAgeMinutes: Double?
    var hrModerate: Double?

    enum Keys: String, CodingKey { case name, rows, asOf = "as_of", readingAgeMinutes = "reading_age_minutes", hrModerate = "hr_moderate" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        name = c.lenientString(.name)
        asOf = FeedDate.parse(c.lenientString(.asOf))
        rows = c.lenientArray(.rows, of: FeedTimelineRow.self).compactMap(\.hourRow).sorted { $0.start < $1.start }
        readingAgeMinutes = c.lenientDouble(.readingAgeMinutes)
        hrModerate = c.lenientDouble(.hrModerate)
    }
}

/// GET /api/teams/<key>/board: today's hourly states for each member. Teammates' rows
/// carry the state only; the website sends no heart numbers for them.
struct AccountBoard: Decodable, Equatable {
    struct Member: Decodable, Equatable, Identifiable {
        var id: String
        /// The name the member chose on the website. Shown to team members only.
        var name: String
        var role: String?
        var you: Bool
        var linked: Bool
        var rows: [HourRow]
        var readingAgeMinutes: Double?
        var error: String?

        enum Keys: String, CodingKey { case id, name, role, you, linked, rows, error, readingAgeMinutes = "reading_age_minutes" }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            id = c.lenientString(.id) ?? UUID().uuidString
            name = c.lenientString(.name) ?? "Member"
            role = c.lenientString(.role)
            you = c.lenientBool(.you) ?? false
            linked = c.lenientBool(.linked) ?? false
            rows = c.lenientArray(.rows, of: FeedTimelineRow.self).compactMap(\.hourRow).sorted { $0.start < $1.start }
            readingAgeMinutes = c.lenientDouble(.readingAgeMinutes)
            error = c.lenientString(.error)
        }
    }

    var key: String?
    var name: String?
    var members: [Member]

    enum Keys: String, CodingKey { case key, name, members }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        key = c.lenientString(.key)
        name = c.lenientString(.name)
        members = c.lenientArray(.members)
    }
}

/// GET /api/app/config: the publishable key the app signs in with. Publishable keys are
/// public by design; the secret key never leaves the website.
struct AppConfig: Decodable, Equatable {
    var clerkPublishableKey: String?
    enum Keys: String, CodingKey { case clerkPublishableKey = "clerk_publishable_key" }
    init(from decoder: Decoder) throws {
        clerkPublishableKey = try decoder.container(keyedBy: Keys.self).lenientString(.clerkPublishableKey)
    }

    /// Only a well-formed publishable key is ever used: "pk_test_" or "pk_live_" followed by
    /// the base64 of the sign-in service's host name and a "$" (the check Clerk's SDK makes).
    /// A secret key (sk_...) or an unfilled build setting is refused.
    static func usableKey(_ raw: String?) -> String? {
        guard let key = raw?.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        guard let prefix = ["pk_test_", "pk_live_"].first(where: { key.hasPrefix($0) }) else { return nil }
        var body = String(key.dropFirst(prefix.count)).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while body.count % 4 != 0 { body += "=" }
        guard let data = Data(base64Encoded: body), let decoded = String(data: data, encoding: .utf8), decoded.hasSuffix("$") else { return nil }
        let host = decoded.dropLast()
        guard host.contains("."), host.allSatisfy({ !"$/?#@:% ".contains($0) }), URL(string: "https://\(host)")?.host != nil else { return nil }
        return key
    }
}

enum AccountError: LocalizedError, Equatable {
    /// 401: the website did not accept the session.
    case signedOut(String?)
    /// 409 not_linked: no band is linked to this account.
    case notLinked(String?)
    /// 503: sign-in is not set up on the website.
    case notSetUp(String?)
    case server(status: Int, message: String?)
    case unreachable
    case badReply

    var errorDescription: String? {
        switch self {
        case .signedOut(let m): return m ?? "The website did not accept this sign-in. Sign out and sign in again."
        case .notLinked(let m): return m ?? "Link your Sensor Bio band on the website first."
        case .notSetUp(let m): return m ?? "Sign-in is not set up on the website."
        case .server(let status, let m): return m ?? "The website answered \(status)."
        case .unreachable: return "The Vigil website could not be reached."
        case .badReply: return "The website's answer could not be read."
        }
    }
}

struct AccountClient {
    static let accountPath = "api/account"
    static let modePath = "api/me/mode"
    static let agePath = "api/me/age"
    static let timelinePath = "api/me/timeline"
    static let teamsPath = "api/teams"
    static let configPath = "api/app/config"
    /// Link by the account's verified email. The browser sign-in routes next to it
    /// (/api/sensorbio/connect and /callback) are for the website only and are never called here.
    static let linkPath = "api/sensorbio/link"

    var base: URL
    /// Asked for before every request. Throws when there is no session.
    var token: () async throws -> String
    var session: URLSession = .shared

    init(base: String, token: @escaping () async throws -> String) {
        self.base = URL(string: base.trimmingCharacters(in: .whitespacesAndNewlines)) ?? URL(string: FeedClient.defaultBase)!
        self.token = token
    }

    static func request(base: URL, path: String, method: String = "GET", token: String?, body: Data? = nil, timeout: TimeInterval = 20) -> URLRequest {
        var req = URLRequest(url: base.appendingPathComponent(path))
        req.httpMethod = method
        req.timeoutInterval = timeout
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.httpBody = body
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return req
    }

    private struct Failure: Decodable { var error: String?; var message: String? }

    /// Turns a status and a body into a value or a plain error. The routes answer errors as
    /// { "error": code, "message": text }.
    static func parse<T: Decodable>(_ type: T.Type, status: Int, data: Data) throws -> T {
        if (200..<300).contains(status) {
            guard let value = try? JSONDecoder().decode(T.self, from: data) else { throw AccountError.badReply }
            return value
        }
        let failure = try? JSONDecoder().decode(Failure.self, from: data)
        switch (status, failure?.error) {
        case (401, _): throw AccountError.signedOut(failure?.message)
        case (409, "not_linked"): throw AccountError.notLinked(failure?.message)
        case (503, _): throw AccountError.notSetUp(failure?.message)
        default: throw AccountError.server(status: status, message: failure?.message)
        }
    }

    private func send<T: Decodable>(_ type: T.Type, path: String, method: String = "GET", body: Data? = nil, timeout: TimeInterval = 20) async throws -> T {
        let token = try await self.token()
        let req = Self.request(base: base, path: path, method: method, token: token, body: body, timeout: timeout)
        let data: Data, resp: URLResponse
        do { (data, resp) = try await session.data(for: req) } catch { throw AccountError.unreachable }
        return try Self.parse(type, status: (resp as? HTTPURLResponse)?.statusCode ?? 0, data: data)
    }

    func account() async throws -> AccountInfo { try await send(AccountInfo.self, path: Self.accountPath) }

    private struct ModeAnswer: Decodable { var mode: String? }
    private struct AgeAnswer: Decodable { var age: Double? }

    func putMode(_ mode: AppMode) async throws {
        _ = try await send(ModeAnswer.self, path: Self.modePath, method: "PUT", body: Self.modeBody(mode))
    }

    func putAge(_ age: Int) async throws {
        _ = try await send(AgeAnswer.self, path: Self.agePath, method: "PUT", body: Self.ageBody(age))
    }

    static func modeBody(_ mode: AppMode) -> Data { Data(#"{"mode":"\#(mode.rawValue)"}"#.utf8) }
    static func ageBody(_ age: Int) -> Data { Data(#"{"age":\#(age)}"#.utf8) }

    /// Reading a band through Sensor Bio can be slow, so this waits longer.
    func timeline() async throws -> AccountTimeline { try await send(AccountTimeline.self, path: Self.timelinePath, timeout: 90) }

    private struct LinkAnswer: Decodable {
        var link: AccountLink?
        enum Keys: String, CodingKey { case link }
        init(from decoder: Decoder) throws { link = try decoder.container(keyedBy: Keys.self).lenient(.link) }
    }

    /// POST /api/sensorbio/link: finds the person's Sensor Bio band by the email they verified at sign-up.
    func linkByEmail() async throws -> AccountLink? {
        try await send(LinkAnswer.self, path: Self.linkPath, method: "POST", timeout: 60).link
    }

    func board(key: String) async throws -> AccountBoard {
        // A team key is letters, digits and one hyphen (web/lib/server/account.ts KEY_RE); anything else is refused here.
        guard key.range(of: "^[A-Za-z0-9]+-[a-f0-9]{12}$", options: .regularExpression) != nil else { throw AccountError.badReply }
        return try await send(AccountBoard.self, path: "\(Self.teamsPath)/\(key)/board", timeout: 60)
    }

    /// The aliases of the stored participants the team's owner added to it.
    func samples(key: String) async throws -> [String] {
        guard key.range(of: "^[A-Za-z0-9]+-[a-f0-9]{12}$", options: .regularExpression) != nil else { throw AccountError.badReply }
        return try await send(AccountTeamDetail.self, path: "\(Self.teamsPath)/\(key)").samples
    }

    /// The publishable key from the website, if it has the config route. No token is sent.
    static func fetchConfig(base: String, session: URLSession = .shared) async -> AppConfig? {
        guard let url = URL(string: base.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        let req = request(base: url, path: configPath, token: nil, timeout: 8)
        guard let (data, resp) = try? await session.data(for: req), (resp as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONDecoder().decode(AppConfig.self, from: data)
    }
}

/// What to do with one setting (mode or age) when the phone and the account are compared.
enum SyncStep<Value: Equatable>: Equatable {
    /// Use the account's value on the phone.
    case takeAccount(Value)
    /// Send the phone's value to the account.
    case pushPhone(Value)
    case nothing
}

/// The rule, the same for mode and age:
///   on sign-in  take the account's value if it has one; otherwise push the phone's, but only
///               if the person actually chose it on the phone (a default is never pushed);
///   afterwards  a change made on the phone is pushed.
enum AccountSync {
    static func onSignIn<V: Equatable>(account: V?, phone: V, phoneWasChosen: Bool) -> SyncStep<V> {
        if let account { return account == phone ? .nothing : .takeAccount(account) }
        return phoneWasChosen ? .pushPhone(phone) : .nothing
    }

    /// `lastSynced` is the value the phone and the account last agreed on.
    static func onPhoneChange<V: Equatable>(new: V, lastSynced: V?, signedIn: Bool) -> SyncStep<V> {
        signedIn && new != lastSynced ? .pushPhone(new) : .nothing
    }
}
