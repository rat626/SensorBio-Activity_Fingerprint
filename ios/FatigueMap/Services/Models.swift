import Foundation

/// The newest reading from the band, in the units the screens show.
struct LiveReading: Equatable {
    /// Time of the newest heart-rate reading.
    var time: Date
    var hr: Double?
    /// rMSSD in ms. The band often sends 0, so this is the last value above 0.
    var rmssd: Double?
    /// When the rMSSD value was measured, if known.
    var rmssdTime: Date?
    /// Steps over about the last hour.
    var steps: Double?
    var hoursAwake: Double?
    /// The reading's own sleep length and effective hours awake (hours awake plus sleep short
    /// of 8.16 h), as sent by the state engine. Nil when the source does not send them.
    var sleepHours: Double?
    var effectiveAwake: Double?

    func ageMinutes(at now: Date) -> Double { max(0, now.timeIntervalSince(time) / 60) }
}

/// Everything the "me" screens need, whichever source it came from.
struct MySnapshot: Equatable {
    /// Who this is, in words safe to show: "Live band", "Participant A", "Sample person", "You".
    var personLabel: String
    var state: BodyState
    var stateBasis: StateBasis
    var reading: LiveReading?
    /// Hourly history, oldest first. May be empty for a live feed that sends only the newest reading.
    var rows: [HourRow] = []
    /// Recorded sleeps, oldest first.
    var sleeps: [SleepEpisode] = []
    /// Set when the source gives hours awake but no sleep record.
    var lastWake: Date?
    var baseline: Baseline?
    var usableHours: Int?
    var restingHR: Double?
    /// True when the reading is from a band being worn now; false for a stored snapshot.
    var isLive: Bool
    /// "Now" for this snapshot: the real time when live, the end of the newest hour otherwise.
    var asOf: Date
    /// Plain notes for the wearer: fallbacks taken, what is missing.
    var notes: [String] = []
    /// True when this live reading met the engine's "Possibly asleep" rule. `state` is then
    /// "No clear state", so the reading is never counted as Recovering or Fatigued anywhere,
    /// and `bandState` keeps what the band's own reading said.
    var possiblyAsleep = false
    var bandState: BodyState?
    /// The website's own label and note for it, when the live route sent them.
    var asleepWords: PossiblyAsleep?
    /// For a stored person: how many minutes older their newest hour is than the newest hour anyone has.
    var behindMinutes: Double?

    /// Set when the reading is more than 90 minutes old. The lead line says when it was, with
    /// "likely tired" when predicted sleepiness was already 7 of 9 or more then; the body state comes second.
    func oldReading(now: Date, kss: Double?, calendar: Calendar = .current) -> (lead: String, body: String)? {
        guard let reading else { return nil }
        let minutes = isLive ? reading.ageMinutes(at: now) : behindMinutes
        guard let minutes, minutes >= Science.staleReadingMinutes else { return nil }
        let shown = bandState ?? state
        let severe = shown != .asleep && !possiblyAsleep && (shown == .fatigued || ThreeProcess.isSevere(kss: kss))
        let lead = "Last seen \(TeamOutlook.aboutHour(calendar.component(.hour, from: reading.time)))\(severe ? ", likely tired" : "")"
        return (lead, "\(shown.label) by heart readings then. The band has not synced since, so nothing is said about now.")
    }

    /// A live reading that meets the rule, relabelled. Anything else is returned unchanged.
    func markingPossiblyAsleep(_ rule: PossiblyAsleep?, alias: String?, calendar: Calendar = .current) -> MySnapshot {
        guard let rule, !possiblyAsleep, rule.applies(reading: reading, state: state, isLive: isLive, alias: alias, calendar: calendar) else { return self }
        return markedPossiblyAsleep()
    }

    /// The website said so for this live reading (`possibly_asleep` on /api/now): its words are shown as returned.
    func markingPossiblyAsleep(saidByWebsite words: PossiblyAsleep?) -> MySnapshot {
        guard let words, isLive, !possiblyAsleep, state != .asleep else { return self }
        var out = markedPossiblyAsleep()
        out.asleepWords = words
        return out
    }

