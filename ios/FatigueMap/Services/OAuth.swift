import AuthenticationServices
import Foundation
import UIKit

/// Per-user OAuth2 for the Sensor Bio REST API (authorization code grant).
///
///   authorize  https://auth.sensorbio.com/authorize?response_type=code&client_id=..&redirect_uri=..
///   token      POST https://auth.sensorbio.com/token, form-encoded
///              grant_type=authorization_code|refresh_token, client_id, client_secret, redirect_uri
///
/// The client id and secret are typed in by the user in Settings and kept in the
/// Keychain. They are never in the repository or the app bundle. Sensor Bio's docs say
/// a client secret belongs on a server; entering your own on your own phone is a
/// shortcut for a demo, and the README says so.
///
/// NOT VERIFIED: this flow has not been run, because no client id was available when
/// the app was built. The pure parts (URL building, code parsing, token expiry) are unit tested.
enum SensorBioOAuth {
    static let authorize = URL(string: "https://auth.sensorbio.com/authorize")!
    static let token = URL(string: "https://auth.sensorbio.com/token")!
    static let defaultRedirect = "fatiguemap://oauth"
    static let redirectDefaultsKey = "oauthRedirectURI"

    struct Config: Equatable {
        var clientId: String
        var clientSecret: String
        var redirectURI: String
    }

    static var redirectURI: String {
        let s = UserDefaults.standard.string(forKey: redirectDefaultsKey)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return s.isEmpty ? defaultRedirect : s
    }

    /// Nil until the user has entered a client id and secret.
    static var config: Config? {
        guard let id = Keychain.get(.oauthClientId), let secret = Keychain.get(.oauthClientSecret) else { return nil }
        return Config(clientId: id, clientSecret: secret, redirectURI: redirectURI)
    }

    static var isSignedIn: Bool { Keychain.has(.refreshToken) || Keychain.has(.accessToken) }

    static func signOut() {
        Keychain.set(.accessToken, nil)
        Keychain.set(.refreshToken, nil)
    }

    static func authorizeURL(_ config: Config, state: String) -> URL {
        var c = URLComponents(url: authorize, resolvingAgainstBaseURL: false)!
        c.queryItems = [
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "client_id", value: config.clientId),
            URLQueryItem(name: "redirect_uri", value: config.redirectURI),
            URLQueryItem(name: "state", value: state),
        ]
        return c.url!
    }

    /// The `code` from the address the browser was sent back to. Checks `state` when one is expected.
    static func code(fromRedirect url: URL, expectedState: String?) throws -> String {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        if let error = value("error") { throw SourceError.badResponse("Sensor Bio sign-in was refused: \(error).") }
        if let expectedState, let got = value("state"), got != expectedState {
            throw SourceError.badResponse("The sign-in answer did not match this request. Try again.")
        }
        guard let code = value("code"), !code.isEmpty else { throw SourceError.badResponse("The sign-in answer had no code.") }
        return code
    }

    static func formBody(_ fields: [(String, String)]) -> Data {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let s = fields.map { "\($0.0)=\($0.1.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&")
        return Data(s.utf8)
    }

    /// Expiry from the access token's `exp` claim. The docs say to trust this over `expires_in`.
    static func jwtExpiry(_ token: String) -> Date? {
        let parts = token.split(separator: ".")
        guard parts.count >= 2 else { return nil }
        var b64 = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b64.count % 4 != 0 { b64 += "=" }
        guard let data = Data(base64Encoded: b64),
              let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let exp = (json["exp"] as? NSNumber)?.doubleValue else { return nil }
        return Date(timeIntervalSince1970: exp)
    }

    private static func postToken(_ fields: [(String, String)]) async throws {
        var req = URLRequest(url: token)
        req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.httpBody = formBody(fields)
        req.timeoutInterval = 15
        let data: Data, resp: URLResponse
        do { (data, resp) = try await URLSession.shared.data(for: req) } catch {
            throw SourceError.network("Sensor Bio sign-in could not be reached.")
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        guard (200..<300).contains(status), let access = json?["access_token"] as? String else {
            if status == 400 || status == 401 { throw SourceError.unauthorized }
            throw SourceError.badResponse("Sensor Bio sign-in answered \(status).")
        }
        Keychain.set(.accessToken, access)
        if let refresh = json?["refresh_token"] as? String { Keychain.set(.refreshToken, refresh) }
    }

    static func exchange(code: String, config: Config) async throws {
        try await postToken([("grant_type", "authorization_code"), ("code", code), ("client_id", config.clientId),
                             ("client_secret", config.clientSecret), ("redirect_uri", config.redirectURI)])
    }

    /// A token that is good for at least another minute, refreshing it when needed.
    static func validAccessToken(now: Date = Date()) async throws -> String {
        if let access = Keychain.get(.accessToken), let exp = jwtExpiry(access), exp > now.addingTimeInterval(60) { return access }
        guard let config else { throw SourceError.notConfigured("Enter your OAuth client id and secret in Settings first.") }
        guard let refresh = Keychain.get(.refreshToken) else {
            if let access = Keychain.get(.accessToken), jwtExpiry(access) == nil { return access }   // no readable expiry: try it
            throw SourceError.notConfigured("Sign in to Sensor Bio in Settings.")
        }
        try await postToken([("grant_type", "refresh_token"), ("refresh_token", refresh), ("client_id", config.clientId),
                             ("client_secret", config.clientSecret), ("redirect_uri", config.redirectURI)])
        guard let access = Keychain.get(.accessToken) else { throw SourceError.unauthorized }
        return access
    }
}

/// Runs the browser part of the sign-in.
@MainActor
final class OAuthSession: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }

    /// Opens Sensor Bio's sign-in page and finishes the exchange. Only a custom-scheme
    /// redirect (the default fatiguemap://oauth) can be caught by the app; for an https
    /// redirect, use "Paste the address you were sent to" in Settings instead.
    func signIn() async throws {
        guard let config = SensorBioOAuth.config else {
            throw SourceError.notConfigured("Enter your OAuth client id and secret in Settings first.")
        }
        guard let scheme = URL(string: config.redirectURI)?.scheme, scheme != "https", scheme != "http" else {
            throw SourceError.notConfigured("The redirect address is a web address, which the app cannot catch. Sign in using the link below, then paste the address you were sent to.")
        }
        let state = UUID().uuidString
        let url = SensorBioOAuth.authorizeURL(config, state: state)
        let callback: URL = try await withCheckedThrowingContinuation { cont in
            let s = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { url, error in
                if let url { cont.resume(returning: url) }
                else { cont.resume(throwing: SourceError.badResponse((error as? ASWebAuthenticationSessionError)?.code == .canceledLogin ? "Sign-in was cancelled." : "Sign-in did not finish.")) }
            }
            s.presentationContextProvider = self
            s.prefersEphemeralWebBrowserSession = false
            self.session = s
            if !s.start() { cont.resume(throwing: SourceError.badResponse("The sign-in page could not be opened.")) }
        }
        try await SensorBioOAuth.exchange(code: SensorBioOAuth.code(fromRedirect: callback, expectedState: state), config: config)
    }
}
