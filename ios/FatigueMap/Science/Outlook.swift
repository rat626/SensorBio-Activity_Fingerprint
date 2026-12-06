import Foundation

/// "What is likely next", for the Now screen. A port of the website's web/lib/outlook.ts,
/// kept to the parts a phone can back with numbers.
///
/// Two kinds of evidence, both shown with their numbers:
///   pattern  a count over the person's own recorded hours: of the past hours like this
///            one, how many were followed by a tired hour within the next few hours.
///   model    the three-process model carried forward as if the person stays awake.
///
/// ENGINEERING, as on the website: the 3-hour look-ahead, calling something "likely" at
/// half or more of at least five past hours, and the split of the day into four parts.
struct Outlook: Equatable {
    enum Verdict: Equatable { case asleep, now, soon, likely, clear }
    var verdict: Verdict
    var headline: String
    var evidence: [String]
    var advice: String?
    /// When predicted sleepiness first reaches 7, if it does within the look-ahead.
    var crossAt: Date?
}

enum OutlookBuilder {
    /// "Likely" needs this share of the counted hours (website: LIKELY_SHARE).
    static let likelyShare = 0.5
    /// and at least this many counted hours (website: MIN_OWN_SAMPLES).
    static let minSamples = 5
    /// How far the model is carried forward: about one waking day (website: AHEAD_HOURS).
    static let aheadHours = 16

    enum DayPart: String { case morning, afternoon, evening, night }

    /// Morning 5 AM to noon, afternoon to 5 PM, evening to 10 PM, night after that. A plain split, not a published one.
    static func dayPart(_ hour: Int) -> DayPart {
        switch hour {
        case 5..<12: return .morning
        case 12..<17: return .afternoon
        case 17..<22: return .evening
        default: return .night
        }
    }

    /// A tired hour: labelled Fatigued, or with predicted sleepiness of 7 or more.
    static func isTired(_ r: HourRow) -> Bool { r.state == .fatigued || ThreeProcess.isSevere(kss: r.kss) }

    /// Of the hours spent in `state` (in the given part of the day when set), how many were
    /// followed by a tired hour within `horizon` hours. An hour is counted only when all of
    /// the following `horizon` hours were recorded, so gaps cannot hide one.
    static func tiredWithin(rows: [HourRow], from state: BodyState, horizon: Int = Science.horizonHours,
                            part: DayPart? = nil, calendar: Calendar = .current) -> (hits: Int, n: Int) {
        let byHour = Dictionary(rows.map { ($0.start, $0) }, uniquingKeysWith: { _, b in b })
        var hits = 0, n = 0
        for r in rows where r.state == state {
            if let part, dayPart(calendar.component(.hour, from: r.start)) != part { continue }
            let next = (1...horizon).compactMap { byHour[r.start.addingTimeInterval(Double($0) * 3600)] }
            guard next.count == horizon else { continue }
            n += 1
            if next.contains(where: isTired) { hits += 1 }
        }
        return (hits, n)
    }

