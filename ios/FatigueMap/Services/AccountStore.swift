import Foundation
import SwiftUI

/// What the account screens need from the website. AccountClient is the real one.
protocol AccountBackend {
    func account() async throws -> AccountInfo
    func putMode(_ mode: AppMode) async throws
    func putAge(_ age: Int) async throws
    func timeline() async throws -> AccountTimeline
    func board(key: String) async throws -> AccountBoard
    func samples(key: String) async throws -> [String]
    func linkByEmail() async throws -> AccountLink?
}

extension AccountClient: AccountBackend {}

/// Optional sign-in. Signed out, or with sign-in not set up, this object does nothing and the
/// rest of the app behaves exactly as it does without it. Every failure here ends as a short
/// note for the Settings and Team screens; none of it can stop the app from starting.
///
/// The session itself is held by Clerk's SDK in this phone's Keychain (ClerkBridge.swift).
/// Nothing here stores or logs a token.
@MainActor
final class AccountStore: ObservableObject {
    enum Setup: Equatable { case checking, notSetUp, ready }

    /// The Settings picker value for "the person the Now and My day screens follow".
    static let feedPersonTag = "account"
    private static let cachedKeyDefault = "clerkPublishableKey"
    private static let teamDefault = "accountTeam"

    @Published private(set) var setup: Setup = .checking
    @Published private(set) var signedIn = false
    @Published private(set) var email: String?
    /// The newest answer of GET /api/account for the signed-in person.
    @Published private(set) var info: AccountInfo?
    @Published private(set) var busy = false
    /// True while Clerk's sign-in screen is up.
    @Published var showSignIn = false
    /// A short plain note when something to do with the account did not work.
    @Published private(set) var note: String?
    /// The team whose board the Team screens show; nil for the public snapshot.
    @Published var teamKey: String? {
        didSet {
            guard teamKey != oldValue else { return }
            UserDefaults.standard.set(teamKey, forKey: Self.teamDefault)
            board = nil; members = []; samples = []; boardNote = nil
            Task { await loadBoard() }
        }
    }
    @Published private(set) var board: TeamBoard?
    @Published private(set) var members: [AccountBoard.Member] = []
    /// Aliases of stored participants the owner added to the chosen team. Empty when unknown.
    @Published private(set) var samples: [String] = []
    @Published private(set) var boardNote: String?
    @Published private(set) var boardLoading = false
    /// True for the invented account used for screenshots (launch argument `-accountSample YES`).
    @Published private(set) var isSample = false

    weak var model: AppModel?
    private var backend: AccountBackend?
    private var userId: String?
    private var base = FeedClient.defaultBase
    private var started = false
    /// The values the phone and the account last agreed on.
    private var lastMode: AppMode?
    private var lastAge: Int?
    private var agePush: Task<Void, Never>?

    var hasLinkedBand: Bool { signedIn && info?.link != nil }
    var teams: [AccountTeam] { signedIn ? info?.teams ?? [] : [] }
    var team: AccountTeam? { teams.first { $0.key == teamKey } }

    // MARK: Starting

    /// Called once when the app starts. Returns quickly when a key is already known; the
    /// website is asked for the key in the background and never waited for by any screen.
    func start(base: String) async {
        guard !started else { return }
        started = true
        self.base = base
        let defaults = UserDefaults.standard

        // Unit tests run inside the app: they never start sign-in or touch the network for it.
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil {
            setup = .notSetUp
            return
        }

        if defaults.bool(forKey: "accountSample") {
            isSample = true
            backend = SampleAccountBackend()
            setup = .ready
            signedIn = true
            email = "sample@example.com"
            teamKey = defaults.string(forKey: Self.teamDefault)
            await sync()
            return
        }

        // A key from an earlier launch or from the build settings starts sign-in at once, so
        // a signed-in person stays signed in with no network.
        let bundled = Bundle.main.object(forInfoDictionaryKey: "FMClerkPublishableKey") as? String
        if ClerkBridge.start(publishableKey: defaults.string(forKey: Self.cachedKeyDefault)) || ClerkBridge.start(publishableKey: bundled) {
            becomeReady()
        }
        let fetched = AppConfig.usableKey(await AccountClient.fetchConfig(base: base)?.clerkPublishableKey)
        if let fetched {
            defaults.set(fetched, forKey: Self.cachedKeyDefault)
            if ClerkBridge.start(publishableKey: fetched) { becomeReady() }
        }
        if setup == .checking { setup = .notSetUp }
    }

    private func becomeReady() {
        guard setup != .ready else { return }
        setup = .ready
        ClerkBridge.watch { [weak self] in self?.sessionChanged() }
        sessionChanged()
    }

    /// Clerk's state changed: someone signed in, signed out, or the session finished loading.
    private func sessionChanged() {
        email = ClerkBridge.email
        let id = ClerkBridge.userId
        guard id != userId else { return }
        userId = id
        if id != nil {
            signedIn = true
            backend = AccountClient(base: base, token: { try await ClerkBridge.token() })
            teamKey = UserDefaults.standard.string(forKey: Self.teamDefault)
            Task { await sync() }
        } else {
            clear()
        }
    }

