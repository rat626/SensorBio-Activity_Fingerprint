import XCTest
@testable import FatigueMap

final class ModeTests: XCTestCase {

    // MARK: Mode to tabs

    func testModeNamesAndStoredValuesMatchTheWebsite() {
        XCTAssertEqual(AppMode.defaultsKey, "fm_mode")
        XCTAssertEqual(AppMode.allCases.map(\.rawValue), ["personal", "team", "both"])
        XCTAssertEqual(AppMode.question, "How do you want to use Vigil?")
        XCTAssertEqual(AppMode.changeNote, "You can change this at any time.")
        XCTAssertEqual(AppMode.personal.detail, "Just me. My states, my calendar and my questions. No team pages.")
        XCTAssertEqual(AppMode.team.detail, "The people I look after. The team board and who is heading for a tired stretch.")
        XCTAssertEqual(AppMode.both.detail, "Everything. My own map and my teams.")
        // Nothing stored, or something unreadable, means Both.
        XCTAssertNil(AppMode(rawValue: ""))
        XCTAssertNil(AppMode(rawValue: "Team only"))
    }

    func testPersonalHasNoTeamScreens() {
        XCTAssertEqual(AppMode.personal.tabs, [.now, .day, .calendar, .settings])
        XCTAssertTrue(AppMode.personal.hasPersonal)
        XCTAssertFalse(AppMode.personal.hasTeam)
    }

    func testTeamLeadsWithTheTeamAndHasNoPersonalScreens() {
        XCTAssertEqual(AppMode.team.tabs, [.team, .board, .settings])
        XCTAssertFalse(AppMode.team.hasPersonal)
        XCTAssertTrue(AppMode.team.hasTeam)
        for personal in [AppTab.now, .day, .calendar] { XCTAssertFalse(AppMode.team.tabs.contains(personal)) }
    }

    func testBothHasEverything() {
        XCTAssertEqual(AppMode.both.tabs, [.now, .day, .team, .calendar, .settings])
        XCTAssertTrue(AppMode.both.hasPersonal && AppMode.both.hasTeam)
    }

    func testEveryModeKeepsSettingsAndResolvesAMissingTabToItsFirst() {
        for mode in AppMode.allCases {
            XCTAssertEqual(mode.tabs.last, .settings)
            XCTAssertEqual(Set(mode.tabs).count, mode.tabs.count)
            XCTAssertEqual(mode.resolve(.settings), .settings)
        }
        XCTAssertEqual(AppMode.personal.resolve(.team), .now)
        XCTAssertEqual(AppMode.team.resolve(.now), .team)
        XCTAssertEqual(AppMode.team.resolve(.calendar), .team)
        XCTAssertEqual(AppMode.both.resolve(.board), .now)
        XCTAssertEqual(AppMode.both.resolve(.team), .team)
    }

    // MARK: Heading for a tired stretch

    private let zone = TimeZone(identifier: "America/Chicago")!

    private func hour(_ day: Int, _ h: Int) -> Date {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        return cal.date(from: DateComponents(year: 2026, month: 12, day: day, hour: h))!
    }

    /// Hourly rows from `from` up to and including the hour starting at `to`; asleep inside `sleep`.
    private func rows(from: Date, to: Date, sleep: [ClosedRange<Date>], awake: BodyState = .rested) -> [HourRow] {
        stride(from: from, through: to, by: 3600).map { t in
            HourRow(start: t, state: sleep.contains { $0.contains(t) } ? .asleep : awake)
        }
    }

