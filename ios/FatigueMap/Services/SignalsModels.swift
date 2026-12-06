import Foundation

// Shapes of the website's signals.json (engine/README.md, "Body signals and own normal
// ranges"). The engine decides every card and writes every sentence; the phone only shows
// them. Every field is optional and read leniently, so a field the engine adds, drops or
// renames cannot stop the rest of the file from showing.

/// An array element that decodes to nil instead of failing the whole array.
private struct Lossy<T: Decodable>: Decodable {
    var value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
}

extension KeyedDecodingContainer {
    func lenientArray<T: Decodable>(_ key: Key, of: T.Type = T.self) -> [T] {
        (((try? decodeIfPresent([Lossy<T>].self, forKey: key)) ?? nil) ?? []).compactMap(\.value)
    }
    func lenientStrings(_ key: Key) -> [String] { lenientArray(key, of: String.self) }
    func lenient<T: Decodable>(_ key: Key, as: T.Type = T.self) -> T? { (try? decodeIfPresent(T.self, forKey: key)) ?? nil }
}

/// What the engine decided for one rule and one person.
enum SignalStatus: String, Equatable {
    case flag, clear, collecting, unavailable

    /// Anything the app does not know is shown as unavailable, never as a flag or an all-clear.
    init(raw: String?) { self = SignalStatus(rawValue: (raw ?? "").lowercased()) ?? .unavailable }

    /// The short label on the card. A flag is "worth checking", never a finding.
    var label: String {
        switch self {
        case .flag: return "Worth checking"
        case .clear: return "Nothing to flag"
        case .collecting: return "Still collecting"
        case .unavailable: return "Not available"
        }
    }

    var symbol: String {
        switch self {
        case .flag: return "exclamationmark.circle.fill"
        case .clear: return "checkmark.circle.fill"
        case .collecting: return "hourglass"
        case .unavailable: return "minus.circle"
        }
    }
}

struct SignalRule: Decodable, Equatable, Identifiable {
    var id: String
    var title, basis, rule, needs, source, sourceURL, evidence, mayMean, whatToDo: String?
    var ourChoices: [String]
    /// The one-tap dismissal the engine offers for this rule, or nil for no button.
    var dismiss: Dismiss?

    struct Dismiss: Decodable, Equatable {
        /// The button's words, for example "This was exercise".
        var label: String
        /// The sentence shown once dismissed.
        var done: String?
        enum Keys: String, CodingKey { case label, done }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            guard let label = c.lenientString(.label), !label.isEmpty else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "no label"))
            }
            self.label = label
            done = c.lenientString(.done)
        }
    }

    enum Keys: String, CodingKey {
        case id, title, basis, rule, needs, source, evidence, dismiss
        case sourceURL = "source_url", mayMean = "may_mean", whatToDo = "what_to_do", ourChoices = "our_choices"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        id = c.lenientString(.id) ?? ""
        title = c.lenientString(.title)
        basis = c.lenientString(.basis)
        rule = c.lenientString(.rule)
        needs = c.lenientString(.needs)
        source = c.lenientString(.source)
        sourceURL = c.lenientString(.sourceURL)
        evidence = c.lenientString(.evidence)
        mayMean = c.lenientString(.mayMean)
        whatToDo = c.lenientString(.whatToDo)
        ourChoices = c.lenientStrings(.ourChoices)
        dismiss = c.lenient(.dismiss)
    }
}

/// One waking hour the engine looked at for the "heart rate above 100" card, with its own
/// verdict on whether it was probably exercise. Nothing here is worked out on the phone.
struct HourChecked: Decodable, Equatable, Identifiable {
    var t: Date?
    var hr, steps: Double?
    var exerciseLikely: Bool?
    /// The engine's sentence, shown exactly as written.
    var reason: String?
    var id: String { "\(t?.timeIntervalSince1970 ?? 0)|\(reason ?? "")" }

    enum Keys: String, CodingKey { case t, hr, steps, reason, exerciseLikely = "exercise_likely" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        t = FeedDate.parse(c.lenientString(.t))
        hr = c.lenientDouble(.hr)
        steps = c.lenientDouble(.steps)
        exerciseLikely = c.lenientBool(.exerciseLikely)
        reason = c.lenientString(.reason)
    }
}