    /// - Parameters:
    ///   - who: "You", "The band wearer", "Participant A".
    ///   - curve: the model with the person staying awake for the look-ahead.
    static func describe(who: String, second: Bool, state: BodyState, now: Date, curve: SleepinessCurve,
                         rows: [HourRow], calendar: Calendar = .current) -> Outlook {
        let are = second ? "are" : "is"
        let stay = second ? "you stay" : "they stay"
        if state == .asleep {
            return Outlook(verdict: .asleep, headline: "\(who) \(are) asleep now.", evidence: [], advice: nil, crossAt: nil)
        }
        let kssNow = curve.kss(at: now)
        var cross: (date: Date, kss: Double, lag: Int)?
        var steps = 0
        for lag in 1...aheadHours {
            let t = now.addingTimeInterval(Double(lag) * 3600)
            guard let k = curve.kss(at: t) else { break }
            steps += 1
            if k >= Science.kssSevere { cross = (t, k, lag); break }
        }

        let hour = calendar.component(.hour, from: now)
        let part = dayPart(hour)
        // The pattern is counted over hours that have a state from before this one.
        let past = rows.filter { $0.start < now.hourStart }
        let waking = past.filter { $0.state != .asleep }.count
        var tally = tiredWithin(rows: past, from: state, part: part, calendar: calendar)
        var samePart = true
        if tally.n < minSamples {
            tally = tiredWithin(rows: past, from: state, calendar: calendar)
            samePart = false
        }
        let whose = second ? "your " : ""
        // "No clear state" reads badly as an adjective, so it gets its own wording.
        let named = state == .unknown ? "unlabelled" : state.label
        let has = second ? "have" : "has"
        let isNow = state == .unknown ? "\(who) \(has) no clear state now" : "\(who) \(are) \(state.label) now"
        let counted = "\(tally.hits == 0 ? "None" : String(tally.hits)) of \(whose)\(tally.n) past \(named) \(samePart ? part.rawValue + " " : "")hours"
        let pattern: String? = waking < Science.minOwnHours
            ? nil
            : tally.n == 0
                ? "Pattern: there are no past \(named) hours with the next \(Science.horizonHours) hours recorded to count yet."
                : "Pattern: \(counted.prefix(1).lowercased() + counted.dropFirst()) were followed by a tired hour within \(Science.horizonHours) hours\(samePart ? "" : ", counting every time of day")."
        let likely = samePart && tally.n >= minSamples && Double(tally.hits) / Double(max(1, tally.n)) >= likelyShare && waking >= Science.minOwnHours

        let nowText = kssNow.map { "\(Fmt.kss($0)) now" } ?? "not known now"
        let model: String? = kssNow == nil && steps == 0
            ? nil
            : cross.map { "Model: if \(stay) awake, predicted sleepiness reaches 7 of 9 (severe) around \(Fmt.hour($0.date.hourStart)) (\(Fmt.kss($0.kss)) then, \(nowText))." }
                ?? "Model: if \(stay) awake, predicted sleepiness stays under 7 of 9 for the next \(steps) hours (\(nowText))."
        let evidence = [pattern, model].compactMap { $0 }

        if state == .fatigued || ThreeProcess.isSevere(kss: kssNow) {
            let headline = state == .fatigued
                ? "\(who) \(are) Fatigued now."
                : "\(isNow), but predicted sleepiness is already \(kssNow.map(Fmt.kss) ?? "high") of 9 (7 or more is severe)."
            return Outlook(verdict: .now, headline: headline, evidence: [pattern].compactMap { $0 },
                           advice: "If \(second ? "you" : "they") can, take a break now and move anything that needs full attention to after sleep.",
                           crossAt: now)
        }
        if let cross, cross.lag <= Science.horizonHours {
            let at = Fmt.hour(cross.date.hourStart)
            return Outlook(verdict: .soon,
                           headline: "\(isNow). If \(stay) awake, a tired stretch is likely from about \(at), \(cross.lag == 1 ? "an hour" : "\(cross.lag) hours") from now.",
                           evidence: evidence, advice: "Do what needs full attention before \(at), or take a break first.", crossAt: cross.date)
        }
        if likely {
            return Outlook(verdict: .likely,
                           headline: "\(isNow). \(counted) were followed by a tired hour within \(Science.horizonHours) hours.",
                           evidence: [model].compactMap { $0 },
                           advice: "Do what needs full attention in the next hour, or take a break first.", crossAt: nil)
        }
        let start = "\(isNow)."
        let headline = evidence.isEmpty
            ? "\(start) There is not enough history yet to say what usually comes next."
            : "\(start) No tired stretch is flagged for the next \(Science.horizonHours) hours."
        return Outlook(verdict: .clear, headline: headline, evidence: evidence,
                       advice: cross.map { "Plan to finish what needs full attention before about \(Fmt.hour($0.date.hourStart))." },
                       crossAt: cross?.date)
    }
}