    private func markedPossiblyAsleep() -> MySnapshot {
        var out = self
        out.possiblyAsleep = true
        out.bandState = state
        out.state = .unknown
        if let hour = reading?.time.hourStart, let i = out.rows.lastIndex(where: { $0.start == hour }) { out.rows[i].state = .unknown }
        return out
    }
}

struct TeamPerson: Identifiable, Equatable {
    var alias: String
    /// Always an alias such as "Participant A", never a real name.
    var label: String
    var rows: [HourRow]
    var id: String { alias }
}

/// Names the person gives to stored participants, for the team screens only. Kept on this
/// phone (UserDefaults, by alias). They are display only: never sent to the assistant or any
/// server, never logged. The alias stays visible beside a nickname.
struct Nicknames: Equatable {
    static let defaultsKey = "participantNicknames"
    static let maxLength = 24

    /// Chosen on this phone, by alias.
    private(set) var local: [String: String]
    /// Given by the signed-in account, by alias. Wins over a local name. (Not filled yet.)
    var account: [String: String] = [:]

    init(local: [String: String] = [:]) { self.local = local }

    /// Trimmed, one line, at most `maxLength` characters; nil when nothing is left.
    static func clean(_ raw: String) -> String? {
        let oneLine = raw.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        let cut = String(oneLine.prefix(maxLength)).trimmingCharacters(in: .whitespaces)
        return cut.isEmpty ? nil : cut
    }

    func name(for alias: String) -> String? { account[alias] ?? local[alias] }

    /// An empty name removes the nickname.
    mutating func set(_ raw: String, for alias: String) { local[alias] = Self.clean(raw) }
    mutating func reset() { local = [:] }
    var isEmpty: Bool { local.isEmpty && account.isEmpty }

    /// "Maya · Participant A" with a nickname, "Participant A" without: the alias label is always shown.
    func label(alias: String, aliasLabel: String) -> String {
        guard let name = name(for: alias), name != aliasLabel else { return aliasLabel }
        return "\(name) · \(aliasLabel)"
    }

    /// The team with nicknames put in front of the alias labels, for showing only.
    func applied(to team: TeamBoard) -> TeamBoard {
        var out = team
        out.people = team.people.map { p in
            var p = p
            p.label = label(alias: p.alias, aliasLabel: p.label)
            return p
        }
        return out
    }

    static func load(_ defaults: UserDefaults = .standard) -> Nicknames {
        Nicknames(local: (defaults.dictionary(forKey: defaultsKey) as? [String: String]) ?? [:])
    }
    func save(_ defaults: UserDefaults = .standard) { defaults.set(local, forKey: Self.defaultsKey) }
}

struct TeamBoard: Equatable {
    var people: [TeamPerson]
    /// True when this is the bundled invented sample, not the website's data.
    var isSample: Bool
    var fetchedAt: Date
}

/// What to say under a Fatigued reading about its own effective hours awake.
enum FatiguedNote {
    struct Lines: Equatable {
        var effective: String
        /// Set when the reading is under the 15.84 h line, so its label came from heart rate and HRV.
        var underLine: String?
    }

    static func lines(state: BodyState, effectiveAwake: Double?) -> Lines? {
        guard state == .fatigued, let e = effectiveAwake, e.isFinite, e >= 0 else { return nil }
        let x = SignalFmt.trimmed((e * 100).rounded() / 100)
        let line = SignalFmt.trimmed(Science.criticalWakeHours)
        return Lines(effective: "Effective hours awake for this reading: \(x) (hours awake plus any sleep short of \(SignalFmt.trimmed(Science.sleepNeedHours)) h).",
                     underLine: e < Science.criticalWakeHours
                        ? "This reading's own effective hours awake are \(x), under the \(line) line; it is labelled Fatigued because its heart rate and HRV sit closest to the Fatigued group."
                        : nil)
    }
}

