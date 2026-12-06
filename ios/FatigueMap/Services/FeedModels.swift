import Foundation

// Shapes of the website's public JSON (web/lib/types.ts) and of GET /api/now.
// Every field is optional and read leniently, because the engine's risk fields have
// changed before (it moved to the three-process model) and may again.

extension KeyedDecodingContainer {
    /// A number, or a string holding a number; nil for anything else (null, missing, NaN).
    func lenientDouble(_ key: Key) -> Double? {
        if let v = try? decodeIfPresent(Double.self, forKey: key) { return v.isFinite ? v : nil }
        if let s = try? decodeIfPresent(String.self, forKey: key), let v = Double(s) { return v.isFinite ? v : nil }
        return nil
    }
    func lenientString(_ key: Key) -> String? { (try? decodeIfPresent(String.self, forKey: key)) ?? nil }
    func lenientBool(_ key: Key) -> Bool? { (try? decodeIfPresent(Bool.self, forKey: key)) ?? nil }
}

enum FeedDate {
    /// Contract times are ISO 8601 with an offset, for example 2026-12-05T14:00:00-06:00.
    static func parse(_ s: String?) -> Date? {
        guard let s else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s)
    }
}

struct FeedTimelineRow: Decodable {
    var t: Date?
    var state: BodyState
    var hr, rmssd, steps: Double?
    var kss, alertness, fatigueRisk: Double?
    /// The reading's own values; null while asleep or unknown.
    var hoursAwake, sleepHours, effectiveAwake: Double?

    enum Keys: String, CodingKey {
        case t, state, hr, rmssd, steps, kss, alertness
        case hoursAwake = "hours_awake", sleepHours = "sleep_hours", effectiveAwake = "effective_awake"
        case fatigueRisk = "fatigue_risk"
        case predictedKSS = "predicted_kss"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        t = FeedDate.parse(c.lenientString(.t))
        state = (try? c.decodeIfPresent(BodyState.self, forKey: .state)) ?? .unknown
        hr = c.lenientDouble(.hr)
        rmssd = c.lenientDouble(.rmssd)
        steps = c.lenientDouble(.steps)
        fatigueRisk = c.lenientDouble(.fatigueRisk)
        alertness = c.lenientDouble(.alertness)
        hoursAwake = c.lenientDouble(.hoursAwake)
        sleepHours = c.lenientDouble(.sleepHours)
        effectiveAwake = c.lenientDouble(.effectiveAwake)
        // Predicted KSS: the field itself, else rebuilt from whichever of the other two is present.
        // fatigue_risk = kss / 7 and kss = 10.6 - 0.6 x alertness, both defined in engine/alertness.py.
        kss = c.lenientDouble(.kss) ?? c.lenientDouble(.predictedKSS)
            ?? fatigueRisk.map { $0 * Science.kssSevere }
            ?? alertness.map { ThreeProcess.kss(alertness: $0) }
        if alertness == nil, let kss, kss > 1, kss < 9 {
            alertness = (kss - Science.tpmKSSConstant) / Science.tpmKSSSlope
        }
    }

    var hourRow: HourRow? {
        guard let t else { return nil }
        return HourRow(start: t.hourStart, state: state, hr: hr, rmssd: rmssd, steps: steps, kss: kss, alertness: alertness,
                       hoursAwake: hoursAwake, sleepHours: sleepHours, effectiveAwake: effectiveAwake, basis: state == .asleep ? .asleep : .engine)
    }
}

struct FeedPerson: Decodable {
    var alias: String
    var label: String?
    var hrRest: Double?
    var hrModerate: Double?
    var scaledBy: String?
    /// The clock hour of the heart-rate low in the engine's daily-rhythm fit (`circadian.phi` in people.json).
    var heartLowHour: Double?
    /// The engine's usual state for each clock hour, 24 entries, when people.json has them.
    var usualStates: [String?]?

    private struct Rhythm: Decodable {
        var phi: Double?
        enum Keys: String, CodingKey { case phi }
        init(from decoder: Decoder) throws { phi = try decoder.container(keyedBy: Keys.self).lenientDouble(.phi) }
    }

