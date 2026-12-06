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

    func testTeamAttentionListPutsAlreadyThenSoonThenTheRestAndDropsPeopleWithNoHours() {
        let fresh = TeamPerson(alias: "M", label: "Participant M",
                               rows: rows(from: hour(4, 20), to: hour(5, 8), sleep: [hour(4, 23)...hour(5, 6)]))
        let asleep = TeamPerson(alias: "C", label: "Participant C",
                                rows: rows(from: hour(4, 12), to: hour(5, 2), sleep: [hour(4, 23)...hour(5, 2)]))
        let empty = TeamPerson(alias: "D", label: "Participant D", rows: [])
        let already = TeamPerson(alias: "Z", label: "Participant Z",
                                 rows: rows(from: hour(3, 20), to: hour(6, 3), sleep: [hour(3, 23)...hour(4, 6)]))
        var soon: TeamPerson?
        for end in 12...23 {
            let p = TeamPerson(alias: "S", label: "Participant S",
                               rows: rows(from: hour(4, 12), to: hour(5, end), sleep: [hour(5, 0)...hour(5, 3)]))
            if let item = TeamOutlook.headingForTired([p], timeZone: zone).first, !item.already { soon = p; break }
        }
        let list = TeamOutlook.attention([fresh, asleep, empty, try! XCTUnwrap(soon), already], timeZone: zone)
        XCTAssertEqual(list.map(\.alias), ["Z", "S", "M", "C"])
        XCTAssertEqual(list.map(\.rank), [0, 1, 2, 2])
        XCTAssertEqual(list[2].hour, hour(5, 8))
        XCTAssertNil(list[2].tired)
        XCTAssertEqual(list[3].state, .asleep)
    }

    func testSampleTeamShowsOnlyAliasesAndHasSomeoneOnTheList() {
        let now = hour(6, 19).addingTimeInterval(40 * 60)
        let board = SampleData.teamBoard(now: now, age: 25, sleepNeed: Science.sleepNeedHours)
        XCTAssertTrue(board.people.allSatisfy { $0.label.hasPrefix("Sample ") })
        let list = TeamOutlook.headingForTired(board.people)
        XCTAssertFalse(list.isEmpty)
        XCTAssertTrue(list.allSatisfy { item in board.people.contains { $0.label == item.label } })
    }

    // MARK: Nicknames for stored participants (invented names only)

    func testNicknamesAreTrimmedLimitedAndFallBackToTheAlias() {
        var names = Nicknames()
        XCTAssertEqual(names.label(alias: "A", aliasLabel: "Participant A"), "Participant A")
        names.set("  Invented Name \n", for: "A")
        XCTAssertEqual(names.name(for: "A"), "Invented Name")
        XCTAssertEqual(names.label(alias: "A", aliasLabel: "Participant A"), "Invented Name · Participant A")   // the alias stays visible
        XCTAssertEqual(names.label(alias: "B", aliasLabel: "Participant B"), "Participant B")

        names.set(String(repeating: "x", count: 60), for: "B")
        XCTAssertEqual(names.name(for: "B")?.count, Nicknames.maxLength)
        names.set("   ", for: "A")                                  // an empty name removes it
        XCTAssertNil(names.name(for: "A"))
        XCTAssertNil(Nicknames.clean("\n \n"))

        names.reset()
        XCTAssertTrue(names.isEmpty)
        XCTAssertEqual(names.label(alias: "B", aliasLabel: "Participant B"), "Participant B")
    }

    func testNicknamesAreShownOnlyAndSurviveARestart() throws {
        var names = Nicknames()
        names.set("Invented One", for: "A")
        let team = TeamBoard(people: [TeamPerson(alias: "A", label: "Participant A", rows: []), TeamPerson(alias: "B", label: "Participant B", rows: [])],
                             isSample: false, fetchedAt: Date(timeIntervalSince1970: 0))
        let shown = names.applied(to: team)
        XCTAssertEqual(shown.people.map(\.label), ["Invented One · Participant A", "Participant B"])
        XCTAssertEqual(shown.people.map(\.alias), ["A", "B"])
        XCTAssertEqual(team.people[0].label, "Participant A")       // the stored team is untouched

        // A name from the account, when there is one, wins over the phone's.
        names.account["A"] = "Invented Owner Name"
        XCTAssertEqual(names.name(for: "A"), "Invented Owner Name")
        names.account = [:]

        let defaults = try XCTUnwrap(UserDefaults(suiteName: "nickname-test"))
        defaults.removePersistentDomain(forName: "nickname-test")
        names.save(defaults)
        XCTAssertEqual(Nicknames.load(defaults), names)
        defaults.removePersistentDomain(forName: "nickname-test")
    }
}