enum SourceError: LocalizedError, Equatable {
    case notConfigured(String)
    case unauthorized
    case noRecentReading(String)
    case network(String)
    case badResponse(String)

    var errorDescription: String? {
        switch self {
        case .notConfigured(let m), .noRecentReading(let m), .network(let m), .badResponse(let m): return m
        case .unauthorized: return "Sensor Bio did not accept the key or sign-in."
        }
    }
}

extension Date {
    /// Start of the hour containing this moment.
    var hourStart: Date { Date(timeIntervalSince1970: (timeIntervalSince1970 / 3600).rounded(.down) * 3600) }
}

enum Fmt {
    static func hour(_ date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = Calendar.current.component(.minute, from: date) == 0 ? "h a" : "h:mm a"
        return f.string(from: date)
    }
    static func time(_ date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "h:mm a"
        return f.string(from: date)
    }
    static func day(_ date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "EEE, MMM d"
        return f.string(from: date)
    }
    static func dayTime(_ date: Date) -> String { "\(day(date)), \(time(date))" }

    /// "4 min old", "1 h 20 min old".
    static func age(minutes: Double?) -> String {
        guard let minutes, minutes.isFinite else { return "age unknown" }
        let m = Int(max(0, minutes.rounded()))
        if m < 1 { return "under a minute old" }
        if m < 60 { return "\(m) min old" }
        if m < 48 * 60 { return "\(m / 60) h \(m % 60) min old" }
        return "\(m / 1440) days old"
    }

    /// One decimal. A value just under 7 is rounded down so it never reads 7.0 without being flagged (as the website does).
    static func kss(_ k: Double) -> String {
        String(format: "%.1f", k < Science.kssSevere ? (k * 10).rounded(.down) / 10 : k)
    }

    static func hours(_ h: Double) -> String {
        let total = Int((h * 60).rounded())
        return total % 60 == 0 ? "\(total / 60) h" : "\(total / 60) h \(total % 60) min"
    }

    /// 23.5 becomes "11:30 PM".
    static func clock(_ hour: Double) -> String {
        let total = (Int((hour * 60).rounded()) % 1440 + 1440) % 1440
        let h = total / 60, m = total % 60
        return "\(h % 12 == 0 ? 12 : h % 12):\(String(format: "%02d", m)) \(h < 12 ? "AM" : "PM")"
    }
}

/// What the Now card leads with when the body state and predicted sleepiness disagree.
/// The rule and the sentence are the website's (`heroVerdict` in web/lib/outlook.ts): for a
/// reading that is not Asleep and not Fatigued, with predicted sleepiness of 7 of 9 or more,
/// the sleepiness verdict leads and the body state comes second. Fatigued already says tired,
/// so it leads as itself. No rule or number of the model is changed here.
struct TiredLead: Equatable {
    static let headline = "Likely tired"
    /// "Rested by heart readings": the body state, shown second and smaller.
    var second: String
    /// The website's sentence, which always says both.
    var sentence: String

    static func make(state: BodyState, kss: Double?, hoursAwake: Double?) -> TiredLead? {
        guard state != .asleep, state != .fatigued, let kss, ThreeProcess.isSevere(kss: kss) else { return nil }
        let after = hoursAwake.map { $0 > 0 ? " after \(Int($0.rounded())) h awake" : "" } ?? ""
        return TiredLead(second: "\(state.label) by heart readings",
                         sentence: "\(state.label) by heart readings, but predicted sleepiness is severe: \(Fmt.kss(kss)) of 9\(after). Treat this as tired, not rested.")
    }
}

extension MySnapshot {
    /// Under "Possibly asleep": the state the heart numbers give, so a Fatigued reading is not hidden. The website's words.
    var ifAwakeLine: String? {
        guard possiblyAsleep, let s = bandState, s != .unknown, s != .asleep else { return nil }
        return "If awake: \(s.label)"
    }
    static let groupRangeNote = "The sleeping heart rate range used is the sample group's, because this wearer has none of their own yet."
}