    func testTeamListFlagsLongAwakeAndLeavesOutTheRestedAsleepAndEmpty() {
        // Slept 11 PM to 7 AM, newest hour 8 AM: two hours awake, nothing close.
        let fresh = TeamPerson(alias: "A", label: "Participant A",
                               rows: rows(from: hour(4, 20), to: hour(5, 8), sleep: [hour(4, 23)...hour(5, 6)]))
        // Slept 11 PM to 7 AM on the 4th, then awake straight through to 4 AM on the 6th: 45 hours.
        let long = TeamPerson(alias: "B", label: "Participant B",
                              rows: rows(from: hour(3, 20), to: hour(6, 3), sleep: [hour(3, 23)...hour(4, 6)]))
        // Asleep at the newest hour.
        let asleep = TeamPerson(alias: "C", label: "Participant C",
                                rows: rows(from: hour(4, 12), to: hour(5, 2), sleep: [hour(4, 23)...hour(5, 2)]))
        let empty = TeamPerson(alias: "D", label: "Participant D", rows: [])

        let list = TeamOutlook.headingForTired([fresh, long, asleep, empty], timeZone: zone)
        XCTAssertEqual(list.map(\.alias), ["B"])
        XCTAssertEqual(list[0].label, "Participant B")
        XCTAssertTrue(list[0].already)
        XCTAssertEqual(list[0].asOf, hour(6, 4))
        XCTAssertEqual(list[0].crossAt, list[0].asOf)
        XCTAssertGreaterThanOrEqual(list[0].kssNow ?? 0, Science.kssSevere)
    }

    func testTeamListUsesTheNowScreensLookAhead() {
        // Slept midnight to 4 AM on the 5th and awake since. Walk the newest hour forward through the evening:
        // the person must first be absent, then listed as "soon" with a crossing inside the look-ahead, then "already".
        var seen: [String] = []
        for end in 12...23 {
            let p = TeamPerson(alias: "E", label: "Participant E",
                               rows: rows(from: hour(4, 12), to: hour(5, end), sleep: [hour(5, 0)...hour(5, 3)]))
            let list = TeamOutlook.headingForTired([p], timeZone: zone)
            guard let item = list.first else { seen.append("none"); continue }
            let lag = item.crossAt.timeIntervalSince(item.asOf) / 3600
            if item.already {
                XCTAssertEqual(lag, 0)
                XCTAssertGreaterThanOrEqual(item.kssNow ?? 0, Science.kssSevere)
                seen.append("already")
            } else {
                XCTAssertGreaterThan(lag, 0)
                XCTAssertLessThanOrEqual(lag, Double(Science.horizonHours))
                XCTAssertLessThan(item.kssNow ?? 9, Science.kssSevere)
                seen.append("soon")
            }
        }
        XCTAssertEqual(seen.first, "none")
        XCTAssertTrue(seen.contains("soon"))
        XCTAssertEqual(seen.last, "already")
        // Once listed, a person awake the whole time stays listed.
        let firstListed = seen.firstIndex { $0 != "none" } ?? 0
        XCTAssertFalse(seen[firstListed...].contains("none"))
    }

    func testTeamListIsOrderedTiredNowFirstThenSoonest() {
        let already = TeamPerson(alias: "Z", label: "Participant Z",
                                 rows: rows(from: hour(3, 20), to: hour(6, 3), sleep: [hour(3, 23)...hour(4, 6)]))
        var soon: TeamPerson?
        for end in 12...23 {
            let p = TeamPerson(alias: "A", label: "Participant A",
                               rows: rows(from: hour(4, 12), to: hour(5, end), sleep: [hour(5, 0)...hour(5, 3)]))
            if let item = TeamOutlook.headingForTired([p], timeZone: zone).first, !item.already { soon = p; break }
        }
        let list = TeamOutlook.headingForTired([try! XCTUnwrap(soon), already], timeZone: zone)
        XCTAssertEqual(list.map(\.alias), ["Z", "A"])
    }

    func testSampleTeamShowsOnlyAliasesAndHasSomeoneOnTheList() {
        let now = hour(6, 19).addingTimeInterval(40 * 60)
        let board = SampleData.teamBoard(now: now, age: 25, sleepNeed: Science.sleepNeedHours)
        XCTAssertTrue(board.people.allSatisfy { $0.label.hasPrefix("Sample ") })
        let list = TeamOutlook.headingForTired(board.people)
        XCTAssertFalse(list.isEmpty)
        XCTAssertTrue(list.allSatisfy { item in board.people.contains { $0.label == item.label } })
    }
}

/// Body signals and own normal ranges. Everything here uses the invented sample bundled
/// with the app, or JSON typed into the test; no participant data.
final class SignalsTests: XCTestCase {