/// Body signals and own normal ranges. Everything here uses the invented sample bundled
/// with the app, or JSON typed into the test; no participant data.
final class SignalsTests: XCTestCase {

    private func sample() throws -> SignalsFile { try XCTUnwrap(SampleSignals.load(bundle: Bundle(for: AppModel.self))) }

    @MainActor
    func testBodyScreenShortNoticeIsTheEnginesOwnFirstSentence() throws {
        let disclaimer = try XCTUnwrap(try sample().disclaimer)
        let short = BodyView.firstSentence(disclaimer)
        XCTAssertTrue(disclaimer.hasPrefix(short))
        XCTAssertTrue(short.hasSuffix("."))
        XCTAssertLessThan(short.count, disclaimer.count)
        XCTAssertEqual(BodyView.firstSentence("One sentence only."), "One sentence only.")
    }

    // MARK: Onset check and "Possibly asleep"

    private func reading(hour: Int, hr: Double?, steps: Double?) -> LiveReading {
        var c = DateComponents(); c.year = 2026; c.month = 12; c.day = 6; c.hour = hour; c.minute = 20
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "America/Chicago")!
        return LiveReading(time: cal.date(from: c)!, hr: hr, rmssd: nil, rmssdTime: nil, steps: steps, hoursAwake: 20)
    }

    private var chicago: Calendar {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "America/Chicago")!
        return cal
    }

    func testOnsetCheckAndPossiblyAsleepDecodeAndAreOptional() throws {
        let file = try sample()
        let check = try XCTUnwrap(file.onsetCheck)
        XCTAssertTrue(check.sentence.contains("recorded nights"))
        XCTAssertNotNil(check.comparison)
        XCTAssertNotNil(check.method)
        XCTAssertTrue(check.caveat?.hasPrefix("A first check, not a validation.") == true)
        let rule = try XCTUnwrap(file.possiblyAsleep)
        XCTAssertEqual(rule.label, "Possibly asleep")
        XCTAssertEqual(rule.group, PossiblyAsleep.Check(hrHigh: 62, usualHours: [0, 1, 2, 3, 4, 5, 6]))
        XCTAssertTrue(rule.people.isEmpty)   // a null person means "use the group"

        // Older files have neither block, and a broken block is dropped without losing the file.
        let old = try XCTUnwrap(SignalsFile.decode(Data(#"{"rules": [], "people": {}}"#.utf8)))
        XCTAssertNil(old.onsetCheck)
        XCTAssertNil(old.possiblyAsleep)
        let broken = try XCTUnwrap(SignalsFile.decode(Data(#"{"rules": [], "people": {}, "onset_check": {"method": "x"}, "possibly_asleep": {"group": 3}}"#.utf8)))
        XCTAssertNil(broken.onsetCheck)
        XCTAssertNil(broken.possiblyAsleep)
    }

    func testPossiblyAsleepNeedsEveryConditionAndALiveReading() throws {
        let rule = try XCTUnwrap(SignalsFile.decode(Data(#"""
        {"rules": [], "people": {}, "possibly_asleep": {"label": "Possibly asleep", "note": "n", "rule": "r",
          "group": {"hr_high": 80.0, "usual_hours": [3, 4, 5]},
          "people": {"A": {"hr_high": 55.0, "usual_hours": [1, 2]}, "B": null}}}
        """#.utf8))?.possiblyAsleep)
        func hit(_ r: LiveReading?, state: BodyState = .rested, live: Bool = true, alias: String? = nil) -> Bool {
            rule.applies(reading: r, state: state, isLive: live, alias: alias, calendar: chicago)
        }
        // All three conditions, live, group numbers (the live wearer has no alias).
        XCTAssertTrue(hit(reading(hour: 4, hr: 70, steps: 0)))
        XCTAssertTrue(hit(reading(hour: 4, hr: 80, steps: 0)))            // at the top of the range counts
        // Each condition on its own.
        XCTAssertFalse(hit(reading(hour: 4, hr: 70, steps: 1)))           // steps
        XCTAssertFalse(hit(reading(hour: 4, hr: 80.1, steps: 0)))         // heart rate
        XCTAssertFalse(hit(reading(hour: 14, hr: 70, steps: 0)))          // clock hour
        // Missing numbers never count.
        XCTAssertFalse(hit(reading(hour: 4, hr: nil, steps: 0)))
        XCTAssertFalse(hit(reading(hour: 4, hr: 70, steps: nil)))
        XCTAssertFalse(hit(nil))
        // A stored snapshot hour is never relabelled, and neither is a reading already asleep.
        XCTAssertFalse(hit(reading(hour: 4, hr: 70, steps: 0), live: false))
        XCTAssertFalse(hit(reading(hour: 4, hr: 70, steps: 0), state: .asleep))
        // A person's own numbers win; a null person and an unknown alias use the group.
        XCTAssertFalse(hit(reading(hour: 4, hr: 50, steps: 0), alias: "A"))
        XCTAssertTrue(hit(reading(hour: 2, hr: 50, steps: 0), alias: "A"))
        XCTAssertFalse(hit(reading(hour: 2, hr: 60, steps: 0), alias: "A"))
        XCTAssertTrue(hit(reading(hour: 4, hr: 70, steps: 0), alias: "B"))
        XCTAssertTrue(hit(reading(hour: 4, hr: 70, steps: 0), alias: "Z"))
    }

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
        XCTAssertEqual(cards.map(\.status), [.collecting, .flag, .flag, .unavailable])
        XCTAssertEqual(cards.map(\.status.label), ["Still collecting", "Worth checking", "Worth checking", "Not available"])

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

        // Unavailable: no "may mean", no "what to do", no progress.
        for card in cards[3...] {
            XCTAssertNil(card.mayMean)
            XCTAssertNil(card.whatToDo)
            XCTAssertNil(card.progress)
        }
        XCTAssertEqual(SignalCard.summary(cards), "2 worth checking · 1 still collecting · 1 not available")
    }

    // MARK: One-tap dismissal and "Hours we checked"

    func testAFlagIsDismissedByAliasAndKeyAndCanBeUndone() throws {
        let file = try XCTUnwrap(SampleSignals.load(bundle: Bundle(for: AppModel.self)))
        let person = try XCTUnwrap(file.people[SampleSignals.alias])
        let key = "rest_hr_high:2026-12-06:awake"
        var dismissals = SignalDismissals()

        var card = try XCTUnwrap(SignalCard.cards(for: person, in: file, alias: "Sample", dismissals: dismissals).first { $0.id == "rest_hr_high" })
        let rule = try XCTUnwrap(file.rule("rest_hr_high"))
        XCTAssertEqual(card.flagKey, key)
        XCTAssertEqual(card.dismissLabel, rule.dismiss?.label)       // the engine's words on the button
        XCTAssertFalse(card.dismissed)
        XCTAssertTrue(card.isOpenFlag)
        XCTAssertNotNil(card.mayMean)

        dismissals.dismiss(alias: "Sample", flagKey: key)
        let cards = SignalCard.cards(for: person, in: file, alias: "Sample", dismissals: dismissals)
        card = try XCTUnwrap(cards.first { $0.id == "rest_hr_high" })
        XCTAssertTrue(card.dismissed)
        XCTAssertFalse(card.isOpenFlag)
        XCTAssertEqual(card.dismissedText, rule.dismiss?.done)
        XCTAssertEqual(card.headline, "Heart rate averaged 105.2 bpm for 2 hours in a row with almost no steps (2026-12-06).")   // the reading stays
        XCTAssertNil(card.mayMean)
        // Not counted among signals worth checking, on the Now card either.
        XCTAssertEqual(SignalCard.summary(cards), "1 worth checking · 1 still collecting · 1 not available · 1 dismissed by you")

        // Another person with the same key is not dismissed.
        XCTAssertFalse(try XCTUnwrap(SignalCard.cards(for: person, in: file, alias: "B", dismissals: dismissals).first { $0.id == "rest_hr_high" }).dismissed)

        dismissals.undo(alias: "Sample", flagKey: key)
        XCTAssertFalse(try XCTUnwrap(SignalCard.cards(for: person, in: file, alias: "Sample", dismissals: dismissals).first { $0.id == "rest_hr_high" }).dismissed)
    }

    func testANewEventFlagsAgainAndDismissalsSurviveARestart() throws {
        func file(key: String) throws -> SignalsFile {
            try XCTUnwrap(SignalsFile.decode(Data(#"""
            {"rules": [{"id": "rest_hr_high", "title": "T", "dismiss": {"label": "This was exercise", "done": "Dismissed by you as exercise."}}],
             "people": {"A": {"signals": [{"rule": "rest_hr_high", "status": "flag", "flag_key": "\#(key)", "headline": "H"}]}}}
            """#.utf8)))
        }
        var dismissals = SignalDismissals()
        dismissals.dismiss(alias: "A", flagKey: "rest_hr_high:2026-12-04:awake")

        let defaults = try XCTUnwrap(UserDefaults(suiteName: "dismissal-test"))
        defaults.removePersistentDomain(forName: "dismissal-test")
        dismissals.save(defaults)
        let loaded = SignalDismissals.load(defaults)
        XCTAssertEqual(loaded, dismissals)
        defaults.removePersistentDomain(forName: "dismissal-test")

        let old = try file(key: "rest_hr_high:2026-12-04:awake"), new = try file(key: "rest_hr_high:2026-12-06:awake")
        XCTAssertTrue(SignalCard.cards(for: old.people["A"]!, in: old, alias: "A", dismissals: loaded)[0].dismissed)
        XCTAssertFalse(SignalCard.cards(for: new.people["A"]!, in: new, alias: "A", dismissals: loaded)[0].dismissed)
    }

    func testARuleWithNoDismissalShowsNoButton() throws {
        let file = try XCTUnwrap(SignalsFile.decode(Data(#"""
        {"rules": [{"id": "sleep_short", "title": "T", "dismiss": null}, {"id": "odd", "dismiss": {"done": "no label"}}, {"id": "old"}],
         "people": {"A": {"signals": [{"rule": "sleep_short", "status": "flag", "flag_key": "sleep_short:2026-12-06"},
                                      {"rule": "odd", "status": "flag", "flag_key": "odd:1"},
                                      {"rule": "old", "status": "flag"},
                                      {"rule": "rest", "status": "clear", "flag_key": "x"}]}}}
        """#.utf8)))
        var dismissals = SignalDismissals()
        dismissals.dismiss(alias: "A", flagKey: "sleep_short:2026-12-06")
        for card in SignalCard.cards(for: file.people["A"]!, in: file, alias: "A", dismissals: dismissals) {
            XCTAssertNil(card.dismissLabel, card.id)
            XCTAssertFalse(card.dismissed, card.id)      // a stored key cannot hide a card that has no button
        }
        // The bundled sample: the sleep card is a flag with no button.
        let sample = try XCTUnwrap(SampleSignals.load(bundle: Bundle(for: AppModel.self)))
        XCTAssertNil(try XCTUnwrap(sample.rule("sleep_short")).dismiss)
        XCTAssertNil(SignalCard.cards(for: sample.people[SampleSignals.alias]!, in: sample).first { $0.id == "sleep_short" }?.dismissLabel)
    }

    func testHoursCheckedKeepTheEnginesReasonWordForWord() throws {
        let file = try XCTUnwrap(SampleSignals.load(bundle: Bundle(for: AppModel.self)))
        let card = try XCTUnwrap(SignalCard.cards(for: file.people[SampleSignals.alias]!, in: file).first { $0.id == "rest_hr_high" })
        XCTAssertEqual(card.hoursChecked.count, 4)
        XCTAssertEqual(card.hoursChecked[1].reason, "The hour after exercise, when heart rate can still be raised. Not flagged.")
        XCTAssertEqual(card.hoursChecked[1].exerciseLikely, true)
        XCTAssertEqual(card.context, "2 high heart rate hours with few steps looked like exercise and were not counted.")
        XCTAssertTrue(SignalFmt.hourChecked(card.hoursChecked[2]).hasSuffix("104.6 bpm · 12 steps"))

        // Missing or odd fields never stop the card.
        let odd = try XCTUnwrap(SignalsFile.decode(Data(#"""
        {"people": {"A": {"signals": [{"rule": "rest_hr_high", "status": "clear", "hours_checked": [{"reason": "R"}, 5, {"t": "bad", "hr": "101"}]}]}}}
        """#.utf8)))
        let hours = odd.people["A"]!.signals[0].hoursChecked
        XCTAssertEqual(hours.count, 2)
        XCTAssertEqual(hours[0].reason, "R")
        XCTAssertEqual(hours[1].hr, 101)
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

    // MARK: Self-rated sleepiness

    private func rating(_ felt: Int, _ predicted: Double?, person: String = "Live") -> SleepinessRating {
        let t = FeedDate.parse("2026-12-06T10:20:00-06:00")!
        return SleepinessRating(person: person, t: t, hour: t.hourStart, felt: felt, predicted: predicted)
    }

    func testTheSelfRatingTextComesFromTheFile() throws {
        let file = try sample()
        let text = try XCTUnwrap(file.selfRating)
        XCTAssertEqual(text.question, "How sleepy do you feel right now?")
        XCTAssertEqual(text.scale.map(\.value), Array(1...9))
        XCTAssertEqual(text.label(9), "Very sleepy, great effort to keep alert")
        XCTAssertEqual(text.minPairs, 5)
        XCTAssertEqual(text.closePoints, 1)
        XCTAssertNotNil(text.caveat)
        // No block, or an incomplete one: nothing is shown, and nothing is made up.
        XCTAssertNil(try XCTUnwrap(SignalsFile.decode(Data(#"{"people": {}}"#.utf8))).selfRating)
        XCTAssertNil(try XCTUnwrap(SignalsFile.decode(Data(#"{"self_rating": {"question": "Q", "scale": [{"value": 1}]}}"#.utf8))).selfRating)
    }

    func testPredictedAgainstFeltArithmetic() throws {
        let text = try XCTUnwrap(try sample().selfRating)
        // Differences (felt - predicted): +1, +2, -0.5, +0.5, +3; the rating with no prediction is not a pair.
        let records = [rating(6, 5), rating(7, 5), rating(4, 4.5), rating(5, 4.5), rating(9, 6), rating(3, nil)]
        let c = RatingComparison(records, minPairs: text.minPairs, closePoints: text.closePoints)
        XCTAssertEqual(c.ratings, 6)
        XCTAssertEqual(c.pairs, 5)
        XCTAssertTrue(c.ready)
        XCTAssertEqual(try XCTUnwrap(c.meanDifference), 1.2, accuracy: 1e-9)
        XCTAssertEqual(try XCTUnwrap(c.meanGap), 1.4, accuracy: 1e-9)
        XCTAssertEqual(c.close, 3)                      // +1, -0.5 and +0.5 are within 1 point
        XCTAssertEqual(c.direction, "sleepier")
        XCTAssertEqual(c.text(text), "Over 5 ratings you felt sleepier than predicted by 1.4 points on average; 3 of 5 were within 1 point.")

        let alert = RatingComparison([rating(3, 5), rating(4, 5), rating(5, 5.5), rating(2, 4), rating(5, 5)], minPairs: 5, closePoints: 1)
        XCTAssertEqual(alert.direction, "more alert")
        XCTAssertEqual(try XCTUnwrap(alert.meanDifference), -1.1, accuracy: 1e-9)
        XCTAssertEqual(RatingComparison([rating(5, 5), rating(4, 4)], minPairs: 2, closePoints: 1).direction, "the same")
    }

    func testTooFewPairsShowsTheCollectingLine() throws {
        let text = try XCTUnwrap(try sample().selfRating)
        let c = RatingComparison([rating(6, 5), rating(7, nil), rating(4, 4.5)], minPairs: text.minPairs, closePoints: text.closePoints)
        XCTAssertFalse(c.ready)
        XCTAssertNil(c.meanGap)
        XCTAssertEqual(c.text(text), "Rate a few more times: the comparison appears after 5 ratings that have a prediction (2 so far).")
        XCTAssertEqual(RatingComparison.fill("{a} and {b} and {a}", ["a": "1", "b": "2"]), "1 and 2 and 1")
        XCTAssertEqual(SignalFmt.trimmed(1.4), "1.4")
        XCTAssertEqual(SignalFmt.trimmed(2), "2")
        XCTAssertEqual(SignalFmt.trimmed(0.25), "0.25")
    }

    func testRatingsAreStoredOnTheDeviceAndRoundTrip() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "rating-test"))
        defaults.removePersistentDomain(forName: "rating-test")
        XCTAssertTrue(SleepinessRating.load(defaults).isEmpty)
        let list = [rating(6, 5.25), rating(3, nil, person: "E")]
        SleepinessRating.save(list, defaults)
        XCTAssertEqual(SleepinessRating.load(defaults), list)
        defaults.removePersistentDomain(forName: "rating-test")
    }

    // MARK: The reading's own effective hours awake

    func testAFatiguedReadingUnderTheLineSaysWhy() throws {
        let under = try XCTUnwrap(FatiguedNote.lines(state: .fatigued, effectiveAwake: 9.4))
        XCTAssertEqual(under.underLine, "This reading's own effective hours awake are 9.4, under the 15.84 line; it is labelled Fatigued because its heart rate and HRV sit closest to the Fatigued group.")
        let over = try XCTUnwrap(FatiguedNote.lines(state: .fatigued, effectiveAwake: 17.25))
        XCTAssertNil(over.underLine)
        XCTAssertTrue(over.effective.contains("17.25"))
        XCTAssertNil(FatiguedNote.lines(state: .rested, effectiveAwake: 9.4))
        XCTAssertNil(FatiguedNote.lines(state: .fatigued, effectiveAwake: nil))
    }

    func testFeedRowsCarryTheReadingsOwnHours() throws {
        let rows = try JSONDecoder().decode([FeedTimelineRow].self, from: Data(#"""
        [{"t": "2026-12-05T11:00:00-06:00", "state": "fatigued", "hours_awake": 6.0, "sleep_hours": 4.76, "effective_awake": 9.4, "kss": 6.1},
         {"t": "2026-12-05T12:00:00-06:00", "state": "asleep", "hours_awake": null, "sleep_hours": null, "effective_awake": null}]
        """#.utf8))
        XCTAssertEqual(rows[0].hourRow?.effectiveAwake, 9.4)
        XCTAssertEqual(rows[0].hourRow?.sleepHours, 4.76)
        XCTAssertEqual(rows[0].hourRow?.hoursAwake, 6)
        XCTAssertNil(rows[1].hourRow?.effectiveAwake)
        let now = try JSONDecoder().decode(FeedNow.self, from: Data(#"""
        {"people": [{"alias": "Live", "state": "fatigued", "hours_awake": 6, "sleep_hours": 4.76, "effective_awake": 9.4, "kss": 6.1}]}
        """#.utf8))
        XCTAssertEqual(now.people[0].effectiveAwake, 9.4)
        XCTAssertEqual(now.people[0].kss, 6.1)
    }
}