struct SignalEntry: Decodable, Equatable {
    /// The id of the rule in `rules[]`.
    var rule: String
    var status: SignalStatus
    var headline, detail, context: String?
    var have, need: Double?
    /// The engine's id for the event behind a flag, for example "rest_hr_high:2026-12-04:awake".
    /// A new event has a new key.
    var flagKey: String?
    var hoursChecked: [HourChecked]

    enum Keys: String, CodingKey { case rule, status, headline, detail, context, have, need, flagKey = "flag_key", hoursChecked = "hours_checked" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        rule = c.lenientString(.rule) ?? ""
        status = SignalStatus(raw: c.lenientString(.status))
        headline = c.lenientString(.headline)
        detail = c.lenientString(.detail)
        context = c.lenientString(.context)
        have = c.lenientDouble(.have)
        need = c.lenientDouble(.need)
        flagKey = c.lenientString(.flagKey).flatMap { $0.isEmpty ? nil : $0 }
        hoursChecked = c.lenientArray(.hoursChecked)
    }
}

/// Flags the person has dismissed with one tap, remembered on this phone only (UserDefaults)
/// and never sent anywhere. Keyed by alias and the engine's flag_key, so a new event, which
/// has a new key, is flagged again.
struct SignalDismissals: Equatable {
    static let defaultsKey = "dismissedSignals"
    private(set) var keys: Set<String>

    init(_ keys: [String] = []) { self.keys = Set(keys) }

    static func id(alias: String, flagKey: String) -> String { "\(alias)|\(flagKey)" }

    func contains(alias: String, flagKey: String?) -> Bool {
        guard let flagKey else { return false }
        return keys.contains(Self.id(alias: alias, flagKey: flagKey))
    }
    mutating func dismiss(alias: String, flagKey: String) { keys.insert(Self.id(alias: alias, flagKey: flagKey)) }
    mutating func undo(alias: String, flagKey: String) { keys.remove(Self.id(alias: alias, flagKey: flagKey)) }

    static func load(_ defaults: UserDefaults = .standard) -> SignalDismissals { SignalDismissals(defaults.stringArray(forKey: defaultsKey) ?? []) }
    func save(_ defaults: UserDefaults = .standard) { defaults.set(keys.sorted(), forKey: Self.defaultsKey) }
}

struct SignalRange: Decodable, Equatable {
    var low, median, high: Double?
    enum Keys: String, CodingKey { case low, median, high }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        low = c.lenientDouble(.low)
        median = c.lenientDouble(.median)
        high = c.lenientDouble(.high)
    }
}

struct PatternState: Decodable, Equatable, Identifiable {
    var state: String
    var label: String?
    var hours, need: Double?
    var ready: Bool
    var hr, rmssd: SignalRange?
    var id: String { state }

    enum Keys: String, CodingKey { case state, label, hours, need, ready, hr, rmssd }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        state = c.lenientString(.state) ?? ""
        label = c.lenientString(.label)
        hours = c.lenientDouble(.hours)
        need = c.lenientDouble(.need)
        ready = c.lenientBool(.ready) ?? false
        hr = c.lenient(.hr)
        rmssd = c.lenient(.rmssd)
    }
}

struct PersonPatterns: Decodable, Equatable {
    var status, headline: String?
    var states: [PatternState]
    /// The engine's own sentence placing the newest reading inside, above or below its range.
    var latestText: String?

    private struct Latest: Decodable { var text: String? }
    enum Keys: String, CodingKey { case status, headline, states, latest }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        status = c.lenientString(.status)
        headline = c.lenientString(.headline)
        states = c.lenientArray(.states)
        latestText = c.lenient(.latest, as: Latest.self)?.text
    }
}

struct SignalsPerson: Decodable, Equatable {
    var signals: [SignalEntry]
    var patterns: PersonPatterns?

    enum Keys: String, CodingKey { case signals, patterns }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        signals = c.lenientArray(.signals)
        patterns = c.lenient(.patterns)
    }
}

struct SignalNotAvailable: Decodable, Equatable, Identifiable {
    var signal: String
    var reason: String?
    var id: String { signal }
    enum Keys: String, CodingKey { case signal, reason }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        signal = c.lenientString(.signal) ?? ""
        reason = c.lenientString(.reason)
    }
}

