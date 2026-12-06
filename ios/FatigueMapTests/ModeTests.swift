import XCTest
@testable import FatigueMap

final class ModeTests: XCTestCase {

    // MARK: Mode to tabs

    func testModeNamesAndStoredValuesMatchTheWebsite() {
        XCTAssertEqual(AppMode.defaultsKey, "fm_mode")
        XCTAssertEqual(AppMode.allCases.map(\.rawValue), ["personal", "team", "both"])
        XCTAssertEqual(AppMode.question, "How do you want to use Fatigue Map?")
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
