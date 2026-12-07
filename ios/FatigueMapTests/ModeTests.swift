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

    // MARK: Team list, worded and ordered as the website's (web/lib/outlook.ts)

    private func outlook(_ state: BodyState = .rested, hour: Int = 12, tired: Bool = false, age: Double? = 0,
                         lag: Int? = nil, forecast: Bool = true, bed: Int? = 23) -> SleepyOutlook {
        TeamOutlook.sleepyOutlook(state: state, hour: hour, tiredNow: tired, ageMinutes: age, crossLag: lag, hasForecast: forecast, bedHour: bed)
    }

    func testTeamRowNamesATimeOnlyWhenTheCrossingIsMoreThanTwoHoursBeforeTheUsualBedtime() {
        // Newest hour noon, usual bedtime 11 PM: bedtime is 11 hours away, so the window opens 9 hours out.
        XCTAssertEqual(outlook(lag: 8).words, "Tired from about 8 PM")      // 3 hours before bedtime: said
        XCTAssertEqual(outlook(lag: 8).rank, 8)
        XCTAssertEqual(outlook(lag: 9).words, "")                           // exactly 2 hours before: ordinary bedtime sleepiness
        XCTAssertEqual(outlook(lag: 11).words, "")
        XCTAssertEqual(outlook(lag: 13).words, "")                          // after bedtime
        XCTAssertEqual(outlook(lag: 9).rank, 60.09, accuracy: 1e-9)
        // Hour only, 12-hour clock, across midnight.
        XCTAssertEqual(outlook(hour: 11, lag: 14, bed: 6).words, "Tired from about 1 AM")
        XCTAssertEqual(outlook(hour: 9, lag: 3, bed: 23).words, "Tired from about 12 PM")
        XCTAssertEqual(outlook(hour: 9, lag: 3, bed: 23).tone, .warn)       // within the 3 hour look-ahead
        XCTAssertEqual(outlook(lag: 8).tone, .calm)
        // No recorded main sleep: no bedtime to compare with, so the time is said.
        XCTAssertEqual(outlook(lag: 10, bed: nil).words, "Tired from about 10 PM")
        // The other answers.
        XCTAssertEqual(outlook(tired: true), SleepyOutlook(rank: 0, words: "Severe sleepiness now", tone: .alert))
        XCTAssertEqual(outlook(.fatigued).rank, 0)
        XCTAssertEqual(outlook(.asleep, tired: true), SleepyOutlook(rank: 95, words: "Asleep", tone: .muted))
        XCTAssertEqual(outlook(forecast: false).rank, 80)
        XCTAssertEqual(outlook(), SleepyOutlook(rank: 70, words: "", tone: .calm))
        XCTAssertEqual(TeamOutlook.bedtimeWindowHours, 2)
    }

    func testOldReadingLeadsWithLastSeenAndSaysLikelyTiredOnlyFromSevenUp() {
        XCTAssertEqual(outlook(hour: 5, tired: true, age: 420),
                       SleepyOutlook(rank: 0.5, words: "Last seen 5 AM, likely tired", tone: .warn, likelyTired: true, stale: true))
        XCTAssertEqual(outlook(hour: 8, age: 240), SleepyOutlook(rank: 90, words: "Last seen 8 AM", tone: .muted, stale: true))
        XCTAssertEqual(outlook(.asleep, hour: 2, tired: true, age: 90).words, "Last seen 2 AM")   // asleep is never "likely tired"
        XCTAssertFalse(outlook(age: 89).stale)                                                     // 90 minutes is the line
        XCTAssertTrue(outlook(age: 90).stale)
        // The row: when it was comes first, the body state second.
        let row = TeamAttention(alias: "F", label: "Participant F", state: .rested, hour: hour(5, 5), outlook: outlook(hour: 5, tired: true, age: 420))
        XCTAssertEqual(row.detail, "Last seen 5 AM, likely tired · Rested by heart readings then")
        XCTAssertTrue(row.flagged)
        XCTAssertEqual(TeamAttention(alias: "C", label: "Participant C", state: .rested, hour: hour(5, 8), outlook: outlook(hour: 8, age: 240)).detail,
                       "Last seen 8 AM · Rested by heart readings then")
        XCTAssertEqual(TeamAttention(alias: "A", label: "Participant A", state: .recovering, hour: hour(5, 11), outlook: outlook(.recovering)).detail, "Recovering")
        // The Now card for a stored person whose newest hour is that far behind the others.
        var snap = MySnapshot(personLabel: "Participant F", state: .rested, stateBasis: .engine,
                              reading: LiveReading(time: hour(5, 5)), rows: [], isLive: false, asOf: hour(5, 6))
        var cal = Calendar(identifier: .gregorian); cal.timeZone = zone
        XCTAssertNil(snap.oldReading(now: hour(5, 12), kss: 7.7, calendar: cal))
        snap.behindMinutes = 420
        XCTAssertEqual(snap.oldReading(now: hour(5, 12), kss: 7.68, calendar: cal)?.lead, "Last seen 5 AM, likely tired")
        XCTAssertEqual(snap.oldReading(now: hour(5, 12), kss: 6.9, calendar: cal)?.lead, "Last seen 5 AM")
        XCTAssertEqual(snap.oldReading(now: hour(5, 12), kss: 6.9, calendar: cal)?.body,
                       "Rested by heart readings then. The band has not synced since, so nothing is said about now.")
        // Live: by the age of the reading itself.
        snap.isLive = true; snap.behindMinutes = nil
        XCTAssertNil(snap.oldReading(now: hour(5, 6), kss: 8, calendar: cal))
        XCTAssertEqual(snap.oldReading(now: hour(5, 7), kss: 8, calendar: cal)?.lead, "Last seen 5 AM, likely tired")
    }

    func testAttentionOrderIsTiredNowOrSoonThenStateThenSoonestCrossingWithOldAndAsleepLast() {
        let rank = TeamOutlook.attentionRank
        let load = TeamOutlook.load
        // Severe now, likely tired at an old reading, within 3 hours: by the rank itself, whatever the state.
        XCTAssertEqual(rank(outlook(tired: true), load(.rested)), 0)
        XCTAssertEqual(rank(outlook(tired: true, age: 420), load(.rested)), 0.5)
        XCTAssertEqual(rank(outlook(hour: 9, lag: 3), load(.rested)), 3)
        // Then by state: Recovering with nothing ahead comes before Rested with a crossing 5 hours out.
        XCTAssertLessThan(rank(outlook(.recovering), load(.recovering)), rank(outlook(hour: 9, lag: 5), load(.rested)))
        // Same state: the sooner crossing first, and a named time before none.
        XCTAssertLessThan(rank(outlook(hour: 9, lag: 5), load(.rested)), rank(outlook(hour: 9, lag: 8), load(.rested)))
        XCTAssertLessThan(rank(outlook(hour: 9, lag: 8), load(.rested)), rank(outlook(), load(.rested)))
        // No forecast, old readings and asleep come after everyone, in that order.
        let tail = [rank(outlook(forecast: false), load(.fatigued)), rank(outlook(age: 240), load(.recovering)), rank(outlook(.asleep), load(.asleep))]
        XCTAssertEqual(tail, tail.sorted())
        XCTAssertGreaterThan(tail[0], rank(outlook(), load(.rested)))

        // The whole list, from rows. Newest hour anyone has: Dec 5, noon.
        let rested = TeamPerson(alias: "M", label: "Participant M",
                                rows: rows(from: hour(4, 20), to: hour(5, 12), sleep: [hour(4, 23)...hour(5, 6)]))
        let recovering = TeamPerson(alias: "R", label: "Participant R",
                                    rows: rows(from: hour(4, 20), to: hour(5, 12), sleep: [hour(4, 23)...hour(5, 6)], awake: .recovering))
        let asleep = TeamPerson(alias: "C", label: "Participant C",
                                rows: rows(from: hour(4, 12), to: hour(5, 12), sleep: [hour(5, 4)...hour(5, 12)]))
        let old = TeamPerson(alias: "O", label: "Participant O",
                             rows: rows(from: hour(4, 20), to: hour(5, 8), sleep: [hour(4, 23)...hour(5, 6)]))
        // Fatigued at the newest hour: severe now, whatever the model's number.
        let already = TeamPerson(alias: "Z", label: "Participant Z",
                                 rows: rows(from: hour(4, 20), to: hour(5, 12), sleep: [hour(4, 23)...hour(5, 6)], awake: .fatigued))
        let empty = TeamPerson(alias: "D", label: "Participant D", rows: [])
        let list = TeamOutlook.attention([rested, asleep, old, empty, recovering, already], timeZone: zone)
        XCTAssertEqual(list.map(\.alias), ["Z", "R", "M", "O", "C"])
        XCTAssertEqual(list[0].outlook?.words, "Severe sleepiness now")
        XCTAssertEqual(list.filter(\.flagged).map(\.alias), ["Z"])
        XCTAssertEqual(list[3].detail, "Last seen 8 AM · Rested by heart readings then")
        XCTAssertEqual(list[4].outlook?.words, "Asleep")
        // Usual bedtime from recorded main sleeps (3 hours or longer), as a circular mean across midnight.
        var cal = Calendar(identifier: .gregorian); cal.timeZone = zone
        XCTAssertEqual(TeamOutlook.usualBedHour(rested.rows, calendar: cal), 23)
        let twoNights = rows(from: hour(3, 12), to: hour(5, 12), sleep: [hour(3, 23)...hour(4, 6), hour(5, 1)...hour(5, 7), hour(4, 14)...hour(4, 15)])
        XCTAssertEqual(TeamOutlook.usualBedHour(twoNights, calendar: cal), 0)     // 11 PM and 1 AM; the 2 hour nap is not a main sleep
        XCTAssertNil(TeamOutlook.usualBedHour(rows(from: hour(5, 8), to: hour(5, 12), sleep: []), calendar: cal))
    }

    func testTeamRowCarriesTheNewestHoursStoredValueForwardAsTheWebsiteDoes() {
        // Invented numbers. Sleeps 4 AM to 11 AM, so the usual bedtime is 4 AM; newest hour 1 PM.
        func person(_ alertness: Double?) -> TeamPerson {
            var r = rows(from: hour(3, 12), to: hour(5, 13), sleep: [hour(4, 4)...hour(4, 11), hour(5, 4)...hour(5, 11)])
            r[r.count - 1].alertness = alertness
            r[r.count - 1].kss = alertness.map { ThreeProcess.kss(alertness: $0) }
            return TeamPerson(alias: "Q", label: "Participant Q", rows: r)
        }
        func firstSevere(_ alertness: Double) -> Int? {
            (1...16).first { ThreeProcess.kssAhead(alertness: alertness, clockHour: 13.5, lag: Double($0)) >= 7 }
        }
        func words(_ alertness: Double?) -> String? { TeamOutlook.attention([person(alertness)], timeZone: zone).first?.outlook?.words }
        // A low stored value (predicted sleepiness 6.4 now): the crossing comes from that value, not from the sleeps.
        let low = try! XCTUnwrap(firstSevere(7.0))
        XCTAssertLessThan(low, 13)                               // more than 2 hours before the 4 AM bedtime
        XCTAssertEqual(words(7.0), "Tired from about \(TeamOutlook.aboutHour((13 + low) % 24))")
        // A high stored value with the same sleeps: a later crossing, or none that is named.
        let high = firstSevere(13.0)
        XCTAssertNotEqual(high, low)
        XCTAssertEqual(words(13.0), high.map { $0 < 13 ? "Tired from about \(TeamOutlook.aboutHour((13 + $0) % 24))" : "" } ?? "")
        // No stored value: the phone's own run still answers.
        XCTAssertNotNil(words(nil))
    }

    func testNowCardLeadsWithTheSleepinessVerdictFromSevenUpAndTheBodyStateSecond() {
        // Invented numbers. The website's rule (heroVerdict): not Asleep, not Fatigued, predicted sleepiness 7 or more.
        let lead = TiredLead.make(state: .rested, kss: 7.4, hoursAwake: 18.2)
        XCTAssertEqual(TiredLead.headline, "Likely tired")
        XCTAssertEqual(lead?.second, "Rested by heart readings")
        XCTAssertEqual(lead?.sentence, "Rested by heart readings, but predicted sleepiness is severe: 7.4 of 9 after 18 h awake. Treat this as tired, not rested.")
        XCTAssertEqual(TiredLead.make(state: .recovering, kss: 7.0, hoursAwake: nil)?.sentence,
                       "Recovering by heart readings, but predicted sleepiness is severe: 7.0 of 9. Treat this as tired, not rested.")
        XCTAssertEqual(TiredLead.make(state: .active, kss: 8.1, hoursAwake: 0)?.second, "Active by heart readings")
        // Under 7 the body state leads, and a number just under the line is never rounded up to it.
        XCTAssertNil(TiredLead.make(state: .rested, kss: 6.99, hoursAwake: 18))
        XCTAssertNil(TiredLead.make(state: .rested, kss: nil, hoursAwake: 18))
        // Fatigued already says tired and Asleep is not scored: both lead as themselves.
        XCTAssertNil(TiredLead.make(state: .fatigued, kss: 8, hoursAwake: 20))
        XCTAssertNil(TiredLead.make(state: .asleep, kss: 8, hoursAwake: nil))
    }

    // MARK: Your day, around the clock (invented numbers)

    func testClockAnglesPutMidnightAtTheTopAndRunClockwise() {
        let c = CGPoint(x: 100, y: 100)
        func at(_ h: Double) -> CGPoint { DayClock.point(hour: h, radius: 50, center: c) }
        XCTAssertEqual(at(0).x, 100, accuracy: 1e-9); XCTAssertEqual(at(0).y, 50, accuracy: 1e-9)      // midnight: up
        XCTAssertEqual(at(6).x, 150, accuracy: 1e-9); XCTAssertEqual(at(6).y, 100, accuracy: 1e-9)     // 6 AM: right
        XCTAssertEqual(at(12).x, 100, accuracy: 1e-9); XCTAssertEqual(at(12).y, 150, accuracy: 1e-9)   // noon: down
        XCTAssertEqual(at(18).x, 50, accuracy: 1e-9); XCTAssertEqual(at(18).y, 100, accuracy: 1e-9)    // 6 PM: left
        // One hour is 15 degrees, and an arc across midnight keeps going the same way: 31 h is 7 AM, one turn on.
        XCTAssertEqual(DayClock.angle(hour: 1) - DayClock.angle(hour: 0), .pi / 12, accuracy: 1e-12)
        XCTAssertEqual(DayClock.angle(hour: 31) - DayClock.angle(hour: 7), 2 * .pi, accuracy: 1e-12)
        XCTAssertGreaterThan(DayClock.angle(hour: 31), DayClock.angle(hour: 23))
        XCTAssertEqual(at(31).x, at(7).x, accuracy: 1e-9); XCTAssertEqual(at(31).y, at(7).y, accuracy: 1e-9)
    }

    func testClockTurnsHoursIntoArcsUsualSleepAcrossMidnightAndEvents() {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = zone
        // Asleep 11 PM to 6 AM on two of three nights; a nap on one day only is not usual sleep.
        var r = rows(from: hour(2, 12), to: hour(5, 13),
                     sleep: [hour(3, 23)...hour(4, 6), hour(4, 23)...hour(5, 6), hour(4, 14)...hour(4, 15)])
        r[r.count - 1].state = .active                       // 1 PM on Dec 5
        r.removeAll { $0.start == hour(5, 9) }               // a missing hour splits the arc
        let arcs = DayClock.stateArcs(rows: r, dayStart: hour(5, 0))
        XCTAssertEqual(arcs, [DayClock.StateArc(start: 0, end: 7, state: .asleep), DayClock.StateArc(start: 7, end: 9, state: .rested),
                              DayClock.StateArc(start: 10, end: 13, state: .rested), DayClock.StateArc(start: 13, end: 14, state: .active)])
        XCTAssertEqual(DayClock.usualSleep(rows: r, calendar: cal), [DayClock.Span(start: 23, end: 31)])
        XCTAssertEqual(DayClock.words(DayClock.Span(start: 23, end: 31)), "11 PM to 7 AM")
        XCTAssertEqual(DayClock.usualSleep(rows: rows(from: hour(5, 8), to: hour(5, 12), sleep: []), calendar: cal), [])
        // Two separate usual sleeps stay two spans.
        let two = rows(from: hour(4, 0), to: hour(4, 23), sleep: [hour(4, 1)...hour(4, 4), hour(4, 14)...hour(4, 15)])
        XCTAssertEqual(DayClock.usualSleep(rows: two, calendar: cal), [DayClock.Span(start: 1, end: 5), DayClock.Span(start: 14, end: 16)])
        // Events are cut to the day; one that ended before it is dropped.
        let events = [CalEvent(id: "a", title: "Invented", start: hour(4, 23), end: hour(5, 1)),
                      CalEvent(id: "b", title: "Invented", start: hour(5, 10), end: hour(5, 11).addingTimeInterval(1800)),
                      CalEvent(id: "c", title: "Invented", start: hour(4, 9), end: hour(4, 10))]
        let clock = DayClock.make(rows: r, dayStart: hour(5, 0), events: events, now: hour(5, 13).addingTimeInterval(1800),
                                  lows: [6.5, 27.5, -1], ownLow: 6.5, calendar: cal)
        XCTAssertEqual(clock.events, [DayClock.Span(start: 0, end: 1), DayClock.Span(start: 10, end: 11.5)])
        XCTAssertEqual(clock.now, 13.5)
        XCTAssertEqual(clock.lows, [6.5, 3.5, 23])
        XCTAssertNil(DayClock.make(rows: r, dayStart: hour(5, 0), events: [], now: hour(6, 2), lows: [], ownLow: nil, calendar: cal).now)
        // The heart-rate low hour is read from people.json's circadian.phi, and is optional.
        let people = try! JSONDecoder().decode([FeedPerson].self, from: Data(#"[{"alias":"Q","circadian":{"phi":6.4,"amp":20}},{"alias":"R"}]"#.utf8))
        XCTAssertEqual(people.map(\.heartLowHour), [6.4, nil])
    }

    func testCompareLinesAreTheWebsitesSentencesAndTheRingLeadsWithTheHeartRateLow() {
        // Invented numbers and aliases.
        var mine = [BodyState?](repeating: .rested, count: 24), theirs = [BodyState?](repeating: .rested, count: 24)
        for h in 0..<7 { mine[h] = .asleep; theirs[h] = .asleep }
        theirs[7] = .asleep                      // one asleep, one awake: counted, but listed after waking differences
        theirs[10] = .recovering; theirs[15] = .active; theirs[16] = .active; theirs[20] = .recovering
        mine[23] = nil                           // an hour only one of them has data for
        let me = DayClock.Side(name: nil, low: 5.23, usual: mine)
        let friend = DayClock.Side(name: "Participant R", low: 3.3, usual: theirs)
        XCTAssertEqual(DayClock.compareLines(me, friend), [
            "Your heart rate is lowest around 5:14 AM and Participant R's around 3:18 AM, 1.9 hours earlier.",
            "The usual state differs in 5 of the 23 hours both have data for.",
            "At 10:00 AM: you are usually Rested, Participant R is usually Recovering.",
            "At 3:00 PM: you are usually Rested, Participant R is usually Active.",
            "At 4:00 PM: you are usually Rested, Participant R is usually Active.",
        ])
        // Named on both sides, the same low, the same day; and nothing said without data.
        let q = DayClock.Side(name: "Participant Q", low: 3.2, usual: theirs)
        XCTAssertEqual(DayClock.compareLines(q, friend), [
            "Participant Q's heart rate and Participant R's are lowest at about the same time, around 3:12 AM.",
            "In the 24 hours both have data for, the usual state is the same.",
        ])
        XCTAssertEqual(DayClock.compareLines(DayClock.Side(name: nil, low: nil, usual: []), friend), [])
        XCTAssertEqual(DayClock.compareLines(DayClock.Side(name: nil, low: 23.5, usual: []), DayClock.Side(name: "Participant S", low: 0.5, usual: [])),
                       ["Your heart rate is lowest around 11:30 PM and Participant S's around 12:30 AM, 1.0 hour later."])
        // The shorter way round the clock, across midnight; and the clock words.
        XCTAssertEqual(DayClock.hoursLater(1, than: 23), 2)
        XCTAssertEqual(DayClock.hoursLater(23, than: 1), -2)
        XCTAssertEqual(DayClock.clockTime(5.23), "5:14 AM")
        XCTAssertEqual(DayClock.clockTime(0), "12:00 AM")
        XCTAssertEqual(DayClock.clockTime(23.999), "12:00 AM")
        XCTAssertEqual(DayClock.hourLabel(15), "3:00 PM")

        // The ring: usual states from the feed when it has all 24, the rank among the others, and the line for now.
        var cal = Calendar(identifier: .gregorian); cal.timeZone = zone
        let feed: [String?] = (0..<24).map { $0 < 7 ? "asleep" : ($0 == 12 ? nil : ($0 < 12 ? "rested" : "recovering")) }
        let clock = DayClock.make(rows: [], usualFromFeed: feed, dayStart: hour(5, 0), events: [], now: hour(5, 14).addingTimeInterval(600),
                                  lows: [3.3, 6.0, 7.5], ownLow: 5.23, calendar: cal)
        XCTAssertEqual(clock.states, [DayClock.StateArc(start: 0, end: 7, state: .asleep), DayClock.StateArc(start: 7, end: 12, state: .rested),
                                      DayClock.StateArc(start: 13, end: 24, state: .recovering)])
        XCTAssertEqual(clock.summary(me: true), "Heart rate lowest about 5:14 AM")
        XCTAssertEqual(clock.centerLines, ["5:14 AM", "heart rate lowest", "earlier than 2 of 3 others"])
        XCTAssertEqual(clock.nowLine(name: nil, live: true), "Now, 2:00 PM. You are usually Recovering at this hour.")
        XCTAssertEqual(clock.nowLine(name: "Participant Q", live: false), "Newest reading, 2:00 PM. Participant Q is usually Recovering at this hour.")
        // Without the feed's list: the most common recorded state at each clock hour. The thumbnail has no dots or words.
        var r = rows(from: hour(3, 0), to: hour(5, 23), sleep: [hour(3, 0)...hour(3, 6), hour(4, 0)...hour(4, 6), hour(5, 0)...hour(5, 3)])
        for i in r.indices where cal.component(.hour, from: r[i].start) == 15 && r[i].start != hour(3, 15) { r[i].state = .active }
        let small = DayClock.thumbnail(rows: r, usualFromFeed: nil, dayStart: hour(5, 0), now: hour(5, 9), calendar: cal)
        XCTAssertEqual(small.usual[3], .asleep); XCTAssertEqual(small.usual[5], .asleep); XCTAssertEqual(small.usual[9], .rested); XCTAssertEqual(small.usual[15], .active)
        XCTAssertEqual(small.now, 9)
        XCTAssertTrue(small.lows.isEmpty); XCTAssertTrue(small.centerLines.isEmpty); XCTAssertTrue(small.events.isEmpty)
        XCTAssertEqual(small.summary(me: true), "Your usual day on a 24-hour clock")
        XCTAssertNil(DayClock.make(rows: [], dayStart: hour(5, 0), events: [], now: hour(5, 9), lows: [], ownLow: nil, calendar: cal).nowLine(name: nil, live: true))
    }

    func testPossiblyAsleepLiveReadingIsNeverCountedAsRecoveringOrFatigued() throws {
        let rule = try XCTUnwrap(SignalsFile.decode(Data(#"""
        {"rules": [], "people": {}, "possibly_asleep": {"label": "Possibly asleep", "note": "n", "rule": "r",
          "group": {"hr_high": 80.0, "usual_hours": [3, 4, 5]}, "people": {}}}
        """#.utf8))?.possiblyAsleep)
        var cal = Calendar(identifier: .gregorian); cal.timeZone = zone
        let t = hour(5, 4).addingTimeInterval(600)
        let live = MySnapshot(personLabel: "Live band", state: .recovering, stateBasis: .engine,
                              reading: LiveReading(time: t, hr: 60, steps: 0),
                              rows: [HourRow(start: hour(5, 3), state: .rested, basis: .engine), HourRow(start: hour(5, 4), state: .recovering, basis: .engine)],
                              isLive: true, asOf: t)
        let marked = live.markingPossiblyAsleep(rule, alias: nil, calendar: cal)
        XCTAssertTrue(marked.possiblyAsleep)
        XCTAssertEqual(marked.state, .unknown)
        XCTAssertEqual(marked.bandState, .recovering)
        XCTAssertEqual(marked.rows.map(\.state), [.rested, .unknown])
        XCTAssertFalse(marked.rows.contains { $0.state == .recovering || $0.state == .fatigued })
        // The website's own answer on the live route is preferred, with its words as returned.
        let now = try JSONDecoder().decode(FeedNow.self, from: Data(#"""
        {"people":[{"alias":"live","label":"Live band","state":"fatigued","live":true,"possibly_asleep":{"label":"Possibly asleep","note":"Invented note."}}]}
        """#.utf8))
        let words = try XCTUnwrap(now.people.first?.possiblyAsleep)
        XCTAssertEqual(now.people.first?.state, .fatigued)
        var awake = live; awake.reading?.steps = 900; awake.state = .fatigued
        let said = awake.markingPossiblyAsleep(saidByWebsite: words)
        XCTAssertTrue(said.possiblyAsleep)
        XCTAssertEqual(said.state, .unknown)
        XCTAssertEqual(said.bandState, .fatigued)
        XCTAssertEqual(said.asleepWords?.note, "Invented note.")
        XCTAssertEqual(said.ifAwakeLine, "If awake: Fatigued")
        XCTAssertNil(awake.ifAwakeLine)
        let group = try JSONDecoder().decode(PossiblyAsleep.self, from: Data(#"{"label":"Possibly asleep","note":"n","basis":"group"}"#.utf8))
        XCTAssertEqual(group.basis, "group")
        XCTAssertNil(words.basis)
        XCTAssertEqual(awake.markingPossiblyAsleep(saidByWebsite: nil), awake)
        // Not met (steps), a stored hour, or no rule: unchanged.
        var moving = live; moving.reading?.steps = 40
        XCTAssertEqual(moving.markingPossiblyAsleep(rule, alias: nil, calendar: cal), moving)
        var stored = live; stored.isLive = false
        XCTAssertEqual(stored.markingPossiblyAsleep(rule, alias: nil, calendar: cal), stored)
        XCTAssertEqual(live.markingPossiblyAsleep(nil, alias: nil, calendar: cal), live)
    }

    func testLiveRowFollowIsOptionalAndTheNoteIsTheAgreedSentence() throws {
        func person(_ extra: String) throws -> FeedNowPerson {
            try XCTUnwrap(JSONDecoder().decode(FeedNow.self, from: Data(#"{"people":[{"alias":"live","label":"Live band","state":"rested","live":true\#(extra)}]}"#.utf8)).people.first)
        }
        XCTAssertEqual(try person(#","follow":"auto""#).follow, "auto")
        XCTAssertEqual(try person(#","follow":"pinned""#).follow, "pinned")
        XCTAssertNil(try person("").follow)
        let note = MainActor.assumeIsolated { AppModel.followsNewestNote }
        XCTAssertEqual(note, "This row follows whichever band synced most recently, so it can be a different wearer from one reading to the next.")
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

    func testVoiceToTextSaysPlainlyWhatStandsInTheWayAndNeverSendsByItself() {
        XCTAssertNil(VoiceInput.problem(speech: .allowed, microphone: .allowed, recognizerAvailable: true))
        XCTAssertEqual(VoiceInput.problem(speech: .denied, microphone: .notAsked, recognizerAvailable: true), .speechDenied)
        XCTAssertEqual(VoiceInput.problem(speech: .allowed, microphone: .denied, recognizerAvailable: true), .microphoneDenied)
        XCTAssertEqual(VoiceInput.problem(speech: .restricted, microphone: .notAsked, recognizerAvailable: true), .restricted)
        XCTAssertEqual(VoiceInput.problem(speech: .allowed, microphone: .allowed, recognizerAvailable: false), .recognizerUnavailable)
        for p in [VoiceInput.Problem.speechDenied, .microphoneDenied, .restricted, .recognizerUnavailable, .noMicrophone, .couldNotStart, .heardNothing] {
            XCTAssertTrue(VoiceInput.message(p).contains("You can still type"), "\(p)")
        }
        XCTAssertTrue(VoiceInput.message(.speechDenied).contains("Speech Recognition"))
        XCTAssertTrue(VoiceInput.message(.microphoneDenied).contains("Microphone"))
        XCTAssertEqual(VoiceInput.label(listening: false), "Speak")
        XCTAssertEqual(VoiceInput.label(listening: true), "Stop")
        XCTAssertEqual(VoiceInput.joined(typed: "", spoken: "when should I rest"), "when should I rest")
        XCTAssertEqual(VoiceInput.joined(typed: "Today: ", spoken: "when should I rest"), "Today: when should I rest")
        XCTAssertEqual(VoiceInput.joined(typed: "typed", spoken: ""), "typed")
        XCTAssertEqual(VoiceInput.joined(typed: "", spoken: String(repeating: "a", count: ChatLimits.question + 50)).count, ChatLimits.question)
    }

    func testTheSmallRingOnNowShowsTheSameUsualDayAsTheFullRing() {
        let cal = Calendar(identifier: .gregorian)
        let start = cal.startOfDay(for: Date(timeIntervalSince1970: 1_796_000_000))
        var usual: [BodyState?] = Array(repeating: .rested, count: 24)
        for h in 0..<6 { usual[h] = .asleep }
        let feedUsual = usual.map { $0?.rawValue }
        let now = start.addingTimeInterval(13.5 * 3600)
        let small = DayClock.thumbnail(rows: [], usualFromFeed: feedUsual, dayStart: start, now: now, calendar: cal)
        let full = DayClock.make(rows: [], usualFromFeed: feedUsual, dayStart: start, events: [], now: now, lows: [], ownLow: nil, calendar: cal)
        XCTAssertEqual(small.usual, full.usual)
        XCTAssertEqual(small.usual[2], .asleep)
        XCTAssertEqual(small.usual[13], .rested)
        XCTAssertEqual(small.now, full.now)
        XCTAssertTrue(small.events.isEmpty)
    }

    func testSpokenAnswersArePlainAndPauseBetweenSentences() {
        XCTAssertEqual(AnswerReader.plain("Do it at **5:30 PM**."), "Do it at 5:30 PM.")
        XCTAssertEqual(AnswerReader.sentences("Do it at 5:30 PM. The 11 PM slot is flagged."), ["Do it at 5:30 PM.", "The 11 PM slot is flagged."])
        XCTAssertEqual(AnswerReader.sentences("Rest now"), ["Rest now"])
    }

    func testCalendarChoiceStartsWithAllAndGoesBackToAllWhenEveryOneIsOn() {
        let all = ["a", "b", "c"]
        let offB = CalendarStore.toggled(nil, id: "b", on: false, all: all)
        XCTAssertEqual(offB, ["a", "c"])
        XCTAssertEqual(CalendarStore.toggled(offB, id: "a", on: false, all: all), ["c"])
        XCTAssertNil(CalendarStore.toggled(offB, id: "b", on: true, all: all))
    }
}