struct PatternMethod: Decodable, Equatable {
    var labels, range, needs, check, byConstruction: String?
    enum Keys: String, CodingKey { case labels, range, needs, check, byConstruction = "by_construction" }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        labels = c.lenientString(.labels)
        range = c.lenientString(.range)
        needs = c.lenientString(.needs)
        check = c.lenientString(.check)
        byConstruction = c.lenientString(.byConstruction)
    }
}

struct SignalsFile: Decodable, Equatable {
    var asOf: Date?
    var disclaimer, urgent: String?
    var rules: [SignalRule]
    var notAvailable: [SignalNotAvailable]
    var patternMethod: PatternMethod?
    /// By alias. Never a real name.
    var people: [String: SignalsPerson]
    /// True only for the invented sample bundled with the app.
    var invented: Bool

    enum Keys: String, CodingKey {
        case disclaimer, urgent, rules, people, invented
        case asOf = "as_of", notAvailable = "not_available", patternMethod = "pattern_method"
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        asOf = FeedDate.parse(c.lenientString(.asOf))
        disclaimer = c.lenientString(.disclaimer)
        urgent = c.lenientString(.urgent)
        rules = c.lenientArray(.rules)
        notAvailable = c.lenientArray(.notAvailable, of: SignalNotAvailable.self).filter { !$0.signal.isEmpty }
        patternMethod = c.lenient(.patternMethod)
        people = (c.lenient(.people, as: [String: Lossy<SignalsPerson>].self) ?? [:]).compactMapValues(\.value)
        invented = c.lenientBool(.invented) ?? false
    }

    func rule(_ id: String) -> SignalRule? { rules.first { $0.id == id } }

    static func decode(_ data: Data) -> SignalsFile? { try? JSONDecoder().decode(SignalsFile.self, from: data) }
}

/// What one "Body signals" card shows. Every sentence is the engine's own string; the phone
/// adds only the status label and the progress count.
struct SignalCard: Equatable, Identifiable {
    var id: String
    var title: String
    var status: SignalStatus
    var headline: String?
    var detail: String?
    var context: String?
    /// "4 of 7", for a card that is still collecting.
    var progress: String?
    /// 0 to 1, for the progress bar of a collecting card.
    var progressShare: Double?
    /// Shown only on a flag.
    var mayMean: String?
    var whatToDo: String?
    var rule: SignalRule?
    /// Set when this is a flag the engine lets the person dismiss: its key and the button's words.
    var flagKey: String?
    var dismissLabel: String?
    /// True when the person dismissed this flag on this phone. The reading stays on the card.
    var dismissed = false
    var dismissedText: String?
    /// "Hours we checked", for the heart-rate card.
    var hoursChecked: [HourChecked] = []

    /// Counted as worth checking: a flag the person has not dismissed.
    var isOpenFlag: Bool { status == .flag && !dismissed }

    init(_ entry: SignalEntry, rule: SignalRule?, dismissed wasDismissed: Bool = false) {
        hoursChecked = entry.hoursChecked
        // Only a flag with a key, under a rule that offers a dismissal, can be dismissed.
        var isDismissed = false
        if entry.status == .flag, let key = entry.flagKey, let dismiss = rule?.dismiss {
            flagKey = key
            dismissLabel = dismiss.label
            dismissedText = dismiss.done
            isDismissed = wasDismissed
        }
        dismissed = isDismissed
        id = entry.rule
        title = rule?.title ?? "Signal"
        status = entry.status
        headline = entry.headline
        detail = entry.detail
        context = entry.context
        if entry.status == .collecting, let have = entry.have, let need = entry.need, need > 0 {
            progress = "\(SignalFmt.number(have)) of \(SignalFmt.number(need))"
            progressShare = min(1, max(0, have / need))
        }
        mayMean = entry.status == .flag && !isDismissed ? rule?.mayMean : nil
        whatToDo = entry.status == .flag && !isDismissed ? rule?.whatToDo : nil
        self.rule = rule
    }