    enum Keys: String, CodingKey {
        case alias, label, circadian
        case usualStates = "usual_states"
        case hrRest = "hr_rest"
        case hrModerate = "hr_moderate"
        case scaledBy = "scaled_by"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        alias = c.lenientString(.alias) ?? "?"
        label = c.lenientString(.label)
        hrRest = c.lenientDouble(.hrRest)
        hrModerate = c.lenientDouble(.hrModerate)
        scaledBy = c.lenientString(.scaledBy)
        heartLowHour = ((try? c.decodeIfPresent(Rhythm.self, forKey: .circadian)) ?? nil)?.phi.flatMap { $0.isFinite ? $0 : nil }
        usualStates = (try? c.decodeIfPresent([String?].self, forKey: .usualStates)) ?? nil
    }

    /// The name to show. Only ever an alias: a label from the feed is used as it is, and the
    /// feed is built from aliases (engine/export.py); otherwise "Participant X".
    var displayLabel: String { label ?? (alias.count <= 2 ? "Participant \(alias)" : alias) }
}

struct FeedNowPerson: Decodable {
    var alias: String
    var label: String?
    var state: BodyState
    var live: Bool?
    var t: Date?
    var readingAgeMinutes: Double?
    var hr, rmssd, rmssdAgeMinutes, steps, hoursAwake: Double?
    var sleepHours, effectiveAwake: Double?
    var kss, fatigueRisk: Double?
    /// "auto" when the live row follows whichever band synced most recently, "pinned" for one band. Optional.
    var follow: String?
    /// Set by the website when the engine's "Possibly asleep" rule holds for this live reading: its label and note.
    var possiblyAsleep: PossiblyAsleep?

    enum Keys: String, CodingKey {
        case alias, label, state, live, t, hr, rmssd, steps, kss, follow
        case possiblyAsleep = "possibly_asleep"
        case readingAgeMinutes = "reading_age_minutes"
        case rmssdAgeMinutes = "rmssd_age_minutes"
        case hoursAwake = "hours_awake"
        case fatigueRisk = "fatigue_risk"
        case sleepHours = "sleep_hours", effectiveAwake = "effective_awake"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        alias = c.lenientString(.alias) ?? "Live"
        label = c.lenientString(.label)
        state = (try? c.decodeIfPresent(BodyState.self, forKey: .state)) ?? .unknown
        live = c.lenientBool(.live)
        t = FeedDate.parse(c.lenientString(.t))
        readingAgeMinutes = c.lenientDouble(.readingAgeMinutes)
        follow = c.lenientString(.follow)
        possiblyAsleep = (try? c.decodeIfPresent(PossiblyAsleep.self, forKey: .possiblyAsleep)) ?? nil
        hr = c.lenientDouble(.hr)
        rmssd = c.lenientDouble(.rmssd)
        rmssdAgeMinutes = c.lenientDouble(.rmssdAgeMinutes)
        steps = c.lenientDouble(.steps)
        hoursAwake = c.lenientDouble(.hoursAwake)
        sleepHours = c.lenientDouble(.sleepHours)
        effectiveAwake = c.lenientDouble(.effectiveAwake)
        fatigueRisk = c.lenientDouble(.fatigueRisk)
        kss = c.lenientDouble(.kss) ?? fatigueRisk.map { $0 * Science.kssSevere }
    }
}

struct FeedNow: Decodable {
    var asOf: Date?
    var people: [FeedNowPerson]
    /// Set on an error answer: { "error": "...", "message": "..." }.
    var error: String?
    var message: String?

    enum Keys: String, CodingKey {
        case people, error, message
        case asOf = "as_of"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        asOf = FeedDate.parse(c.lenientString(.asOf))
        people = ((try? c.decodeIfPresent([FeedNowPerson].self, forKey: .people)) ?? nil) ?? []
        error = c.lenientString(.error)
        message = c.lenientString(.message)
    }
}

struct FeedMap: Decodable {
    /// Group heart rate (bpm) at or above which an hour counts as Active without steps.
    var hrModerate: Double?
    enum Keys: String, CodingKey { case hrModerate = "hr_moderate" }
    init(from decoder: Decoder) throws {
        hrModerate = (try decoder.container(keyedBy: Keys.self)).lenientDouble(.hrModerate)
    }
}