    private func clear() {
        signedIn = false
        email = nil
        info = nil
        backend = nil
        userId = nil
        lastMode = nil
        lastAge = nil
        note = nil
        teamKey = nil
        samples = []
        if model?.feedPerson == Self.feedPersonTag { model?.feedPerson = "live" }
    }

    // MARK: Sync

    /// Reads the account and settles mode and age by the rule in AccountSync.
    func sync() async {
        guard let backend, signedIn, let model else { return }
        busy = true
        defer { busy = false }
        do {
            let info = try await backend.account()
            guard info.signedIn else {
                self.info = nil
                note = info.auth ? "The website did not recognise this sign-in. The app carries on as if signed out. Try signing out and in again."
                                 : "Sign-in is not set up on the website. The app carries on as if signed out."
                return
            }
            self.info = info
            note = nil

            switch AccountSync.onSignIn(account: info.mode, phone: model.mode,
                                        phoneWasChosen: UserDefaults.standard.object(forKey: AppMode.defaultsKey) != nil) {
            case .takeAccount(let mode): lastMode = mode; model.mode = mode
            case .pushPhone(let mode): try await backend.putMode(mode); lastMode = mode
            case .nothing: lastMode = info.mode
            }
            switch AccountSync.onSignIn(account: info.age, phone: model.age, phoneWasChosen: model.ageConfirmed) {
            case .takeAccount(let age): lastAge = age; model.age = age; model.ageConfirmed = true
            case .pushPhone(let age): try await backend.putAge(age); lastAge = age
            case .nothing: lastAge = info.age
            }

            if let key = teamKey, !info.teams.contains(where: { $0.key == key }) { teamKey = nil }
            if teamKey != nil, board == nil { await loadBoard() }
        } catch {
            note = "Your account could not be read just now (\(Self.words(error))) Everything else works as if you were signed out."
        }
    }

    /// The person changed the mode on the phone.
    func phoneChanged(mode: AppMode) {
        guard case .pushPhone(let mode) = AccountSync.onPhoneChange(new: mode, lastSynced: lastMode, signedIn: signedIn), let backend else { return }
        Task {
            do { try await backend.putMode(mode); lastMode = mode; note = nil }
            catch { note = "Your choice is saved on this phone, but could not be saved to your account (\(Self.words(error)))" }
        }
    }

    /// The person changed their age on the phone. Waits a moment so stepping through ages sends one request.
    func phoneChanged(age: Int) {
        guard case .pushPhone(let age) = AccountSync.onPhoneChange(new: age, lastSynced: lastAge, signedIn: signedIn), let backend else { return }
        agePush?.cancel()
        agePush = Task {
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            guard !Task.isCancelled else { return }
            do { try await backend.putAge(age); lastAge = age; note = nil }
            catch { note = "Your age is saved on this phone, but could not be saved to your account (\(Self.words(error)))" }
        }
    }

    // MARK: The person's own data, and their teams

    func timeline() async throws -> AccountTimeline {
        guard let backend, signedIn else { throw AccountError.signedOut("You are not signed in.") }
        return try await backend.timeline()
    }

    /// Links the band registered under the account's verified email, then reads the account again.
    func linkByEmail() async {
        guard let backend, signedIn else { return }
        busy = true
        do {
            _ = try await backend.linkByEmail()
            busy = false
            await sync()
            if note == nil, info?.link == nil { note = "No band was found under your account's email. Link it on the website instead." }
        } catch {
            busy = false
            note = "Your band could not be linked (\(Self.words(error))) You can also link it on the website."
        }
    }

    func loadBoard() async {
        guard let key = teamKey, let backend, signedIn else { return }
        boardLoading = true
        defer { boardLoading = false }
        do {
            let answer = try await backend.board(key: key)
            guard key == teamKey else { return }
            members = answer.members
            board = Self.teamBoard(from: answer)
            boardNote = nil
            // Sample members are an extra: if this fails the board simply has none.
            let added = (try? await backend.samples(key: key)) ?? []
            if key == teamKey { samples = added }
        } catch {
            guard key == teamKey else { return }
            board = nil
            members = []
            samples = []
            boardNote = "This team's board could not be loaded (\(Self.words(error))) Showing the public snapshot instead."
        }
    }

    /// Members with at least one hour today become rows of the board. Names are the ones the
    /// members chose on the website; the website shows them to team members only.
    static func teamBoard(from answer: AccountBoard, fetchedAt: Date = Date()) -> TeamBoard {
        TeamBoard(people: answer.members.filter { !$0.rows.isEmpty }.map {
            TeamPerson(alias: $0.id, label: $0.you ? "\($0.name) (you)" : $0.name, rows: $0.rows)
        }, isSample: false, fetchedAt: fetchedAt)
    }