    /// - Parameter alias: the person the cards are for; with `dismissals` it marks dismissed flags.
    static func cards(for person: SignalsPerson, in file: SignalsFile, alias: String? = nil, dismissals: SignalDismissals = SignalDismissals()) -> [SignalCard] {
        person.signals.map { entry in
            SignalCard(entry, rule: file.rule(entry.rule), dismissed: alias.map { dismissals.contains(alias: $0, flagKey: entry.flagKey) } ?? false)
        }
    }

    /// "1 worth checking · 1 nothing to flag · 1 still collecting · 1 not available", for the Now
    /// screen. A dismissed flag is counted as dismissed, not as worth checking.
    static func summary(_ cards: [SignalCard]) -> String {
        var parts = [SignalStatus.flag, .clear, .collecting, .unavailable].compactMap { s -> String? in
            let n = cards.filter { $0.status == s && !$0.dismissed }.count
            return n == 0 ? nil : "\(n) \(s.label.lowercased())"
        }
        let dismissed = cards.filter(\.dismissed).count
        if dismissed > 0 { parts.append("\(dismissed) dismissed by you") }
        return parts.joined(separator: " · ")
    }
}

enum SignalFmt {
    /// 7 for 7.0, 55.7 for 55.7.
    static func number(_ v: Double) -> String {
        v == v.rounded() ? String(format: "%.0f", v) : String(format: "%.1f", v)
    }

    /// "47.1 to 53 bpm, median 50.3", or nil when the range is incomplete.
    static func range(_ r: SignalRange?, unit: String) -> String? {
        guard let low = r?.low, let high = r?.high else { return nil }
        let mid = r?.median.map { ", median \(number($0))" } ?? ""
        return "\(number(low)) to \(number(high)) \(unit)\(mid)"
    }

    /// "Sat, Dec 6, 2 PM · 104.6 bpm · 12 steps": the hour, with the numbers the engine sent.
    static func hourChecked(_ h: HourChecked) -> String {
        var parts: [String] = []
        if let t = h.t { parts.append("\(Fmt.day(t)), \(Fmt.hour(t))") }
        if let hr = h.hr { parts.append("\(number(hr)) bpm") }
        if let steps = h.steps { parts.append("\(number(steps)) \(steps == 1 ? "step" : "steps")") }
        return parts.joined(separator: " · ")
    }

    /// The line under a state that has too few hours yet.
    static func collecting(_ s: PatternState) -> String {
        guard let hours = s.hours, let need = s.need else { return "Still collecting" }
        return "Still collecting: \(number(hours)) of \(number(need)) hours"
    }
}

/// The invented sample shown with Sample data (Resources/sample_signals.json). Its rule and
/// disclaimer text is the engine's fixed wording; the person in it is made up.
enum SampleSignals {
    static let alias = "Sample"
    static func load(bundle: Bundle = .main) -> SignalsFile? {
        guard let url = bundle.url(forResource: "sample_signals", withExtension: "json"), let data = try? Data(contentsOf: url) else { return nil }
        return SignalsFile.decode(data)
    }
}

/// What the Body screen has to show, whichever source is in use.
enum BodyContent: Equatable {
    case loading
    /// The source has no alias in the engine's file (own account, Direct band).
    case unsupportedSource
    /// The website does not serve the file yet, or could not be reached.
    case notAvailable
    /// The file is there but has nothing for this person.
    case noPerson(SignalsFile)
    /// The Now screen follows the live band wearer, who is not in the stored snapshot.
    case liveWearer(SignalsFile)
    case ready(SignalsFile, SignalsPerson)

    static let unsupportedText = "Body signals need a few nights of your own data and are worked out by the Vigil engine; not available for this source yet."

    static let liveWearerText = "Body signals and patterns are not available for the live band wearer yet. They come from the stored snapshot, which does not include the live wearer."

    /// - Parameter live: true when the personal screens follow the live band wearer.
    static func resolve(file: SignalsFile?, loaded: Bool, alias: String?, source: DataSourceKind, live: Bool = false) -> BodyContent {
        if source == .sensorBio || source == .band { return .unsupportedSource }
        guard let file else { return loaded ? .notAvailable : .loading }
        guard let alias, let person = file.people[alias], !(person.signals.isEmpty && person.patterns == nil) else {
            return live ? .liveWearer(file) : .noPerson(file)
        }
        return .ready(file, person)
    }
}
