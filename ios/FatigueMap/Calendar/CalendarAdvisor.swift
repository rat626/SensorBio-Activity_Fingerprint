import Foundation

struct CalEvent: Identifiable, Equatable {
    var id: String
    var title: String
    var start: Date
    var end: Date
    var calendarName: String?
    var minutes: Int { Int(end.timeIntervalSince(start) / 60) }
}

struct SuggestedSlot: Equatable {
    var start: Date
    var end: Date
    var meanKSS: Double
    var peakKSS: Double
}

struct EventAdvice: Identifiable, Equatable {
    enum Status: Equatable {
        /// Predicted sleepiness stays under 7 for the whole event.
        case clear
        /// Predicted sleepiness reaches 7 or more during the event.
        case highRisk
        /// The event falls in the hours the person usually sleeps.
        case sleepHours
        /// Already over, or the model has no value for it.
        case notScored
    }
    var event: CalEvent
    var status: Status
    /// Highest predicted KSS during the event.
    var peakKSS: Double?
    var suggestion: SuggestedSlot?
    /// The plain suggestion, for flagged events.
    var text: String?
    var id: String { event.id }
    var risk: Double? { peakKSS.map { ThreeProcess.fatigueRisk(kss: $0) } }
}

/// Checks calendar events against predicted sleepiness and suggests a better time.
/// The calendar is only read. The app never moves, edits or creates an event; the
/// person moves it themselves if they agree.
///
/// PUBLISHED: the flag itself, predicted KSS of 7 or more (Ingre et al. 2014).
/// ENGINEERING: how the better slot is picked (below). No paper tells you when to hold a meeting.
enum CalendarAdvisor {
    /// Candidate slots are tried every 30 minutes.
    static let slotStep: TimeInterval = 1800
    /// Events longer than this get a flag but no suggested slot.
    static let longestMovableHours = 4.0

    static func advise(events: [CalEvent], dayStart: Date, forecast: Forecast, now: Date, dayName: String) -> [EventAdvice] {
        let dayEnd = dayStart.addingTimeInterval(24 * 3600)
        let todays = events.filter { $0.start >= dayStart && $0.start < dayEnd }.sorted { $0.start < $1.start }
        return todays.map { event in
            guard event.end > now else { return EventAdvice(event: event, status: .notScored) }
            let from = max(event.start, now)
            let points = sample(forecast.curve, from: from, to: event.end)
            if points.isEmpty { return EventAdvice(event: event, status: .notScored) }
            if points.contains(where: { $0.asleep }) {
                let h = forecast.habits
                return EventAdvice(event: event, status: .sleepHours, peakKSS: points.compactMap(\.kss).max(),
                                   text: "\(lead(event)) falls in your usual sleep hours (\(Fmt.clock(h.bedHour)) to \(Fmt.clock(h.wakeHour))), so being up for it cuts into sleep.")
            }
            let peak = points.compactMap(\.kss).max()
            guard let peak, peak >= Science.kssSevere else {
                return EventAdvice(event: event, status: .clear, peakKSS: peak)
            }
            let mean = forecast.curve.meanKSS(from: from, to: event.end) ?? peak
            let slot = bestSlot(for: event, dayStart: dayStart, forecast: forecast, busy: todays, now: now, mustBeat: mean)
            var text = "\(lead(event)) falls in a high-risk hour (predicted sleepiness \(Fmt.kss(peak)) of 9). "
            if let slot {
                text += "Your best free slot \(dayName) is \(range(slot.start, slot.end)) (predicted \(Fmt.kss(slot.peakKSS)) of 9)."
            } else if event.end.timeIntervalSince(event.start) > longestMovableHours * 3600 {
                text += "It is too long for the app to suggest another slot; consider a break before it."
            } else {
                text += "There is no free waking slot \(dayName) with lower predicted sleepiness. Consider another day, or a break before it."
            }
            return EventAdvice(event: event, status: .highRisk, peakKSS: peak, suggestion: slot, text: text)
        }
    }

    /// "Your 9 PM Study block"
    static func lead(_ e: CalEvent) -> String { "Your \(Fmt.hour(e.start)) \(e.title)" }

    /// "4 to 5 PM", "11:30 AM to 1 PM"
    static func range(_ a: Date, _ b: Date) -> String {
        let fa = Fmt.hour(a), fb = Fmt.hour(b)
        if fa.suffix(2) == fb.suffix(2) { return "\(fa.dropLast(3)) to \(fb)" }
        return "\(fa) to \(fb)"
    }

    private static func sample(_ curve: SleepinessCurve, from: Date, to: Date) -> [SleepinessCurve.Point] {
        var out: [SleepinessCurve.Point] = []
        var t = from
        repeat {
            if let p = curve.point(at: t) { out.append(p) }
            t = t.addingTimeInterval(900)
        } while t < to
        return out
    }

    /// The free slot on the same day with the lowest mean predicted sleepiness that is:
    /// long enough for the event, not in the past, inside the person's usual waking
    /// hours, clear of every other event that day, under 7 throughout, and lower than
    /// the event's own mean. Ties go to the slot nearest the event's own time.
    static func bestSlot(for event: CalEvent, dayStart: Date, forecast: Forecast, busy: [CalEvent], now: Date, mustBeat: Double) -> SuggestedSlot? {
        let length = event.end.timeIntervalSince(event.start)
        guard length > 0, length <= longestMovableHours * 3600 else { return nil }
        let h = forecast.habits
        let wake = dayStart.addingTimeInterval(h.wakeHour * 3600)
        // A bedtime after midnight belongs to the end of this day, so the day's slots stop at midnight.
        let bed = h.bedHour > h.wakeHour ? dayStart.addingTimeInterval(h.bedHour * 3600) : dayStart.addingTimeInterval(24 * 3600)
        let earliest = Date(timeIntervalSince1970: (max(wake, now).timeIntervalSince1970 / slotStep).rounded(.up) * slotStep)
        let others = busy.filter { $0.id != event.id }
        var best: SuggestedSlot?
        var t = earliest
        while t.addingTimeInterval(length) <= bed {
            let end = t.addingTimeInterval(length)
            defer { t = t.addingTimeInterval(slotStep) }
            if others.contains(where: { $0.start < end && $0.end > t }) { continue }
            if t < event.end && end > event.start { continue }   // overlapping the event's own time is not a move
            guard let peak = forecast.curve.peakKSS(from: t, to: end), peak < Science.kssSevere,
                  let mean = forecast.curve.meanKSS(from: t, to: end), mean < mustBeat else { continue }
            let candidate = SuggestedSlot(start: t, end: end, meanKSS: mean, peakKSS: peak)
            if let b = best {
                let closer = abs(t.timeIntervalSince(event.start)) < abs(b.start.timeIntervalSince(event.start))
                if mean < b.meanKSS - 0.05 || (abs(mean - b.meanKSS) <= 0.05 && closer) { best = candidate }
            } else {
                best = candidate
            }
        }
        return best
    }

    /// The line shown under every suggestion.
    static func basisLine(_ f: Forecast) -> String {
        let sleep: String
        switch f.basis {
        case .recorded: sleep = "your recorded sleep"
        case .wakeTimeOnly: sleep = "the time the band says you woke"
        case .assumed: sleep = "your usual sleep times"
        }
        return "This comes from a pattern (\(sleep), then your usual bed and wake times for nights not recorded yet) plus a published model, the three-process model of alertness. It is not a medical prediction."
    }
}