    /// The board as shown: members under the name the signed-in person gave them (or their own),
    /// then the stored participants the owner added, drawn from the public snapshot and marked
    /// "Sample". Account names win over names kept on this phone. Nothing here is stored.
    static func shownBoard(members: [AccountBoard.Member], samples: [String], publicPeople: [TeamPerson], teamKey: String,
                           accountNames: [String: String], local: Nicknames, fetchedAt: Date = Date()) -> TeamBoard {
        var people: [TeamPerson] = members.filter { !$0.rows.isEmpty }.map { m in
            let name = AccountNames.memberId(user: m.id, teamKey: teamKey).flatMap { accountNames[$0] } ?? m.name
            return TeamPerson(alias: m.id, label: m.you ? "\(name) (you)" : name, rows: m.rows)
        }
        for alias in samples {
            guard let p = publicPeople.first(where: { $0.alias == alias }), !p.rows.isEmpty else { continue }
            let name = AccountNames.sampleId(alias: alias, teamKey: teamKey).flatMap { accountNames[$0] } ?? local.name(for: alias)
            people.append(TeamPerson(alias: "s:\(alias)", label: (name.map { "\($0) · " } ?? "") + "\(p.label) · Sample", rows: p.rows))
        }
        return TeamBoard(people: people, isSample: false, fetchedAt: fetchedAt)
    }

    /// `shownBoard` for the chosen team, or nil when there is no board to show.
    func shownBoard(publicTeam: TeamBoard?, local: Nicknames) -> TeamBoard? {
        guard let board, let key = teamKey else { return nil }
        let publicPeople = publicTeam?.isSample == false ? publicTeam?.people ?? [] : []
        return Self.shownBoard(members: members, samples: samples, publicPeople: publicPeople, teamKey: key,
                               accountNames: info?.nicknames ?? [:], local: local, fetchedAt: board.fetchedAt)
    }

    // MARK: Signing out

    func signOut() async {
        if isSample { clear(); return }
        do { try await ClerkBridge.signOut() }
        catch { note = "Signing out did not finish (\(Self.words(error)))" }
        sessionChanged()
    }

    /// An error as a sentence ending in a full stop, safe to show. Never includes a token.
    static func words(_ error: Error) -> String {
        let text = (error as? AccountError)?.errorDescription ?? "the request did not finish."
        return text.hasSuffix(".") ? text : text + "."
    }
}

/// An invented account for screenshots: launch argument `-accountSample YES`. No network,
/// no real person. The board reuses the sample team's invented hours under invented names.
struct SampleAccountBackend: AccountBackend {
    static let teamKey = "sample-0123456789ab"
    static let names = ["Sample Avery", "Sample Blake", "Sample Casey", "Sample Devon", "Sample Emery", "Sample Finley"]

    private static func decode<T: Decodable>(_ type: T.Type, _ object: Any) throws -> T {
        try AccountClient.parse(type, status: 200, data: JSONSerialization.data(withJSONObject: object))
    }

    private static func rows(_ rows: [HourRow], numbers: Bool) -> [[String: Any]] {
        let f = ISO8601DateFormatter()
        return rows.map { r in
            var out: [String: Any] = ["t": f.string(from: r.start), "state": r.state.rawValue]
            if numbers { out["hr"] = r.hr ?? NSNull(); out["rmssd"] = r.rmssd ?? NSNull(); out["steps"] = r.steps ?? NSNull() }
            return out
        }
    }

    private var now: Date { FeedDate.parse(UserDefaults.standard.string(forKey: "fixedNow")) ?? Date() }

    func account() async throws -> AccountInfo {
        try Self.decode(AccountInfo.self, [
            "auth": true, "signedIn": true, "name": "Sample person",
            "link": ["method": "email", "linked_at": "2026-12-01T09:00:00-06:00"],
            "age": 34, "mode": "both",
            "teams": [["key": Self.teamKey, "name": "Sample night shift", "role": "owner", "owner": "Sample person", "people": 6]],
            "invites": [],
        ] as [String: Any])
    }

    func putMode(_ mode: AppMode) async throws {}
    func putAge(_ age: Int) async throws {}
    func samples(key: String) async throws -> [String] { [] }
    func linkByEmail() async throws -> AccountLink? { nil }

    func timeline() async throws -> AccountTimeline {
        let snap = SampleData.snapshot(now: now, age: 34, sleepNeed: Science.sleepNeedHours)
        return try Self.decode(AccountTimeline.self, [
            "name": "Sample person", "as_of": ISO8601DateFormatter().string(from: now), "reading_age_minutes": 4,
            "rows": Self.rows(snap.rows, numbers: true),
        ] as [String: Any])
    }

    func board(key: String) async throws -> AccountBoard {
        let team = SampleData.teamBoard(now: now, age: 34, sleepNeed: Science.sleepNeedHours)
        let today = Calendar.current.startOfDay(for: now)
        var members: [[String: Any]] = team.people.enumerated().map { i, p in
            ["id": "sample_\(i)", "name": Self.names[i % Self.names.count], "role": i == 0 ? "owner" : "member", "you": i == 0, "linked": true,
             "rows": Self.rows(p.rows.filter { $0.start >= today }, numbers: false), "reading_age_minutes": 5]
        }
        members.append(["id": "sample_unlinked", "name": "Sample Gray", "role": "member", "you": false, "linked": false, "rows": [] as [Any]])
        return try Self.decode(AccountBoard.self, ["key": key, "name": "Sample night shift", "members": members] as [String: Any])
    }
}
