import XCTest
@testable import FatigueMap

/// The website's account routes and the sync rule. Every fixture here is invented.
final class AccountTests: XCTestCase {

    private func data(_ s: String) -> Data { Data(s.utf8) }

    // MARK: Sync rule

    func testOnSignInTheAccountsValueWins() {
        XCTAssertEqual(AccountSync.onSignIn(account: AppMode.team, phone: .both, phoneWasChosen: true), .takeAccount(.team))
        XCTAssertEqual(AccountSync.onSignIn(account: 40, phone: 25, phoneWasChosen: false), .takeAccount(40))
        XCTAssertEqual(AccountSync.onSignIn(account: AppMode.both, phone: .both, phoneWasChosen: true), .nothing)
    }

    func testOnSignInAnEmptyAccountGetsThePhonesValueOnlyIfItWasChosen() {
        XCTAssertEqual(AccountSync.onSignIn(account: nil, phone: AppMode.personal, phoneWasChosen: true), .pushPhone(.personal))
        XCTAssertEqual(AccountSync.onSignIn(account: nil, phone: 31, phoneWasChosen: true), .pushPhone(31))
        // The assumed age of 25 and the default mode are never written to an account.
        XCTAssertEqual(AccountSync.onSignIn(account: nil, phone: 25, phoneWasChosen: false), .nothing)
        XCTAssertEqual(AccountSync.onSignIn(account: nil, phone: AppMode.both, phoneWasChosen: false), .nothing)
    }

    func testLaterPhoneChangesArePushedOnlyWhenSignedInAndDifferent() {
        XCTAssertEqual(AccountSync.onPhoneChange(new: AppMode.team, lastSynced: .both, signedIn: true), .pushPhone(.team))
        XCTAssertEqual(AccountSync.onPhoneChange(new: AppMode.team, lastSynced: .team, signedIn: true), .nothing)   // came from the account
        XCTAssertEqual(AccountSync.onPhoneChange(new: 33, lastSynced: nil, signedIn: true), .pushPhone(33))
        XCTAssertEqual(AccountSync.onPhoneChange(new: 33, lastSynced: 30, signedIn: false), .nothing)
    }

    // MARK: Requests

