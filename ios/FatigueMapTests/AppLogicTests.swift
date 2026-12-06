import XCTest
@testable import FatigueMap

final class AppLogicTests: XCTestCase {
    private let tz = TimeZone(identifier: "America/Chicago")!
    private var cal: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = tz; return c }
    private func at(_ day: Int, _ hour: Double) -> Date {
        cal.date(from: DateComponents(year: 2026, month: 12, day: day))!.addingTimeInterval(hour * 3600)
    }

    // MARK: Feed decoding

    func testTimelineRowDecodesCurrentFields() throws {
        let json = #"{"A":[{"t":"2026-11-30T10:00:00-06:00","node":"n8","state":"rested","hr":55.8,"rmssd":91.1,"steps":0,"fatigue_risk":0.451,"alertness":12.4,"kss":3.16,"kss_personal":3.56}]}"#
        let rows = try JSONDecoder().decode([String: [FeedTimelineRow]].self, from: Data(json.utf8))
        let r = try XCTUnwrap(rows["A"]?.first)
        XCTAssertEqual(r.state, .rested)
        XCTAssertEqual(r.kss, 3.16)
        XCTAssertEqual(r.hourRow?.start, cal.date(from: DateComponents(year: 2026, month: 11, day: 30, hour: 10)))
    }

    func testTimelineRowToleratesMissingNullAndRenamedRiskFields() throws {
        // Only fatigue_risk: kss is rebuilt as risk x 7.
        var r = try JSONDecoder().decode(FeedTimelineRow.self, from: Data(#"{"t":"2026-12-05T11:00:00-06:00","state":"recovering","fatigue_risk":1.1}"#.utf8))
        XCTAssertEqual(try XCTUnwrap(r.kss), 7.7, accuracy: 1e-9)
        // Only alertness: kss = 10.6 - 0.6 x alertness.
        r = try JSONDecoder().decode(FeedTimelineRow.self, from: Data(#"{"t":"2026-12-05T11:00:00-06:00","state":"rested","alertness":12.4}"#.utf8))
        XCTAssertEqual(try XCTUnwrap(r.kss), 3.16, accuracy: 1e-9)
        // Nulls, a string number, an unknown state and an unknown extra field.
        r = try JSONDecoder().decode(FeedTimelineRow.self, from: Data(#"{"t":"2026-12-05T11:00:00-06:00","state":"dozing","hr":null,"kss":"6.5","new_field":{"a":1}}"#.utf8))
        XCTAssertEqual(r.state, .unknown)
        XCTAssertNil(r.hr)
        XCTAssertEqual(r.kss, 6.5)
        // Nothing at all about risk.
        r = try JSONDecoder().decode(FeedTimelineRow.self, from: Data(#"{"t":"2026-12-05T11:00:00-06:00","state":"asleep"}"#.utf8))
        XCTAssertNil(r.kss)
        XCTAssertEqual(r.state, .asleep)
    }

    func testNowDecodesLiveAnswerAndErrorAnswer() throws {
        let live = #"{"as_of":"2026-12-06T01:35:11-06:00","people":[{"alias":"Live","label":"Live","node":"n34","state":"rested","hours_fatigued_today":null,"live":true,"reading_age_minutes":4,"t":"2026-12-06T01:30:45-06:00","hr":97.1,"rmssd":113.3,"rmssd_age_minutes":84,"steps":1218,"hours_awake":null,"placement":{"method":"scaled"}}]}"#
        let now = try JSONDecoder().decode(FeedNow.self, from: Data(live.utf8))
        let p = try XCTUnwrap(now.people.first)
        XCTAssertEqual(p.state, .rested)
        XCTAssertEqual(p.hr, 97.1)
        XCTAssertNil(p.hoursAwake)
        XCTAssertEqual(p.rmssdAgeMinutes, 84)
        let err = try JSONDecoder().decode(FeedNow.self, from: Data(#"{"error":"no_recent_reading","message":"No heart-rate reading in the last 90 minutes."}"#.utf8))
        XCTAssertTrue(err.people.isEmpty)
        XCTAssertEqual(err.error, "no_recent_reading")
    }

    func testPersonLabelIsAnAlias() throws {
        let people = try JSONDecoder().decode([FeedPerson].self, from: Data(#"[{"alias":"A","label":"Participant A","hr_rest":50.3,"hr_moderate":106.4},{"alias":"B"}]"#.utf8))
        XCTAssertEqual(people.map(\.displayLabel), ["Participant A", "Participant B"])
    }

    // MARK: Sensor Bio parsing

    func testSensorBioParsers() {
        let bio = SensorBioClient.parseBiometrics(["data": [["timestamp": 1_796_500_000_000 as NSNumber, "bpm": 71.5, "hrv": 0], ["timestamp": 1_796_500_300 as NSNumber, "bpm": 70, "hrv": 44.0]]])
        XCTAssertEqual(bio.count, 2)
        XCTAssertEqual(bio[0].time.timeIntervalSince1970, 1_796_500_000, accuracy: 0.001)   // milliseconds
        XCTAssertEqual(bio[1].time.timeIntervalSince1970, 1_796_500_300, accuracy: 0.001)   // seconds
        let sleep = SensorBioClient.parseSleep(["data": [["sleep_onset": 1_796_500_000_000 as NSNumber, "wakeup_time": 1_796_525_200_000 as NSNumber], ["start_timestamp": 5, "end_timestamp": 4]]])
        XCTAssertEqual(sleep.count, 1)
        XCTAssertEqual(sleep[0].hours, 7, accuracy: 1e-9)
        XCTAssertTrue(SensorBioClient.parseSleep(nil).isEmpty)   // 204
        let steps = SensorBioClient.parseSteps(["metrics": [["type": "Calories", "timeseries": []], ["type": "Steps", "timeseries": [["time": "2026-12-05T09:00:00Z", "value": 812], ["time": "2026-12-05T17:00:00Z", "value": 4100]]]]])
        XCTAssertEqual(steps, [9: 812, 17: 4100])
    }

    func testRequestCarriesTheRightAuthorisation() {
        let key = SensorBioClient(auth: .apiKey("k", userId: "u1")).request("v1/sleep", ["date": "2026-12-05"])
        XCTAssertEqual(key.value(forHTTPHeaderField: "Authorization"), "APIKey k")
        XCTAssertEqual(key.url?.absoluteString, "https://api.sensorbio.com/v1/sleep?date=2026-12-05&user_id=u1")
        let bearer = SensorBioClient(auth: .bearer("t")).request("v1/biometrics", ["last-timestamp": "5", "limit": "50"])
        XCTAssertEqual(bearer.value(forHTTPHeaderField: "Authorization"), "Bearer t")
        XCTAssertEqual(bearer.url?.absoluteString, "https://api.sensorbio.com/v1/biometrics?last-timestamp=5&limit=50")
    }

    // MARK: OAuth helpers

    func testOAuthHelpers() throws {
        let config = SensorBioOAuth.Config(clientId: "abc", clientSecret: "s", redirectURI: "fatiguemap://oauth")
        let url = SensorBioOAuth.authorizeURL(config, state: "xyz")
        XCTAssertEqual(url.absoluteString, "https://auth.sensorbio.com/authorize?response_type=code&client_id=abc&redirect_uri=fatiguemap://oauth&state=xyz")
        XCTAssertEqual(try SensorBioOAuth.code(fromRedirect: URL(string: "fatiguemap://oauth?code=c123&state=xyz")!, expectedState: "xyz"), "c123")
        XCTAssertThrowsError(try SensorBioOAuth.code(fromRedirect: URL(string: "fatiguemap://oauth?code=c123&state=other")!, expectedState: "xyz"))
        XCTAssertThrowsError(try SensorBioOAuth.code(fromRedirect: URL(string: "fatiguemap://oauth?error=access_denied")!, expectedState: "xyz"))
        XCTAssertEqual(String(data: SensorBioOAuth.formBody([("grant_type", "authorization_code"), ("redirect_uri", "fatiguemap://oauth")]), encoding: .utf8),
                       "grant_type=authorization_code&redirect_uri=fatiguemap%3A%2F%2Foauth")
        // {"exp":1796500000}
        let payload = Data(#"{"exp":1796500000}"#.utf8).base64EncodedString().replacingOccurrences(of: "=", with: "")
        XCTAssertEqual(SensorBioOAuth.jwtExpiry("h.\(payload).s")?.timeIntervalSince1970, 1_796_500_000)
        XCTAssertNil(SensorBioOAuth.jwtExpiry("not-a-jwt"))
    }

    // MARK: Sleep plan and calendar advice

    private func forecast(now: Date, stayAwakeUntil: Date, recorded: [SleepEpisode]) -> Forecast {
        let habits = SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings)
        let eps = SleepPlan.episodes(recorded: recorded, now: now, habits: habits, stayAwakeUntil: stayAwakeUntil,
                                     through: now.addingTimeInterval(48 * 3600), timeZone: tz)
        return Forecast(curve: SleepinessCurve(episodes: eps, timeZone: tz, now: now), habits: habits,
                        basis: recorded.last.map { .recorded($0) } ?? .assumed, now: now)
    }

    func testSleepPlanAssumesLastNightWhenNothingIsRecorded() {
        let now = at(6, 14)
        let eps = SleepPlan.episodes(recorded: [], now: now, habits: SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings),
                                     stayAwakeUntil: now, through: at(8, 0), timeZone: tz)
        XCTAssertEqual(eps.first, SleepEpisode(start: at(5, 23), end: at(6, 7), assumed: true))
        XCTAssertEqual(eps.dropFirst().first, SleepEpisode(start: at(6, 23), end: at(7, 7), assumed: true))
        XCTAssertTrue(eps.allSatisfy(\.assumed))
    }

    func testStayingAwakePushesTheNextSleepBack() {
        let now = at(6, 14)
        let eps = SleepPlan.episodes(recorded: [SleepEpisode(start: at(6, 1), end: at(6, 7))], now: now,
                                     habits: SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings),
                                     stayAwakeUntil: at(7, 0), through: at(8, 0), timeZone: tz)
        XCTAssertEqual(eps[0].assumed, false)
        XCTAssertEqual(eps[1], SleepEpisode(start: at(7, 0), end: at(7, 7), assumed: true))
    }

    func testInTheSmallHoursTheRestOfTheNightIsAssumedSleep() {
        let now = at(6, 2)   // 2 AM, awake, nothing recorded
        let habits = SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings)
        let eps = SleepPlan.episodes(recorded: [], now: now, habits: habits, stayAwakeUntil: now, through: at(8, 0), timeZone: tz)
        XCTAssertEqual(eps[0], SleepEpisode(start: at(4, 23), end: at(5, 7), assumed: true))   // the last night that has ended
        XCTAssertEqual(eps[1], SleepEpisode(start: now, end: at(6, 7), assumed: true))         // the rest of tonight
        XCTAssertEqual(eps[2], SleepEpisode(start: at(6, 23), end: at(7, 7), assumed: true))
        // Staying awake past the window instead: no sleep until the next usual night.
        let awake = SleepPlan.episodes(recorded: [], now: now, habits: habits, stayAwakeUntil: at(6, 12), through: at(8, 0), timeZone: tz)
        XCTAssertEqual(awake[1], SleepEpisode(start: at(6, 23), end: at(7, 7), assumed: true))
    }

    func testUsualTimesFromRecordedNights() throws {
        let h = try XCTUnwrap(SleepHabits.from(recorded: [SleepEpisode(start: at(3, 23.5), end: at(4, 7)), SleepEpisode(start: at(5, 0.5), end: at(5, 8)),
                                                          SleepEpisode(start: at(5, 14), end: at(5, 15))], timeZone: tz))
        XCTAssertEqual(h.bedHour, 0, accuracy: 0.01)      // midway between 11:30 PM and 12:30 AM, across midnight
        XCTAssertEqual(h.wakeHour, 7.5, accuracy: 0.01)
        XCTAssertEqual(h.basis, .recorded(nights: 2))     // the one-hour nap is not a main sleep
    }

    /// Short sleep (4 to 6 AM), now 2 PM: a late-evening event is in a high-risk hour and
    /// the suggestion is a free, lower slot the same day.
    func testLateEventIsFlaggedAndGetsAFreeLowerSlot() throws {
        let now = at(6, 14)
        let f = forecast(now: now, stayAwakeUntil: at(7, 0), recorded: [SleepEpisode(start: at(6, 4), end: at(6, 6))])
        let study = CalEvent(id: "study", title: "Study block", start: at(6, 23), end: at(7, 0))
        let busy = CalEvent(id: "lab", title: "Lab", start: at(6, 15), end: at(6, 17))
        let done = CalEvent(id: "done", title: "Breakfast", start: at(6, 8), end: at(6, 9))
        let advice = CalendarAdvisor.advise(events: [study, busy, done], dayStart: at(6, 0), forecast: f, now: now, dayName: "today")
        XCTAssertEqual(advice.map(\.event.id), ["done", "lab", "study"])
        XCTAssertEqual(advice[0].status, .notScored)
        XCTAssertEqual(advice[1].status, .clear)
        let flagged = advice[2]
        XCTAssertEqual(flagged.status, .highRisk)
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(flagged.peakKSS), Science.kssSevere)
        let slot = try XCTUnwrap(flagged.suggestion)
        XCTAssertEqual(slot.end.timeIntervalSince(slot.start), 3600)                     // long enough
        XCTAssertGreaterThanOrEqual(slot.start, now)                                     // not in the past
        XCTAssertFalse(slot.start < busy.end && slot.end > busy.start)                   // free
        XCTAssertLessThan(slot.peakKSS, Science.kssSevere)                               // under the line
        XCTAssertLessThan(slot.meanKSS, try XCTUnwrap(f.curve.meanKSS(from: study.start, to: study.end)))
        XCTAssertEqual(cal.component(.minute, from: slot.start) % 30, 0)                 // on the half hour
        let text = try XCTUnwrap(flagged.text)
        XCTAssertTrue(text.hasPrefix("Your 11 PM Study block falls in a high-risk hour"), text)
        XCTAssertTrue(text.contains("Your best free slot today is"), text)
    }

    func testEventInUsualSleepHoursIsCalledOut() {
        let now = at(6, 14)
        let f = forecast(now: now, stayAwakeUntil: now, recorded: [SleepEpisode(start: at(5, 23), end: at(6, 7))])
        let early = CalEvent(id: "run", title: "Early run", start: at(7, 5.5), end: at(7, 6.5))
        let advice = CalendarAdvisor.advise(events: [early], dayStart: at(7, 0), forecast: f, now: now, dayName: "tomorrow")
        XCTAssertEqual(advice.first?.status, .sleepHours)
    }

    func testRangeWording() {
        XCTAssertEqual(CalendarAdvisor.range(at(6, 16), at(6, 17)), "4 to 5 PM")
        XCTAssertEqual(CalendarAdvisor.range(at(6, 11.5), at(6, 13)), "11:30 AM to 1 PM")
    }

    // MARK: Pipeline and outlook on the invented sample

    func testSamplePipelineBuildsABaselineAndUsesTheRules() throws {
        let now = at(6, 19.66)
        let snap = SampleData.snapshot(now: now, age: 25, sleepNeed: Science.sleepNeedHours)
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(snap.baseline).usableHours, Science.minOwnHours)
        XCTAssertEqual(snap.rows.count, 120)
        let states = Set(snap.rows.map(\.state))
        XCTAssertTrue(states.isSuperset(of: [.rested, .active, .recovering, .asleep]), "\(states)")
        // Every Active hour has the steps or the heart rate for it.
        let line = Science.moderateHeartRate(resting: try XCTUnwrap(snap.restingHR), age: 25)
        for r in snap.rows where r.state == .active {
            XCTAssertTrue((r.steps ?? 0) >= Science.activeStepsPerHour || (r.hr ?? 0) >= line - 1e-9)
        }
        // Every Fatigued hour is predicted severely sleepy.
        for r in snap.rows where r.state == .fatigued { XCTAssertGreaterThanOrEqual(try XCTUnwrap(r.kss), Science.kssSevere) }
    }

    func testAgeMovesOnlyTheActiveLine() {
        // 0.40 x 0.7 = 0.28 bpm per year (web/lib/age.ts: lineForAge).
        let at25 = Science.moderateHeartRate(resting: 60, age: 25)
        let at45 = Science.moderateHeartRate(resting: 60, age: 45)
        XCTAssertEqual(at25 - at45, 0.28 * 20, accuracy: 1e-9)
        // The sleepiness model takes no age: same rows' kss whatever the age.
        let now = at(6, 19.66)
        let a = SampleData.snapshot(now: now, age: 25, sleepNeed: 8.16).rows.map(\.kss)
        let b = SampleData.snapshot(now: now, age: 60, sleepNeed: 8.16).rows.map(\.kss)
        XCTAssertEqual(a, b)
    }

    func testOutlookSaysSoonWhenTheModelCrossesWithinThreeHours() {
        let now = at(6, 22)
        let f = forecast(now: now, stayAwakeUntil: at(7, 16), recorded: [SleepEpisode(start: at(6, 2), end: at(6, 6))])
        let k = f.curve.kss(at: now) ?? 0
        let o = OutlookBuilder.describe(who: "You", second: true, state: .rested, now: now, curve: f.curve, rows: [], calendar: cal)
        if k >= Science.kssSevere {
            XCTAssertEqual(o.verdict, .now)
        } else {
            XCTAssertEqual(o.verdict, .soon)
            XCTAssertTrue(o.headline.contains("a tired stretch is likely from about"), o.headline)
        }
        let asleep = OutlookBuilder.describe(who: "You", second: true, state: .asleep, now: now, curve: f.curve, rows: [], calendar: cal)
        XCTAssertEqual(asleep.headline, "You are asleep now.")
    }

    func testPatternCountNeedsEveryFollowingHourRecorded() {
        let base = at(1, 0)
        func row(_ i: Int, _ s: BodyState, kss: Double? = 4) -> HourRow { HourRow(start: base.addingTimeInterval(Double(i) * 3600), state: s, kss: kss) }
        // hour 0 rested, followed by 3 recorded hours with a fatigued one: a hit. hour 10 rested with a gap after: not counted.
        let rows = [row(0, .rested), row(1, .active), row(2, .fatigued), row(3, .recovering), row(10, .rested), row(11, .active)]
        let t = OutlookBuilder.tiredWithin(rows: rows, from: .rested, calendar: cal)
        XCTAssertEqual(t.n, 1)
        XCTAssertEqual(t.hits, 1)
    }

    // MARK: Ask about my day

    func testChatContextMatchesTheWebsiteShape() throws {
        let now = at(6, 15)
        let rows = [HourRow(start: at(6, 13), state: .rested, hr: 60, kss: 3.44), HourRow(start: at(6, 14), state: .unknown, kss: 4),
                    HourRow(start: at(5, 14), state: .active, kss: 3)]
        let event = CalEvent(id: "1", title: String(repeating: "x", count: 200), start: at(6, 21), end: at(6, 22), calendarName: nil)
        let advice = [EventAdvice(event: event, status: .highRisk, peakKSS: 7.2, suggestion: nil, text: "t")]
        let ctx = try XCTUnwrap(ChatContextBuilder.build(
            subject: "You", sample: false, state: .recovering, sleepiness: 5.26, readingAgeMinutes: 2.04, asOf: now, outlook: nil, rows: rows,
            habits: SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings), recordedSleeps: [SleepEpisode(start: at(5, 23), end: at(6, 7))],
            events: advice, calendarLine: nil, timeZone: tz))
        XCTAssertEqual(ctx.now, .init(state: "recovering", sleepiness: 5.3, reading_age_minutes: 2.0))
        XCTAssertEqual(ctx.day?.hours, [.init(h: 13, state: "rested", sleepiness: 3.4)])   // other day and unclear hour left out
        XCTAssertEqual(ctx.sleep, .init(usual_bed_hour: 23, usual_wake_hour: 7, average_hours: 8, nights: 1))
        XCTAssertEqual(ctx.events?.first?.title.count, 80)
        XCTAssertEqual(ctx.events?.first?.flagged, true)
        // Heart rate and HRV are never part of the request.
        let body = String(data: try JSONEncoder().encode(ChatRequest(question: "q", context: ctx, history: [])), encoding: .utf8)!
        XCTAssertFalse(body.contains("hr"))
        XCTAssertFalse(body.contains("rmssd"))
        let keys = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any])
        XCTAssertEqual(Set(keys.keys), ["question", "context", "history"])
        // "No clear state" is not a state the route accepts.
        XCTAssertNil(ChatContextBuilder.build(subject: "You", sample: false, state: .unknown, sleepiness: nil, readingAgeMinutes: nil, asOf: now,
                                              outlook: nil, rows: [], habits: SleepHabits(bedHour: 23, wakeHour: 7, basis: .settings),
                                              recordedSleeps: [], events: [], calendarLine: nil, timeZone: tz))
    }

    func testChatReplies() throws {
        XCTAssertEqual(try FatigueMapChat.parse(status: 200, data: Data(#"{"answer":"Hi","model":"m"}"#.utf8)), ChatAnswer(answer: "Hi", model: "m"))
        XCTAssertThrowsError(try FatigueMapChat.parse(status: 429, data: Data(#"{"error":"chat_busy","message":"x"}"#.utf8))) {
            XCTAssertEqual($0 as? ChatError, .slowDown)
            XCTAssertTrue(($0 as? ChatError)?.errorDescription?.contains("Try again in a minute") ?? false)
        }
        XCTAssertThrowsError(try FatigueMapChat.parse(status: 503, data: Data(#"{"error":"chat_not_configured","message":"Not set up."}"#.utf8))) {
            XCTAssertEqual($0 as? ChatError, .message("Not set up."))
        }
        XCTAssertEqual(FatigueMapChat().url.absoluteString, "https://fatigue-map-gamma.vercel.app/api/chat")
        XCTAssertEqual(ChatContextBuilder.history([("a", "b"), ("c", nil)]), [ChatTurn(role: "user", content: "a"), ChatTurn(role: "assistant", content: "b")])
    }

    // MARK: Direct band

    func testSDKTokenReplies() throws {
        let ok = try SDKTokenService.parse(status: 200, data: Data(#"{"sdk_token":"sbst_test","organization_id":"org-1","expires_at":"2026-12-06T12:05:00Z"}"#.utf8))
        XCTAssertEqual(ok.sdkToken, "sbst_test")
        XCTAssertEqual(ok.organizationId, "org-1")
        func error(_ status: Int, _ body: String = #"{"error":"x","message":"Said by the site."}"#) -> SDKTokenError? {
            do { _ = try SDKTokenService.parse(status: status, data: Data(body.utf8)); return nil } catch { return error as? SDKTokenError }
        }
        XCTAssertEqual(error(401), .wrongCode("Said by the site."))
        XCTAssertEqual(error(429), .slowDown("Said by the site."))
        XCTAssertEqual(error(503), .notSetUp("Said by the site."))
        XCTAssertTrue(error(503)?.errorDescription?.hasPrefix("Pairing is not switched on on the server yet.") ?? false)
        let refused = error(502, #"{"error":"sdk_upstream_failed","message":"Sensor Bio refused to issue a pairing pass (status 403).","upstream_status":403}"#)
        XCTAssertEqual(refused, .upstream("Sensor Bio refused to issue a pairing pass (status 403).", status: 403))
        XCTAssertTrue(refused?.errorDescription?.contains("Sensor Bio status: 403") ?? false)
        XCTAssertEqual(error(502, #"{"error":"sdk_upstream_failed","message":"Sensor Bio could not be reached.","upstream_status":null}"#),
                       .upstream("Sensor Bio could not be reached.", status: nil))
        XCTAssertEqual(error(404, "<html>"), .notSetUp(nil))
        XCTAssertEqual(error(200, #"{"sdk_token":"","organization_id":"org"}"#), .badReply(nil))
        // No expiry sent: five minutes from now.
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(try SDKTokenService.parse(status: 200, data: Data(#"{"sdk_token":"sbst_x","organization_id":"o","expires_at":null}"#.utf8), now: t0).expiresAt,
                       t0.addingTimeInterval(300))
        let req = SDKTokenService.request(url: SDKTokenService().url, code: "c0de")
        XCTAssertEqual(req.url?.absoluteString, "https://fatigue-map-gamma.vercel.app/api/sdk/token")
        XCTAssertEqual(req.httpMethod, "POST")
        XCTAssertEqual(req.value(forHTTPHeaderField: "x-pairing-code"), "c0de")
        XCTAssertEqual(req.cachePolicy, .reloadIgnoringLocalCacheData)
    }

    func testBandEpochsAreMillisecondsOrSeconds() {
        XCTAssertEqual(BandMapping.date(epoch: 1_796_500_000_000), Date(timeIntervalSince1970: 1_796_500_000))
        XCTAssertEqual(BandMapping.date(epoch: 1_796_500_000), Date(timeIntervalSince1970: 1_796_500_000))
    }

    func testBandReadingsBecomeHourlyRecords() {
        let now = at(6, 15.5)
        var h = BandHistory()
        h.hr = [BandSample(time: at(6, 13.1), value: 60), BandSample(time: at(6, 13.9), value: 70), BandSample(time: at(6, 14.5), value: 0)]
        h.hrv = [BandSample(time: at(6, 13.5), value: 48)]
        h.steps = [BandSample(time: at(6, 13.2), value: 300), BandSample(time: at(6, 13.7), value: 900)]
        h.sleeps = [SleepEpisode(start: at(5, 23), end: at(6, 7))]
        let recs = BandMapping.records(h, now: now, hours: 24)
        XCTAssertEqual(recs.count, 24)
        XCTAssertEqual(recs.last?.start, at(6, 15))
        let one = recs.first { $0.start == at(6, 13) }
        XCTAssertEqual(one, HourlyRecord(start: at(6, 13), hr: 65, rmssd: 48, steps: 1200, asleep: false))
        let two = recs.first { $0.start == at(6, 14) }
        XCTAssertEqual(two, HourlyRecord(start: at(6, 14), hr: nil, rmssd: nil, steps: 0, asleep: false))   // a 0 bpm reading is not a heart rate
        XCTAssertEqual(recs.filter(\.asleep).count, 8)
        h.steps = nil
        XCTAssertNil(BandMapping.records(h, now: now, hours: 3).last?.steps)   // a failed read is not "no steps"
    }

    func testBandSnapshotSaysWhatIsMissing() throws {
        let now = at(6, 15.5)
        XCTAssertThrowsError(try BandMapping.snapshot(BandHistory(), liveHR: nil, liveHRV: nil, now: now, age: 25, sleepNeed: 8.16, groupModerateHR: nil, timeZone: tz))
        // Heart rate only, from the live stream: no HRV, steps or sleep.
        let snap = try BandMapping.snapshot(BandHistory(), liveHR: BandSample(time: now.addingTimeInterval(-60), value: 72), liveHRV: nil,
                                            now: now, age: 25, sleepNeed: 8.16, groupModerateHR: nil, timeZone: tz)
        XCTAssertEqual(snap.reading?.hr, 72)
        XCTAssertNil(snap.reading?.rmssd)
        XCTAssertTrue(snap.isLive)
        XCTAssertEqual(snap.state, .unknown)   // no sleep, steps or HRV: nothing can honestly be said
        XCTAssertTrue(snap.notes.contains { $0.contains("no HRV") })
        XCTAssertTrue(snap.notes.contains { $0.contains("Steps could not be read") })
        XCTAssertTrue(snap.notes.contains { $0.contains("No sleep") })
        // 1,000 steps in the hour is Active by the steps rule, with no HRV needed.
        var h = BandHistory()
        h.steps = [BandSample(time: at(6, 15.2), value: 1400)]
        h.hr = [BandSample(time: at(6, 15.3), value: 101)]
        let active = try BandMapping.snapshot(h, liveHR: nil, liveHRV: nil, now: now, age: 25, sleepNeed: 8.16, groupModerateHR: nil, timeZone: tz)
        XCTAssertEqual(active.state, .active)
        XCTAssertEqual(active.reading?.time, at(6, 15.3))
    }

    func testBandIsNeverStartedInTheSimulator() async {
        let band = await BandController()
        let supported = await BandController.isSupported
        XCTAssertFalse(supported)
        await band.start(base: "https://example.invalid")
        let started = await band.started
        XCTAssertFalse(started)
        do {
            _ = try await band.snapshot(base: "https://example.invalid", now: Date(), age: 25, sleepNeed: 8.16, groupModerateHR: nil)
            XCTFail("expected a clear error")
        } catch {
            XCTAssertTrue((error as? SourceError)?.errorDescription?.contains("Simulator") ?? false)
        }
    }
}