    private func sample() throws -> SignalsFile { try XCTUnwrap(SampleSignals.load(bundle: Bundle(for: AppModel.self))) }

    func testInventedSampleDecodes() throws {
        let file = try sample()
        XCTAssertTrue(file.invented)
        XCTAssertEqual(Array(file.people.keys), [SampleSignals.alias])
        XCTAssertEqual(file.rules.map(\.id), ["night_hr_up", "sleep_short", "rest_hr_high", "rhythm_uneven"])
        XCTAssertNotNil(file.asOf)
        XCTAssertEqual(file.disclaimer?.hasPrefix("Vigil is not a medical device"), true)
        XCTAssertNotNil(file.urgent)
        XCTAssertEqual(file.notAvailable.count, 5)
        XCTAssertNotNil(file.patternMethod?.check)
        XCTAssertNotNil(file.patternMethod?.byConstruction)
        let rule = try XCTUnwrap(file.rule("sleep_short"))
        XCTAssertEqual(rule.title, "Regularly under 7 hours of sleep")
        XCTAssertEqual(rule.sourceURL?.hasPrefix("https://"), true)
        XCTAssertFalse(rule.ourChoices.isEmpty)
    }

    func testStatusBecomesTheRightCard() throws {
        let file = try sample()
        let person = try XCTUnwrap(file.people[SampleSignals.alias])
        let cards = SignalCard.cards(for: person, in: file)
        XCTAssertEqual(cards.map(\.status), [.collecting, .flag, .clear, .unavailable])
        XCTAssertEqual(cards.map(\.status.label), ["Still collecting", "Worth checking", "Nothing to flag", "Not available"])

        // Collecting: the engine's headline, plus have/need progress.
        XCTAssertEqual(cards[0].headline, "Still learning your baseline: 4 of 7 nights.")
        XCTAssertEqual(cards[0].progress, "4 of 7")
        XCTAssertEqual(try XCTUnwrap(cards[0].progressShare), 4.0 / 7.0, accuracy: 1e-9)
        XCTAssertNil(cards[0].mayMean)

        // Flag: the rule's own "may mean" and "what to do", word for word.
        let rule = try XCTUnwrap(file.rule("sleep_short"))
        XCTAssertEqual(cards[1].title, rule.title)
        XCTAssertEqual(cards[1].mayMean, rule.mayMean)
        XCTAssertEqual(cards[1].whatToDo, rule.whatToDo)
        XCTAssertNil(cards[1].progress)

        // Clear and unavailable: no "may mean", no "what to do", no progress.
        for card in cards[2...] {
            XCTAssertNil(card.mayMean)
            XCTAssertNil(card.whatToDo)
            XCTAssertNil(card.progress)
        }
        XCTAssertEqual(SignalCard.summary(cards), "1 worth checking · 1 nothing to flag · 1 still collecting · 1 not available")
    }

    func testAnUnknownStatusIsNeverAFlagOrAnAllClear() {
        XCTAssertEqual(SignalStatus(raw: "FLAG"), .flag)
        XCTAssertEqual(SignalStatus(raw: "something new"), .unavailable)
        XCTAssertEqual(SignalStatus(raw: nil), .unavailable)
    }

    func testPatternsReadyRangesAndStillCollecting() throws {
        let patterns = try XCTUnwrap(try sample().people[SampleSignals.alias]?.patterns)
        XCTAssertEqual(patterns.headline, "Learned 2 of your states from 72 hours of wear.")
        XCTAssertEqual(patterns.latestText, "Heart rate 70.9 bpm is inside your normal resting range (62.4 to 79 bpm).")
        XCTAssertEqual(patterns.states.map(\.ready), [true, true, false, false, false])
        XCTAssertEqual(SignalFmt.range(patterns.states[0].hr, unit: "bpm"), "51.8 to 57.9 bpm, median 54.6")
        XCTAssertEqual(SignalFmt.range(patterns.states[1].rmssd, unit: "ms"), "52.3 to 68.8 ms, median 61")
        XCTAssertNil(SignalFmt.range(patterns.states[2].hr, unit: "bpm"))
        XCTAssertEqual(SignalFmt.collecting(patterns.states[2]), "Still collecting: 6 of 24 hours")
    }

