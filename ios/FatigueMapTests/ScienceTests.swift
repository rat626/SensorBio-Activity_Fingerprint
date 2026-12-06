import XCTest
@testable import FatigueMap

/// Checks the Swift port against values produced by the Python engine.
/// `python_reference.json` was written by running engine.alertness and engine.labels
/// (see ios/README.md, "How the science port is checked"). It holds model outputs
/// for made-up inputs only, no participant data.
final class ScienceTests: XCTestCase {

    private func reference() throws -> [String: Any] {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "python_reference", withExtension: "json"))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    private func rows(_ ref: [String: Any], _ key: String) throws -> [[Any]] {
        try XCTUnwrap(ref[key] as? [[Any]])
    }

    private func d(_ x: Any) -> Double { (x as? NSNumber)?.doubleValue ?? .nan }

    func testSleepPressureAwake() throws {
        for r in try rows(reference(), "s_awake") {
            XCTAssertEqual(ThreeProcess.sAwake(d(r[0]), hours: d(r[1])), d(r[2]), accuracy: 1e-9)
        }
    }

    func testSleepPressureAsleepIncludingTheBrake() throws {
        for r in try rows(reference(), "s_asleep") {
            XCTAssertEqual(ThreeProcess.sAsleep(d(r[0]), hours: d(r[1])), d(r[2]), accuracy: 1e-9)
        }
    }

    func testRhythms() throws {
        let ref = try reference()
        for r in try rows(ref, "c") { XCTAssertEqual(ThreeProcess.processC(d(r[0])), d(r[1]), accuracy: 1e-9) }
        for r in try rows(ref, "u") { XCTAssertEqual(ThreeProcess.processU(d(r[0])), d(r[1]), accuracy: 1e-9) }
    }

    func testKSSFormulaAndClamp() throws {
        let ref = try reference()
        for r in try rows(ref, "kss") { XCTAssertEqual(ThreeProcess.kss(alertness: d(r[0])), d(r[1]), accuracy: 1e-9) }
        for r in try rows(ref, "alert") {
            let a = ThreeProcess.alertness(s: d(r[0]), clockHour: d(r[1]))
            XCTAssertEqual(a, d(r[2]), accuracy: 1e-9)
            XCTAssertEqual(ThreeProcess.kss(alertness: a), d(r[3]), accuracy: 1e-9)
        }
        XCTAssertEqual(ThreeProcess.fatigueRisk(kss: 7), 1.0, accuracy: 1e-12)
        XCTAssertTrue(ThreeProcess.isSevere(kss: 7.0))
        XCTAssertFalse(ThreeProcess.isSevere(kss: 6.99))
        XCTAssertFalse(ThreeProcess.isSevere(kss: nil))
    }

    /// 54 consecutive hours with two sleeps, run by engine.alertness.add_alertness.
    func testHourlyRunMatchesAddAlertness() throws {
        let h = try XCTUnwrap(try reference()["hourly"] as? [String: Any])
        let hours = try XCTUnwrap(h["hours"] as? [Int])
        let asleep = try XCTUnwrap(h["asleep"] as? [Bool])
        let s = try XCTUnwrap(h["tpm_s"] as? [Any])
        let alert = try XCTUnwrap(h["alertness"] as? [Any])
        let kss = try XCTUnwrap(h["kss"] as? [Any])
        let out = ThreeProcess.runHourly(asleep: asleep, clockHours: hours)
        XCTAssertEqual(out.count, hours.count)
        var checked = 0
        for i in out.indices {
            for (mine, theirs) in [(out[i].s, s[i]), (out[i].alertness, alert[i]), (out[i].kss, kss[i])] {
                if theirs is NSNull {
                    XCTAssertNil(mine, "hour \(i)")
                } else {
                    XCTAssertEqual(try XCTUnwrap(mine), d(theirs), accuracy: 1e-8, "hour \(i)")
                    checked += 1
                }
            }
        }
        XCTAssertGreaterThan(checked, 100)
    }

    /// The continuous curve must agree with the hourly run at the middle of each hour.
    func testContinuousCurveAgreesWithHourlyRun() throws {
        let h = try XCTUnwrap(try reference()["hourly"] as? [String: Any])
        let asleep = try XCTUnwrap(h["asleep"] as? [Bool])
        let kss = try XCTUnwrap(h["kss"] as? [Any])
        let tz = try XCTUnwrap(TimeZone(identifier: "America/Chicago"))
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = tz
        let start = try XCTUnwrap(cal.date(from: DateComponents(year: 2026, month: 12, day: 1, hour: 20)))
        let records = asleep.enumerated().map { HourlyRecord(start: start.addingTimeInterval(Double($0.offset) * 3600), asleep: $0.element) }
        let curve = SleepinessCurve(episodes: Pipeline.sleeps(in: records), timeZone: tz, now: start.addingTimeInterval(54 * 3600))
        for i in asleep.indices where !(kss[i] is NSNull) {
            let mid = start.addingTimeInterval((Double(i) + 0.5) * 3600)
            XCTAssertEqual(try XCTUnwrap(curve.kss(at: mid)), d(kss[i]), accuracy: 1e-8, "hour \(i)")
        }
        XCTAssertNil(curve.point(at: start), "no value before the first sleep")
        XCTAssertEqual(curve.point(at: start.addingTimeInterval(5 * 3600))?.asleep, true)
    }

    func testKSSAheadMatchesStayingAwake() {
        let s0 = 12.0
        let a0 = ThreeProcess.alertness(s: s0, clockHour: 14.5)
        let expected = ThreeProcess.kss(alertness: ThreeProcess.alertness(s: ThreeProcess.sAwake(s0, hours: 6), clockHour: 20.5))
        XCTAssertEqual(ThreeProcess.kssAhead(alertness: a0, clockHour: 14.5, lag: 6), expected, accuracy: 1e-9)
    }

    func testStateRulesMatchPython() throws {
        for r in try rows(reference(), "rules") {
            let n = try XCTUnwrap(r[0] as? [String: Any])
            func opt(_ k: String) -> Double? { n[k] is NSNull ? nil : d(n[k] as Any) }
            let inputs = StateRules.Inputs(steps: d(n["steps"] as Any), hrReserve: opt("hr_reserve"), hrvZ: opt("hrv_z"), hrZ: opt("hr_z"),
                                           hrExcessZ: opt("hr_excess_z"), effectiveAwake: opt("effective_awake"), kss: opt("kss"))
            let expected = (r[1] as? String).flatMap(BodyState.init(rawValue:))
            XCTAssertEqual(StateRules.ruleState(inputs), expected, "\(n)")
        }
    }

    func testEffectiveAwakeAndSleepOnlyBaseline() throws {
        let ref = try reference()
        for r in try rows(ref, "effective_awake") {
            let sleep: Double? = r[1] is NSNull ? nil : d(r[1])
            XCTAssertEqual(try XCTUnwrap(StateRules.effectiveAwake(hoursAwake: d(r[0]), sleepHours: sleep)), d(r[2]), accuracy: 1e-9)
        }
        for r in try rows(ref, "sleep_only") {
            let awake: Double? = r[1] is NSNull ? nil : d(r[1])
            let sleep: Double? = r[2] is NSNull ? nil : d(r[2])
            let state = StateRules.sleepOnlyState(asleep: (r[0] as? Bool) ?? false, hoursAwake: awake, sleepHours: sleep)
            XCTAssertEqual(state.rawValue, r[3] as? String)
        }
    }

    func testHeartRateLines() throws {
        XCTAssertEqual(Science.hrMax(age: 25), d(try XCTUnwrap(try reference()["hrmax"])), accuracy: 1e-9)   // 190.5
        XCTAssertEqual(Science.hrMax(age: 45), 176.5, accuracy: 1e-9)
        // people.json: resting 50.3 gives a moderate line of 106.4 at the assumed age of 25.
        XCTAssertEqual(Science.moderateHeartRate(resting: 50.3, age: 25), 106.4, accuracy: 0.05)
    }

    func testCircadianFitRecoversKnownCurve() throws {
        let truth = CircadianFit(baseline: 70, amp: 12, phi: 4.5, d: 0.004)
        var t: [Double] = [], steps: [Double] = [], hr: [Double] = []
        for i in 0..<96 {
            let clock = Double(i % 24) + 0.5
            let s = Double((i * 37) % 900)
            t.append(clock); steps.append(s); hr.append(truth.predict(clockHour: clock, steps: s))
        }
        let fit = try XCTUnwrap(CircadianFit.fit(clockHours: t, steps: steps, hr: hr))
        XCTAssertEqual(fit.baseline, 70, accuracy: 1e-6)
        XCTAssertEqual(fit.amp, 12, accuracy: 1e-6)
        XCTAssertEqual(fit.phi, 4.5, accuracy: 1e-6)
        XCTAssertEqual(fit.d, 0.004, accuracy: 1e-8)
    }
}
