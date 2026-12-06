import Foundation

/// What the Sensor Bio SDK needs before `registerUser`: a single-use token (sbst_…, about
/// five minutes) and the organization id. Both come from the Fatigue Map website, which is
/// the only place the organization's SDK Key lives. Nothing here is ever stored or logged:
/// a token is fetched right before it is used and then dropped.
struct SDKToken: Equatable {
    var sdkToken: String
    var organizationId: String
    var expiresAt: Date
}

enum SDKTokenError: LocalizedError, Equatable {
    case noCode
    /// 401. The site's own message is shown as it is.
    case wrongCode(String?)
    /// 429.
    case slowDown(String?)
    /// 503: the server has no SDK Key or no pairing code set yet.
    case notSetUp(String?)
    /// 502: Sensor Bio refused or could not be reached. `status` is Sensor Bio's own HTTP status, when there was one.
    case upstream(String?, status: Int?)
    case badReply(String?)
    case unreachable

    var errorDescription: String? {
        switch self {
        case .noCode: return "Enter the pairing code first."
        case .wrongCode(let m): return m ?? "The pairing code is missing or wrong."
        case .slowDown(let m): return m ?? "Too many pairing attempts. Try again in a few minutes."
        case .notSetUp(let m): return "Pairing is not switched on on the server yet." + (m.map { " (\($0))" } ?? "")
        case .upstream(let m, let status):
            return (m ?? "Sensor Bio did not issue a pairing pass.") + " Sensor Bio status: \(status.map(String.init) ?? "none")."
        case .badReply(let m): return m ?? "The website's reply could not be read."
        case .unreachable: return "The Fatigue Map website could not be reached. Check the connection."
        }
    }
}

protocol SDKTokenProviding {
    func isEnabled() async -> Bool
    func mint(code: String) async throws -> SDKToken
}

/// The website's token route.
///   GET  /api/sdk/token                       {"enabled": true|false}
///   POST /api/sdk/token  x-pairing-code: …    {"sdk_token","organization_id","expires_at"}
///   errors {"error","message"}: 401 wrong code, 429, 502, 503
struct SDKTokenService: SDKTokenProviding {
    /// The one place the route's path is written.
    static let path = "api/sdk/token"
    static let codeHeader = "x-pairing-code"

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

    static func request(url: URL, code: String) -> URLRequest {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 20
        req.cachePolicy = .reloadIgnoringLocalCacheData   // a token is single use: never a cached one
        req.setValue(code, forHTTPHeaderField: codeHeader)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        return req
    }

    /// `now` is used only when the site sends no expiry: a token then counts as good for five minutes.
    static func parse(status: Int, data: Data, now: Date = Date()) throws -> SDKToken {
        struct Body: Decodable {
            var sdk_token: String?
            var organization_id: String?
            var expires_at: String?
            var message: String?
            var upstream_status: Int?
        }
        let body = try? JSONDecoder().decode(Body.self, from: data)
        switch status {
        case 200:
            guard let t = body?.sdk_token, !t.isEmpty, let org = body?.organization_id, !org.isEmpty else { throw SDKTokenError.badReply(nil) }
            return SDKToken(sdkToken: t, organizationId: org, expiresAt: FeedDate.parse(body?.expires_at) ?? now.addingTimeInterval(300))
        case 401: throw SDKTokenError.wrongCode(body?.message)
        case 429: throw SDKTokenError.slowDown(body?.message)
        case 503: throw SDKTokenError.notSetUp(body?.message)
        case 502: throw SDKTokenError.upstream(body?.message, status: body?.upstream_status)
        case 404: throw SDKTokenError.notSetUp(nil)
        default: throw SDKTokenError.badReply(body?.message ?? "The website answered \(status).")
        }
    }

    /// One request per call. The site counts every attempt, right or wrong, against a tight
    /// limit, so nothing in the app calls this in a loop: only a tap on Register does.
    func mint(code: String) async throws -> SDKToken {
        let code = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !code.isEmpty else { throw SDKTokenError.noCode }
        let data: Data, resp: URLResponse
        do { (data, resp) = try await session.data(for: Self.request(url: url, code: code)) } catch { throw SDKTokenError.unreachable }
        return try Self.parse(status: (resp as? HTTPURLResponse)?.statusCode ?? 0, data: data)
    }
}