    func testRequestsCarryTheTokenAsABearerHeaderAndNowhereElse() {
        let base = URL(string: "https://fatigue-map-gamma.vercel.app")!
        let get = AccountClient.request(base: base, path: AccountClient.accountPath, token: "tok.en")
        XCTAssertEqual(get.url?.absoluteString, "https://fatigue-map-gamma.vercel.app/api/account")
        XCTAssertEqual(get.value(forHTTPHeaderField: "Authorization"), "Bearer tok.en")
        XCTAssertNil(get.url?.query)
        XCTAssertNil(get.httpBody)

        let put = AccountClient.request(base: base, path: AccountClient.modePath, method: "PUT", token: "t", body: AccountClient.modeBody(.team))
        XCTAssertEqual(put.httpMethod, "PUT")
        XCTAssertEqual(put.url?.path, "/api/me/mode")
        XCTAssertEqual(String(data: put.httpBody ?? Data(), encoding: .utf8), #"{"mode":"team"}"#)
        XCTAssertEqual(put.value(forHTTPHeaderField: "Content-Type"), "application/json")
        XCTAssertEqual(String(data: AccountClient.ageBody(41), encoding: .utf8), #"{"age":41}"#)

        let config = AccountClient.request(base: base, path: AccountClient.configPath, token: nil)
        XCTAssertNil(config.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(config.url?.path, "/api/app/config")
    }

    // MARK: Decoding

    func testAccountSignedInDecodes() throws {
        let body = #"""
        {"auth": true, "signedIn": true, "name": "Sam Example",
         "link": {"method": "email", "linked_at": "2026-12-01T09:00:00-06:00"},
         "age": 34, "mode": "team", "can": {"oauth": false, "email": true},
         "teams": [{"key": "abc123-0123456789ab", "name": "Night shift", "role": "owner", "owner": "Sam Example", "people": 3}, {"name": "no key"}, 7],
         "invites": [{"key": "def456-ba9876543210", "name": "Day shift", "role": "member", "owner": "Pat Example", "people": 2}]}
        """#
        let info = try AccountClient.parse(AccountInfo.self, status: 200, data: data(body))
        XCTAssertTrue(info.auth && info.signedIn)
        XCTAssertEqual(info.name, "Sam Example")
        XCTAssertEqual(info.link?.method, "email")
        XCTAssertNotNil(info.link?.linkedAt)
        XCTAssertEqual(info.age, 34)
        XCTAssertEqual(info.mode, .team)
        XCTAssertEqual(info.teams.map(\.name), ["Night shift"])
        XCTAssertEqual(info.teams.first?.people, 3)
        XCTAssertEqual(info.invites.map(\.key), ["def456-ba9876543210"])
    }

    func testAccountSignedOutUnlinkedAndOddValuesDecode() throws {
        let out = try AccountClient.parse(AccountInfo.self, status: 200, data: data(#"{"auth": true, "signedIn": false, "can": {}}"#))
        XCTAssertTrue(out.auth)
        XCTAssertFalse(out.signedIn)
        XCTAssertTrue(out.teams.isEmpty)

        let off = try AccountClient.parse(AccountInfo.self, status: 200, data: data(#"{"auth": false, "signedIn": false}"#))
        XCTAssertFalse(off.auth)

        let odd = try AccountClient.parse(AccountInfo.self, status: 200,
                                          data: data(#"{"auth": true, "signedIn": true, "link": null, "age": 250, "mode": "everything", "teams": "none"}"#))
        XCTAssertNil(odd.link)
        XCTAssertNil(odd.age)      // outside 18 to 100: ignored, as the website's parseAge does
        XCTAssertNil(odd.mode)
        XCTAssertTrue(odd.teams.isEmpty)
        XCTAssertNoThrow(try AccountClient.parse(AccountInfo.self, status: 200, data: data("{}")))
    }

    func testErrorsBecomePlainMessages() {
        func error(_ status: Int, _ body: String) -> AccountError? {
            do { _ = try AccountClient.parse(AccountInfo.self, status: status, data: data(body)); return nil } catch { return error as? AccountError }
        }
        XCTAssertEqual(error(401, #"{"error":"signed_out","message":"Sign in first."}"#), .signedOut("Sign in first."))
        XCTAssertEqual(error(409, #"{"error":"not_linked","message":"Link your Sensor Bio band first."}"#), .notLinked("Link your Sensor Bio band first."))
        XCTAssertEqual(error(503, #"{"error":"auth_not_configured","message":"Sign-in is not set up on this deployment."}"#), .notSetUp("Sign-in is not set up on this deployment."))
        XCTAssertEqual(error(502, #"{"error":"x","message":"Sensor Bio could not be read just now. Try again in a minute."}"#),
                       .server(status: 502, message: "Sensor Bio could not be read just now. Try again in a minute."))
        XCTAssertEqual(error(500, "<html>"), .server(status: 500, message: nil))
        XCTAssertEqual(error(200, "<html>"), .badReply)
        XCTAssertEqual(AccountError.server(status: 500, message: nil).errorDescription, "The website answered 500.")
    }

    func testTimelineDecodesIntoHourRows() throws {
        let body = #"""
        {"name": "Sam Example", "as_of": "2026-12-06T10:20:00-06:00", "reading_age_minutes": 6, "tz_offset_mins": -360, "age": 34, "hr_moderate": 112.5,
         "rows": [{"t": "2026-12-06T09:00:00-06:00", "node": "n3", "state": "rested", "hr": 61.2, "rmssd": 58, "steps": 120, "sleep_only_state": null},
                  {"t": "2026-12-06T08:00:00-06:00", "node": null, "state": "asleep", "hr": 52, "rmssd": null, "steps": 0},
                  {"state": "rested"}, "junk"]}
        """#
        let t = try AccountClient.parse(AccountTimeline.self, status: 200, data: data(body))
        XCTAssertEqual(t.rows.map(\.state), [.asleep, .rested])     // sorted oldest first; the row with no time is dropped
        XCTAssertEqual(t.rows.last?.hr, 61.2)
        XCTAssertEqual(t.readingAgeMinutes, 6)
        XCTAssertEqual(t.hrModerate, 112.5)
        XCTAssertNotNil(t.asOf)
        XCTAssertTrue(try AccountClient.parse(AccountTimeline.self, status: 200, data: data("{}")).rows.isEmpty)
    }

    func testTeamBoardDecodesStatesOnlyForTeammates() throws {
        let body = #"""
        {"key": "abc123-0123456789ab", "name": "Night shift", "members": [
          {"id": "user_1", "name": "Sam Example", "role": "owner", "you": true, "linked": true, "reading_age_minutes": 4, "as_of": "2026-12-06T10:20:00-06:00",
           "rows": [{"t": "2026-12-06T09:00:00-06:00", "node": null, "state": "recovering"}]},
          {"id": "user_2", "name": "Pat Example", "role": "member", "you": false, "linked": false, "rows": [], "reading_age_minutes": null, "as_of": null},
          {"id": "user_3", "name": "Lee Example", "role": "member", "you": false, "linked": true, "rows": [], "error": "Could not read this band just now."},
          "junk"]}
        """#
        let board = try AccountClient.parse(AccountBoard.self, status: 200, data: data(body))
        XCTAssertEqual(board.name, "Night shift")
        XCTAssertEqual(board.members.map(\.name), ["Sam Example", "Pat Example", "Lee Example"])
        XCTAssertEqual(board.members[0].rows.first?.state, .recovering)
        XCTAssertNil(board.members[0].rows.first?.hr)
        XCTAssertTrue(board.members[0].you)
        XCTAssertFalse(board.members[1].linked)
        XCTAssertEqual(board.members[2].error, "Could not read this band just now.")
    }

    func testOnlyAPublishableKeyIsEverUsed() throws {
        let config = try JSONDecoder().decode(AppConfig.self, from: data(#"{"clerk_publishable_key": " pk_test_ZXhhbXBsZS5leGFtcGxlJA "}"#))
        XCTAssertEqual(AppConfig.usableKey(config.clerkPublishableKey), "pk_test_ZXhhbXBsZS5leGFtcGxlJA")
        XCTAssertNil(AppConfig.usableKey("sk_test_ZXhhbXBsZS5leGFtcGxlJA"))
        XCTAssertNil(AppConfig.usableKey(""))
        XCTAssertNil(AppConfig.usableKey(nil))
        XCTAssertNil(AppConfig.usableKey("$(FM_CLERK_PUBLISHABLE_KEY)"))
        XCTAssertNil(try JSONDecoder().decode(AppConfig.self, from: data("{}")).clerkPublishableKey)
    }

    func testAMalformedPublishableKeyNeverReachesTheSignInSDK() {
        // Right prefix, but not the base64 of "<host>$": the SDK would stop a debug build on these.
        XCTAssertNil(AppConfig.usableKey("pk_test_abc"))
        XCTAssertNil(AppConfig.usableKey("pk_test_"))
        XCTAssertNil(AppConfig.usableKey("pk_test_ZXhhbXBsZQ"))                // "example": no "$", no dot
        XCTAssertNil(AppConfig.usableKey("pk_test_ZXhhbXBsZSQ"))               // "example$": no dot
        XCTAssertNil(AppConfig.usableKey("pk_test_ZXhhbXBsZS5leGFtcGxlL3gk"))  // "example.example/x$"
        XCTAssertNotNil(AppConfig.usableKey("pk_live_ZXhhbXBsZS5leGFtcGxlJA=="))
        XCTAssertNil(try JSONDecoder().decode(AppConfig.self, from: data(#"{"auth": false, "clerk_publishable_key": null}"#)).clerkPublishableKey)
    }

    // MARK: What the screens are given

    @MainActor func testAccountDataBecomesTheWearersSnapshot() throws {
        let now = FeedDate.parse("2026-12-06T10:20:00-06:00")!
        let fresh = try AccountClient.parse(AccountTimeline.self, status: 200, data: data(#"""
        {"reading_age_minutes": 6, "rows": [{"t": "2026-12-06T08:00:00-06:00", "state": "asleep", "hr": 52},
                                            {"t": "2026-12-06T09:00:00-06:00", "state": "rested", "hr": 61, "rmssd": 58, "steps": 120}]}
        """#))
        let snap = try AppModel.accountSnapshot(fresh, now: now)
        XCTAssertEqual(snap.personLabel, "You")
        XCTAssertEqual(snap.state, .rested)
        XCTAssertTrue(snap.isLive)
        XCTAssertEqual(snap.asOf, now)
        XCTAssertEqual(snap.reading?.hr, 61)
        XCTAssertEqual(snap.reading?.ageMinutes(at: now) ?? 0, 6, accuracy: 0.01)
        XCTAssertEqual(snap.rows.count, 2)

        // A day-old reading is shown as of its last hour, not as live.
        let old = try AccountClient.parse(AccountTimeline.self, status: 200, data: data(#"""
        {"reading_age_minutes": 1500, "rows": [{"t": "2026-12-05T09:00:00-06:00", "state": "recovering"}]}
        """#))
        let stale = try AppModel.accountSnapshot(old, now: now)
        XCTAssertFalse(stale.isLive)
        XCTAssertEqual(stale.asOf, FeedDate.parse("2026-12-05T10:00:00-06:00"))

        let empty = try AccountClient.parse(AccountTimeline.self, status: 200, data: data(#"{"rows": []}"#))
        XCTAssertThrowsError(try AppModel.accountSnapshot(empty, now: now))
    }

    @MainActor func testOnlyMembersWithHoursGoOnTheBoard() throws {
        let answer = try AccountClient.parse(AccountBoard.self, status: 200, data: data(#"""
        {"key": "abc123-0123456789ab", "name": "Night shift", "members": [
          {"id": "user_1", "name": "Sam Example", "you": true, "linked": true, "rows": [{"t": "2026-12-06T09:00:00-06:00", "state": "rested"}]},
          {"id": "user_2", "name": "Pat Example", "you": false, "linked": false, "rows": []}]}
        """#))
        let board = AccountStore.teamBoard(from: answer)
        XCTAssertFalse(board.isSample)
        XCTAssertEqual(board.people.map(\.label), ["Sam Example (you)"])
        XCTAssertEqual(board.people.first?.rows.first?.state, .rested)
    }

    @MainActor
    func testShownBoardAddsSampleMembersAndPutsAccountNamesFirst() throws {
        let answer = try JSONDecoder().decode(AccountBoard.self, from: Data(#"""
        {"key": "night-0123456789ab", "name": "Night shift", "members": [
          {"id": "user_1", "name": "Sam Example", "you": true, "linked": true, "rows": [{"t": "2026-12-06T09:00:00-06:00", "state": "rested"}]},
          {"id": "user_2", "name": "Pat Example", "you": false, "linked": true, "rows": [{"t": "2026-12-06T09:00:00-06:00", "state": "active"}]}]}
        """#.utf8))
        let row = try XCTUnwrap(answer.members.first?.rows.first)
        let publicPeople = [TeamPerson(alias: "A", label: "Participant A", rows: [row]),
                            TeamPerson(alias: "B", label: "Participant B", rows: [row]),
                            TeamPerson(alias: "C", label: "Participant C", rows: [])]
        var local = Nicknames()
        local.set("Invented Local", for: "A")
        local.set("Invented Other", for: "B")
        let names = ["u:user_2@0123456789ab": "Invented Pat", "s:B@0123456789ab": "Invented Account", "s:A@ffffffffffff": "Wrong team"]
        let board = AccountStore.shownBoard(members: answer.members, samples: ["A", "B", "C", "Z"], publicPeople: publicPeople,
                                            teamKey: "night-0123456789ab", accountNames: names, local: local)
        XCTAssertEqual(board.people.map(\.label), ["Sam Example (you)", "Invented Pat",
                                                   "Invented Local · Participant A · Sample", "Invented Account · Participant B · Sample"])
        XCTAssertEqual(board.people.map(\.alias), ["user_1", "user_2", "s:A", "s:B"])
        // No samples and no names: exactly the members-only board.
        let plain = AccountStore.shownBoard(members: answer.members, samples: [], publicPeople: publicPeople,
                                            teamKey: "night-0123456789ab", accountNames: [:], local: Nicknames())
        XCTAssertEqual(plain.people.map(\.label), AccountStore.teamBoard(from: answer).people.map(\.label))
    }

    func testAccountNicknamesAndSamplesAreCleanedLikeTheWebsite() throws {
        XCTAssertEqual(AccountNames.teamId(of: "night-0123456789ab"), "0123456789ab")
        XCTAssertNil(AccountNames.teamId(of: "night"))
        XCTAssertEqual(AccountNames.sampleId(alias: "A", teamKey: "night-0123456789ab"), "s:A@0123456789ab")
        XCTAssertEqual(AccountNames.clean(["s:A@0123456789ab": "  Invented  ", "bad": "x", "u:user_1@0123456789ab": " ", "s:B@0123456789ab": String(repeating: "n", count: 40)]),
                       ["s:A@0123456789ab": "Invented", "s:B@0123456789ab": String(repeating: "n", count: 30)])
        XCTAssertEqual(AccountNames.samples(["A", "A", "bad alias", "B"]), ["A", "B"])
        let info = try JSONDecoder().decode(AccountInfo.self, from: Data(#"{"auth": true, "signedIn": true, "teams": [], "invites": [], "nicknames": {"s:A@0123456789ab": "Invented"}}"#.utf8))
        XCTAssertEqual(info.nicknames, ["s:A@0123456789ab": "Invented"])
        let old = try JSONDecoder().decode(AccountInfo.self, from: Data(#"{"auth": true, "signedIn": true, "teams": [], "invites": []}"#.utf8))
        XCTAssertEqual(old.nicknames, [:])
        XCTAssertEqual(try JSONDecoder().decode(AccountTeamDetail.self, from: Data(#"{"key": "k", "samples": ["A", "B"]}"#.utf8)).samples, ["A", "B"])
        XCTAssertEqual(try JSONDecoder().decode(AccountTeamDetail.self, from: Data(#"{"key": "k"}"#.utf8)).samples, [])
    }

    func testABoardIsOnlyAskedForWithAWellFormedTeamKey() async {
        let client = AccountClient(base: "https://fatigue-map-gamma.vercel.app", token: { XCTFail("no request should be made"); return "t" })
        for key in ["", "../account", "abc/def", "abc-XYZ", "abc-0123456789ab/../x"] {
            do { _ = try await client.board(key: key); XCTFail("accepted \(key)") } catch { XCTAssertEqual(error as? AccountError, .badReply) }
        }
    }

    func testTheSampleAccountIsInventedAndDecodes() async throws {
        let sample = SampleAccountBackend()
        let info = try await sample.account()
        XCTAssertTrue(info.signedIn)
        XCTAssertEqual(info.teams.map(\.key), [SampleAccountBackend.teamKey])
        let board = try await sample.board(key: SampleAccountBackend.teamKey)
        XCTAssertTrue(board.members.allSatisfy { $0.name.hasPrefix("Sample ") })
        XCTAssertTrue(board.members.contains { !$0.linked })
        let timeline = try await sample.timeline()
        XCTAssertFalse(timeline.rows.isEmpty)
    }
}