    func testDecodingToleratesMissingAndOddFields() throws {
        XCTAssertNil(SignalsFile.decode(Data("not json".utf8)))
        let empty = try XCTUnwrap(SignalsFile.decode(Data("{}".utf8)))
        XCTAssertTrue(empty.people.isEmpty && empty.rules.isEmpty && empty.notAvailable.isEmpty)
        XCTAssertFalse(empty.invented)

        let odd = #"""
        {"as_of": 5, "rules": [{"id": "r1", "title": "T", "our_choices": "not a list"}, "junk", {"title": "no id"}],
         "not_available": [{"signal": "S"}, 7],
         "people": {"X": {"signals": [{"rule": "r1", "status": "collecting", "have": "3", "need": 0}, {"rule": "gone", "status": 9}, 4],
                          "patterns": {"states": [{"state": "rested", "ready": "yes", "hours": 2}], "latest": "none"}},
                    "Y": "junk"}}
        """#
        let file = try XCTUnwrap(SignalsFile.decode(Data(odd.utf8)))
        XCTAssertNil(file.asOf)
        XCTAssertEqual(file.rules.count, 2)
        XCTAssertEqual(file.notAvailable.map(\.signal), ["S"])
        XCTAssertEqual(Array(file.people.keys), ["X"])
        let cards = SignalCard.cards(for: try XCTUnwrap(file.people["X"]), in: file)
        XCTAssertEqual(cards.count, 2)
        XCTAssertEqual(cards[0].title, "T")
        XCTAssertNil(cards[0].progress)                 // need of 0: no progress shown
        XCTAssertEqual(cards[1].title, "Signal")        // rule not in rules[]
        XCTAssertEqual(cards[1].status, .unavailable)
        let state = try XCTUnwrap(file.people["X"]?.patterns?.states.first)
        XCTAssertFalse(state.ready)
        XCTAssertEqual(SignalFmt.collecting(state), "Still collecting")
        XCTAssertNil(file.people["X"]?.patterns?.latestText)
    }

    func testWhatTheBodyScreenShowsForEachSource() throws {
        let file = try sample()
        XCTAssertEqual(BodyContent.resolve(file: nil, loaded: false, alias: "A", source: .feed), .loading)
        XCTAssertEqual(BodyContent.resolve(file: nil, loaded: true, alias: "A", source: .feed), .notAvailable)     // 404
        XCTAssertEqual(BodyContent.resolve(file: file, loaded: true, alias: "Live", source: .feed), .noPerson(file))
        XCTAssertEqual(BodyContent.resolve(file: file, loaded: true, alias: nil, source: .feed), .noPerson(file))
        // Following the live band wearer, who is not in the stored snapshot: said plainly, not an error.
        XCTAssertEqual(BodyContent.resolve(file: file, loaded: true, alias: "Live", source: .feed, live: true), .liveWearer(file))
        XCTAssertTrue(BodyContent.liveWearerText.contains("not available for the live band wearer yet"))
        XCTAssertEqual(BodyContent.resolve(file: file, loaded: true, alias: SampleSignals.alias, source: .sensorBio), .unsupportedSource)
        XCTAssertEqual(BodyContent.resolve(file: file, loaded: true, alias: SampleSignals.alias, source: .band), .unsupportedSource)
        guard case .ready(_, let person) = BodyContent.resolve(file: file, loaded: true, alias: SampleSignals.alias, source: .sample) else {
            return XCTFail("the sample person should be ready")
        }
        XCTAssertEqual(person.signals.count, 4)
        XCTAssertTrue(BodyContent.unsupportedText.contains("Vigil engine"))
    }

    func testTheAppsOwnWordingNeverSaysDiagnosisAsAFindingOrAccuracy() {
        for status in [SignalStatus.flag, .clear, .collecting, .unavailable] {
            XCTAssertFalse(status.label.lowercased().contains("diagnos"))
        }
        XCTAssertFalse(BodyContent.unsupportedText.lowercased().contains("accuracy"))
    }
}
