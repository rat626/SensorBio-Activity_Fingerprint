import Charts
import SwiftUI

/// Predicted sleepiness across one day, with the day's states and calendar events.
struct DayView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore
    /// Days back from the reference day.
    @State private var daysBack = 0
    /// Launch argument `-openDayAbout YES` opens the sheet (for screenshots).
    @State private var showAbout = UserDefaults.standard.bool(forKey: "openDayAbout")
    /// Launch argument `-openDayClock YES` opens "Your day, around the clock" (for screenshots).
    @State private var showClock = UserDefaults.standard.bool(forKey: "openDayClock")

    var body: some View {
        Page(title: "My day") {
            SourceBanner()
            if let snap = model.snapshot {
                content(snap)
            } else if case .failed(let message) = model.loadState {
                MessageCard(symbol: "exclamationmark.triangle.fill", title: "Nothing to chart", message: message, tint: BodyState.fatigued.color) {
                    HStack(spacing: 10) {
                        Button("Try again") { Task { await model.refresh() } }.buttonStyle(.borderedProminent)
                        Button("Try sample data") { model.source = .sample }.buttonStyle(.bordered)
                    }
                }
            } else {
                LoadingCard(text: "Getting the day's readings…")
            }
        }
        .task(id: model.now.hourStart) { reloadEvents() }
        .onChange(of: calendar.access) { _, _ in reloadEvents() }
    }

    private func reloadEvents() { calendar.load(from: Calendar.current.startOfDay(for: model.now)) }

    private struct Segment: Identifiable {
        var id: Int
        var projected: Bool
        var points: [SleepinessCurve.Point]
    }

    @ViewBuilder
    private func content(_ snap: MySnapshot) -> some View {
        let ref = model.referenceNow
        let cal = Calendar.current
        let dayStart = cal.date(byAdding: .day, value: -daysBack, to: cal.startOfDay(for: ref)) ?? ref
        let dayEnd = dayStart.addingTimeInterval(24 * 3600)
        let forecast = model.dayForecast()
        let points = forecast.curve.points(from: dayStart, to: dayEnd.addingTimeInterval(1), step: 900)
        let segments = split(points)
        let sleeps = forecast.curve.episodes.filter { $0.end > dayStart && $0.start < dayEnd }
        let events = eventsFor(dayStart: dayStart, dayEnd: dayEnd, snap: snap)
        let rows = snap.rows.filter { $0.start >= dayStart && $0.start < dayEnd }
        let isRefDay = daysBack == 0
        let peak = points.filter { !$0.asleep }.max { ($0.kss ?? 0) < ($1.kss ?? 0) }
        let firstSevere = points.first { !$0.asleep && $0.date > ref && ThreeProcess.isSevere(kss: $0.kss) }

        let me = snap.personLabel == "You"
        let feed = model.feedPeople.first { $0.alias == model.followedAlias }
        let refStart = cal.startOfDay(for: ref)
        let clock = DayClock.make(rows: snap.rows, usualFromFeed: feed?.usualStates, dayStart: refStart,
                                  events: eventsFor(dayStart: refStart, dayEnd: refStart.addingTimeInterval(24 * 3600), snap: snap), now: ref,
                                  lows: model.feedPeople.filter { $0.alias != model.followedAlias }.compactMap(\.heartLowHour),
                                  ownLow: feed?.heartLowHour)
        let others = (model.team?.people ?? []).filter { !$0.rows.isEmpty && $0.label != snap.personLabel && $0.alias != model.followedAlias }
        Card(DayClock.cardTitle) {
            Text(clock.summary(me: me)).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            DayClockRing(clock: clock, center: Fmt.day(refStart)).frame(maxWidth: 300).frame(maxWidth: .infinity)
            if let line = clock.nowLine(name: me ? nil : snap.personLabel, live: snap.isLive) {
                Text(line).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            DayClockLegend(clock: clock, live: snap.isLive)
            Button { showClock = true } label: {
                HStack(spacing: 6) {
                    Text(others.isEmpty ? "About this clock" : "Compare with a friend").font(.subheadline.weight(.semibold))
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                    Spacer(minLength: 0)
                }
                .foregroundStyle(Theme.accent).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .sheet(isPresented: $showClock) {
            DayClockSheet(clock: clock, who: snap.personLabel, me: me, day: refStart, live: snap.isLive, others: others,
                          feedPeople: model.feedPeople)
        }

        HStack {
            Button { daysBack += 1 } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                .accessibilityLabel("Earlier day")
                .disabled(daysBack >= 4 || (snap.rows.first.map { $0.start >= dayStart } ?? true))
            Spacer()
            VStack(spacing: 2) {
                Text(Fmt.day(dayStart)).font(.headline)
                Text(isRefDay ? (snap.isLive ? "Today" : "The snapshot's newest day") : "Earlier").font(.caption).foregroundStyle(Theme.muted)
            }
            Spacer()
            Button { daysBack -= 1 } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }.disabled(daysBack == 0)
                .accessibilityLabel("Later day")
        }
        .padding(.horizontal, 8)

        if let peak, let k = peak.kss {
            HStack(spacing: 8) {
                Chip(text: "Highest \(Fmt.kss(k)) at \(Fmt.hour(peak.date.hourStart))", color: k >= Science.kssSevere ? BodyState.fatigued.color : Theme.accent, filled: k >= Science.kssSevere)
                if isRefDay, let f = firstSevere, f.date.hourStart != peak.date.hourStart { Chip(text: "Reaches 7 at \(Fmt.time(f.date)) if awake", color: BodyState.recovering.color) }
                Spacer(minLength: 0)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(summary(peak: peak, k: k, firstSevere: isRefDay ? firstSevere : nil))
        }

        Card("Predicted sleepiness, 1 to 9") {
            if points.filter({ !$0.asleep }).isEmpty {
                Text("The model has no value for this day: it needs a sleep before it to start from.")
                    .font(.subheadline).foregroundStyle(Theme.muted)
            } else {
                Chart {
                    ForEach(Array(sleeps.enumerated()), id: \.offset) { _, s in
                        RectangleMark(xStart: .value("Sleep start", max(s.start, dayStart)), xEnd: .value("Sleep end", min(s.end, dayEnd)),
                                      yStart: .value("low", 1), yEnd: .value("high", 9))
                            .foregroundStyle(BodyState.asleep.color.opacity(s.assumed ? 0.14 : 0.3))
                    }
                    ForEach(events) { e in
                        RectangleMark(xStart: .value("Event start", max(e.start, dayStart)), xEnd: .value("Event end", min(e.end, dayEnd)),
                                      yStart: .value("low", 1), yEnd: .value("high", 1.6))
                            .foregroundStyle(Theme.accent.opacity(0.8))
                            .cornerRadius(2)
                    }
                    RuleMark(y: .value("Severe", Science.kssSevere))
                        .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
                        .foregroundStyle(BodyState.fatigued.color)
                        .annotation(position: .top, alignment: .center) {
                            Text("7: severe").font(.caption2.weight(.semibold)).foregroundStyle(BodyState.fatigued.color)
                        }
                    ForEach(segments) { seg in
                        ForEach(seg.points, id: \.date) { p in
                            LineMark(x: .value("Time", p.date), y: .value("Predicted sleepiness", p.kss ?? 1), series: .value("Part", seg.id))
                                .interpolationMethod(.monotone)
                                .lineStyle(StrokeStyle(lineWidth: 2.5, dash: seg.projected ? [4, 4] : []))
                                .foregroundStyle(seg.projected ? Theme.accent.opacity(0.75) : Theme.accent)
                        }
                    }
                    if isRefDay, ref >= dayStart, ref < dayEnd {
                        RuleMark(x: .value("Now", ref))
                            .lineStyle(StrokeStyle(lineWidth: 1))
                            .foregroundStyle(Color.primary.opacity(0.6))
                            .annotation(position: .top, alignment: .center) { Text(snap.isLive ? "now" : "newest").font(.caption2) }
                    }
                }
                .chartYScale(domain: 1...9)
                .chartXScale(domain: dayStart...dayEnd)
                .chartYAxis {
                    AxisMarks(position: .leading, values: [1, 3, 5, 7, 9]) { _ in
                        AxisGridLine().foregroundStyle(Theme.line)
                        AxisValueLabel().foregroundStyle(Theme.muted)
                    }
                }
                .chartXAxis {
                    AxisMarks(values: .stride(by: .hour, count: 6)) { value in
                        AxisGridLine().foregroundStyle(Theme.line)
                        AxisTick().foregroundStyle(Theme.line)
                        // The last mark (midnight) is left unlabelled so its text is not cut off at the edge.
                        if let d = value.as(Date.self), d < dayEnd { AxisValueLabel(format: .dateTime.hour()).foregroundStyle(Theme.muted) }
                    }
                }
                .frame(height: 190)
                .padding(.top, 18)   // room for the "now" label above the plot
                .accessibilityLabel("Predicted sleepiness through the day on the Karolinska scale, 1 to 9")

                FlowLayout(spacing: 12, lineSpacing: 6) {
                    legendLine("recorded", dashed: false)
                    legendLine("if you stay awake", dashed: true)
                    legendBox("sleep", BodyState.asleep.color.opacity(0.4))
                    if !events.isEmpty { legendBox("events", Theme.accent.opacity(0.8)) }
                }
            }
        }
        .padding(.top, -4)

        Card {
            StateStrip(dayStart: dayStart, rows: rows)
            StateLegend(states: BodyState.waking + [.asleep] + (rows.contains { $0.state == .unknown } ? [.unknown] : []))
            if rows.isEmpty {
                Text(snap.personLabel == "Live band"
                     ? "The live feed sends only the newest reading, so past hours fill in while the app is open."
                     : "No hours recorded on this day.")
                    .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }

        if !events.isEmpty {
            Card("Events · highest predicted sleepiness") {
                ForEach(events) { e in
                    let k = forecast.curve.peakKSS(from: e.start, to: e.end)
                    HStack {
                        Text(Fmt.time(e.start)).font(.caption).monospacedDigit().foregroundStyle(Theme.muted)
                        Text(e.title).font(.subheadline.weight(.medium)).lineLimit(1)
                        Spacer()
                        if let k {
                            Text(Fmt.kss(k)).font(.subheadline.weight(.semibold)).monospacedDigit()
                                .foregroundStyle(k >= Science.kssSevere ? BodyState.fatigued.color : .primary)
                        } else {
                            Text("sleep hours").font(.caption).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
        }

        MoreLine(text: "A published group-average model. It is not a measurement of you.") { showAbout = true }
            .sheet(isPresented: $showAbout) {
                InfoSheet("About this chart") {
                    Paragraphs(lines: [
                        "The scale runs from 1 (very alert) to 9 (very sleepy), by time of day. 7 or more is severe.",
                        "The solid line is from recorded sleep. The dashed line is what the model gives if you stay awake. Shaded blocks are sleep; the small bars along the bottom are calendar events.",
                        "Predicted sleepiness is the three-process model of alertness (Åkerstedt, Folkard and Portin 2004; settings from Ingre et al. 2014), a published group average run on \(basisWords(forecast)). It is not a measurement of you.",
                    ])
                    if let check = model.signalsFile?.onsetCheck {
                        OnsetCheckCard(check: check, invented: model.signalsFile?.invented == true)
                    }
                }
            }
    }

    private func basisWords(_ f: Forecast) -> String {
        switch f.basis {
        case .recorded: return "recorded sleep"
        case .wakeTimeOnly: return "the wake time from the feed and a usual night"
        case .assumed: return "the usual sleep times in Settings, because no recent sleep was recorded"
        }
    }

    private func summary(peak: SleepinessCurve.Point, k: Double, firstSevere: SleepinessCurve.Point?) -> String {
        var s = "Highest on this day: \(Fmt.kss(k)) of 9 at about \(Fmt.hour(peak.date.hourStart))."
        if let f = firstSevere { s += " If you stay awake, it reaches 7 at about \(Fmt.time(f.date))." }
        return s
    }

    /// Splits the day's waking points into runs, breaking at sleep and where recorded turns into projected.
    private func split(_ points: [SleepinessCurve.Point]) -> [Segment] {
        var out: [Segment] = []
        var current: [SleepinessCurve.Point] = []
        var projected = false
        func flush() {
            if current.count > 1 { out.append(Segment(id: out.count, projected: projected, points: current)) }
            current = []
        }
        for p in points {
            if p.asleep || p.kss == nil { flush(); continue }
            if !current.isEmpty, p.projected != projected {
                let bridge = current.last
                flush()
                if let bridge { current = [bridge] }
            }
            projected = p.projected
            current.append(p)
        }
        flush()
        return out
    }

    private func eventsFor(dayStart: Date, dayEnd: Date, snap: MySnapshot) -> [CalEvent] {
        let all = model.source == .sample && calendar.events.isEmpty ? CalendarStore.sampleEvents(day: model.now) : calendar.events
        return all.filter { $0.start < dayEnd && $0.end > dayStart }
    }

    private func legendLine(_ text: String, dashed: Bool) -> some View {
        HStack(spacing: 4) {
            Rectangle().fill(Color.clear).frame(width: 18, height: 2)
                .overlay(Line().stroke(Theme.accent, style: StrokeStyle(lineWidth: 2.5, dash: dashed ? [4, 3] : [])))
            Text(text).font(.caption2).foregroundStyle(Theme.muted)
        }
    }

    private func legendBox(_ text: String, _ color: Color) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 10, height: 10)
            Text(text).font(.caption2).foregroundStyle(Theme.muted)
        }
    }

    private struct Line: Shape {
        func path(in rect: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: 0, y: rect.midY))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            return p
        }
    }
}

/// 24 cells, one per hour of a day, coloured by state.
struct StateStrip: View {
    var dayStart: Date
    var rows: [HourRow]
    var showHours = true

    var body: some View {
        let byHour = Dictionary(rows.map { ($0.start, $0.state) }, uniquingKeysWith: { _, b in b })
        VStack(spacing: 3) {
            HStack(spacing: 2) {
                ForEach(0..<24, id: \.self) { h in
                    let state = byHour[dayStart.addingTimeInterval(Double(h) * 3600)]
                    RoundedRectangle(cornerRadius: 3)
                        .fill(state?.color ?? Theme.track)
                        .frame(height: 26)
                        .accessibilityLabel("\(h):00, \(state?.label ?? "no data")")
                }
            }
            if showHours { HourAxis() }
        }
    }
}

struct HourAxis: View {
    var body: some View {
        HStack(spacing: 0) {
            ForEach(["12 AM", "6 AM", "12 PM", "6 PM"], id: \.self) { t in
                Text(t).font(.caption2).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

// MARK: Your day, around the clock

/// One day laid out on a 24-hour clock face, midnight at the top, going clockwise.
/// Hours are clock hours from the start of the day; a span may run past 24 when it crosses midnight.
struct DayClock: Equatable {
    static let title = "Your day, around the clock"
    /// The card's name, as on the website.
    static let cardTitle = "Around the clock"
    static func heading(name: String?) -> String { name.map { "\($0)'s day, around the clock" } ?? title }

    struct Span: Equatable {
        var start: Double
        var end: Double
    }
    struct StateArc: Equatable {
        var start: Double
        var end: Double
        var state: BodyState
    }

    /// The usual state at each clock hour, with neighbouring hours in the same state joined.
    var states: [StateArc] = []
    /// The usual state at each clock hour, 24 entries; nil where there is no data.
    var usual: [BodyState?] = []
    /// How many of the other stored participants have a later heart-rate low, and how many others there are.
    var laterCount: Int?
    var othersCount: Int?
    /// Clock hours that are usually asleep across the recorded days.
    var usualSleep: [Span] = []
    /// Calendar events inside the day.
    var events: [Span] = []
    /// Where the hand points, in clock hours. Nil when the time is outside the day.
    var now: Double?
    /// The clock hour of each stored participant's heart-rate low, from the engine's daily-rhythm fit.
    var lows: [Double] = []
    /// The same for the person shown, when they are a stored participant.
    var ownLow: Double?

    /// The angle of a clock hour in radians, for a y-down drawing: 0 h points up, 6 h right, 12 h down, 18 h left.
    static func angle(hour: Double) -> Double { (hour / 24) * 2 * .pi - .pi / 2 }

    /// A point on the face, `radius` from `center`.
    static func point(hour: Double, radius: Double, center: CGPoint) -> CGPoint {
        let a = angle(hour: hour)
        return CGPoint(x: center.x + radius * cos(a), y: center.y + radius * sin(a))
    }

    /// Neighbouring hours in the same state become one arc. Hours outside the day are left out.
    static func stateArcs(rows: [HourRow], dayStart: Date) -> [StateArc] {
        var out: [StateArc] = []
        for r in rows.sorted(by: { $0.start < $1.start }) {
            let h = r.start.timeIntervalSince(dayStart) / 3600
            guard h >= 0, h < 24 else { continue }
            if let last = out.last, last.state == r.state, abs(last.end - h) < 0.01 { out[out.count - 1].end = h + 1 }
            else { out.append(StateArc(start: h, end: h + 1, state: r.state)) }
        }
        return out
    }

    /// The clock hours asleep on at least half of the days that have that hour recorded, joined into spans.
    /// A span that crosses midnight is one span whose end is past 24 (11 PM to 7 AM is 23 to 31).
    static func usualSleep(rows: [HourRow], calendar: Calendar = .current) -> [Span] {
        var asleep = [Int](repeating: 0, count: 24), seen = [Int](repeating: 0, count: 24)
        for r in rows {
            let h = calendar.component(.hour, from: r.start)
            seen[h] += 1
            if r.state == .asleep { asleep[h] += 1 }
        }
        let usual = (0..<24).map { seen[$0] > 0 && asleep[$0] * 2 >= seen[$0] }
        guard usual.contains(true) else { return [] }
        guard usual.contains(false) else { return [Span(start: 0, end: 24)] }
        // Start walking at an hour that is awake, so a run across midnight is not cut in two.
        let first = usual.firstIndex(of: false)!
        var out: [Span] = []
        var run: Int?
        for i in 1...24 {
            let h = first + i
            if usual[h % 24] {
                if run == nil { run = h }
            } else if let s = run {
                let start = Double(s % 24)
                out.append(Span(start: start, end: start + Double(h - s)))
                run = nil
            }
        }
        return out.sorted { $0.start < $1.start }
    }

    /// Events cut to the day, in clock hours.
    static func eventSpans(_ events: [CalEvent], dayStart: Date) -> [Span] {
        events.compactMap { e in
            let a = max(0, e.start.timeIntervalSince(dayStart) / 3600), b = min(24, e.end.timeIntervalSince(dayStart) / 3600)
            return b > a ? Span(start: a, end: b) : nil
        }
    }

    /// The usual state per clock hour, by the website's rule: the engine's `usual_states` when the feed has
    /// all 24, otherwise the most common recorded state at that clock hour (a tie goes to the more loaded state).
    static func usualStates(fromFeed feed: [String?]?, rows: [HourRow], calendar: Calendar = .current) -> [BodyState?] {
        if let feed, feed.count == 24 { return feed.map { $0.flatMap { BodyState(rawValue: $0) } } }
        var counts = [[BodyState: Int]](repeating: [:], count: 24)
        for r in rows where r.state != .unknown { counts[calendar.component(.hour, from: r.start)][r.state, default: 0] += 1 }
        return counts.map { c in c.max { ($0.value, -TeamOutlook.load($0.key)) < ($1.value, -TeamOutlook.load($1.key)) }?.key }
    }

    /// Runs of the same usual state around the day.
    static func arcs(usual: [BodyState?]) -> [StateArc] {
        var out: [StateArc] = []
        for (h, state) in usual.enumerated() {
            guard let state else { continue }
            if let last = out.last, last.state == state, last.end == Double(h) { out[out.count - 1].end = Double(h + 1) }
            else { out.append(StateArc(start: Double(h), end: Double(h + 1), state: state)) }
        }
        return out
    }

    /// `lows` are the other stored participants' heart-rate low hours (not this person's).
    static func make(rows: [HourRow], usualFromFeed: [String?]? = nil, dayStart: Date, events: [CalEvent], now: Date, lows: [Double], ownLow: Double?,
                     calendar: Calendar = .current) -> DayClock {
        let h = now.timeIntervalSince(dayStart) / 3600
        let usual = usualStates(fromFeed: usualFromFeed, rows: rows, calendar: calendar)
        let others = lows.filter { $0.isFinite }.map { ($0.truncatingRemainder(dividingBy: 24) + 24).truncatingRemainder(dividingBy: 24) }
        return DayClock(states: arcs(usual: usual), usual: usual,
                        laterCount: ownLow == nil || others.isEmpty ? nil : others.filter { $0 > ownLow! }.count,
                        othersCount: ownLow == nil || others.isEmpty ? nil : others.count,
                        usualSleep: usualSleep(rows: rows, calendar: calendar),
                        events: eventSpans(events, dayStart: dayStart), now: h >= 0 && h < 24 ? h : nil,
                        lows: others, ownLow: ownLow)
    }

    /// What the small ring on Now shows: usual states, usual sleep and the hand. No events, dots or words.
    static func thumbnail(rows: [HourRow], usualFromFeed: [String?]?, dayStart: Date, now: Date, calendar: Calendar = .current) -> DayClock {
        make(rows: rows, usualFromFeed: usualFromFeed, dayStart: dayStart, events: [], now: now, lows: [], ownLow: nil, calendar: calendar)
    }

    /// "5:14 AM" for 5.23 hours (website: clockTime).
    static func clockTime(_ hours: Double) -> String {
        let wrapped = (hours.truncatingRemainder(dividingBy: 24) + 24).truncatingRemainder(dividingBy: 24)
        let total = Int((wrapped * 60).rounded()) % 1440
        let h = total / 60, m = total % 60
        return "\(h % 12 == 0 ? 12 : h % 12):\(m < 10 ? "0" : "")\(m) \(h < 12 ? "AM" : "PM")"
    }
    /// "10:00 AM" (website: hourLabel).
    static func hourLabel(_ h: Int) -> String { clockTime(Double(h)) }

    /// The card's one-line answer, in the website's words.
    func summary(me: Bool) -> String {
        ownLow.map { "Heart rate lowest about \(DayClock.clockTime($0))" } ?? "\(me ? "Your" : "Their") usual day on a 24-hour clock"
    }

    /// The words in the middle of the ring.
    var centerLines: [String] {
        guard let low = ownLow else { return [] }
        var out = [DayClock.clockTime(low), "heart rate lowest"]
        if let later = laterCount, let of = othersCount { out.append("earlier than \(later) of \(of) others") }
        return out
    }

    /// "12:00 PM. Participant E is usually Recovering at this hour." Nil when that hour has no usual state.
    func nowLine(name: String?, live: Bool) -> String? {
        guard let now, usual.count == 24, let state = usual[Int(now) % 24] else { return nil }
        return "\(live ? "Now" : "Newest reading"), \(DayClock.hourLabel(Int(now))). \(name.map { "\($0) is" } ?? "You are") usually \(state.label) at this hour."
    }

    struct Side {
        /// nil for the person themself ("You").
        var name: String?
        var low: Double?
        var usual: [BodyState?]
        var subject: String { name.map { "\($0) is" } ?? "you are" }
        var possessive: String { name.map { "\($0)'s" } ?? "Your" }
    }

    /// Plain sentences on how two people's days differ, word for word as the website's `compareLines`. Counts only.
    static func compareLines(_ a: Side, _ b: Side) -> [String] {
        var lines: [String] = []
        if let la = a.low, let lb = b.low {
            let gap = hoursLater(lb, than: la), size = abs(gap), text = String(format: "%.1f", size)
            lines.append(size < 0.25
                ? "\(a.possessive) heart rate and \(b.possessive) are lowest at about the same time, around \(clockTime(la))."
                : "\(a.possessive) heart rate is lowest around \(clockTime(la)) and \(b.possessive) around \(clockTime(lb)), \(text) \(text == "1.0" ? "hour" : "hours") \(gap > 0 ? "later" : "earlier").")
        }
        guard a.usual.count == 24, b.usual.count == 24 else { return lines }
        let both = (0..<24).filter { a.usual[$0] != nil && b.usual[$0] != nil }
        let differ = both.filter { a.usual[$0] != b.usual[$0] }
        if !both.isEmpty {
            lines.append(differ.isEmpty ? "In the \(both.count) hours both have data for, the usual state is the same."
                                        : "The usual state differs in \(differ.count) of the \(both.count) hours both have data for.")
            // Waking differences first: one asleep and one awake says less about the day.
            let awake = differ.filter { a.usual[$0] != .asleep && b.usual[$0] != .asleep }
            for h in (awake.isEmpty ? differ : awake).prefix(3) {
                lines.append("At \(hourLabel(h)): \(a.subject) usually \(a.usual[h]!.label), \(b.subject) usually \(b.usual[h]!.label).")
            }
        }
        return lines
    }

    /// The longest usual sleep, taken as the night.
    var mainSleep: Span? { usualSleep.max { $0.end - $0.start < $1.end - $1.start } }

    /// How far `b` is after `a` on the clock, by the shorter way round: -12 to 12 hours.
    static func hoursLater(_ b: Double, than a: Double) -> Double {
        let d = (b - a).truncatingRemainder(dividingBy: 24)
        return d > 12 ? d - 24 : (d < -12 ? d + 24 : d)
    }

    /// "11 PM to 7 AM", for the line under the ring.
    static func words(_ s: Span) -> String {
        "\(TeamOutlook.aboutHour(Int(s.start) % 24)) to \(TeamOutlook.aboutHour(Int(s.end) % 24))"
    }
}

/// The clock face itself. Drawn with Canvas; the words are in the legend and the accessibility label.
struct DayClockRing: View {
    var clock: DayClock
    var center: String
    /// A small ring for side-by-side use: no hour words around it.
    var compact = false

    var body: some View {
        Canvas { ctx, size in
            let side = min(size.width, size.height)
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            // A thumbnail (the My day row on Now) is only the coloured band and the hand.
            let tiny = side < 80
            let outer = side / 2 - (tiny ? 1 : compact ? 6 : 40)   // events sit just outside the state band
            let band = tiny ? side * 0.2 : max(14, side * 0.085)
            let r = outer - band / 2 - (tiny ? 0 : 8)       // middle of the state band
            let inner = r - band / 2 - 9       // usual sleep
            let dots = inner - 10              // heart-rate lows

            func arc(_ from: Double, _ to: Double, radius: Double) -> Path {
                Path { p in
                    p.addArc(center: c, radius: radius, startAngle: .radians(DayClock.angle(hour: from)),
                             endAngle: .radians(DayClock.angle(hour: to)), clockwise: false)
                }
            }
            // The empty face, then the day's states.
            ctx.stroke(arc(0, 24, radius: r), with: .color(Theme.track), lineWidth: band)
            for a in clock.states {
                ctx.stroke(arc(a.start, a.end, radius: r), with: .color(a.state.color), style: StrokeStyle(lineWidth: band, lineCap: .butt))
            }
            // Hour ticks every 3 hours, across the band.
            for h in tiny ? [] : Array(stride(from: 0.0, to: 24.0, by: 3.0)) {
                var tick = Path()
                tick.move(to: DayClock.point(hour: h, radius: r - band / 2, center: c))
                tick.addLine(to: DayClock.point(hour: h, radius: r + band / 2, center: c))
                ctx.stroke(tick, with: .color(Theme.surface.opacity(0.9)), lineWidth: 1.5)
            }
            for s in tiny ? [] : clock.usualSleep {
                ctx.stroke(arc(s.start, s.end, radius: inner), with: .color(BodyState.asleep.color), style: StrokeStyle(lineWidth: 5, lineCap: .round))
            }
            for e in clock.events {
                // A short event still gets a visible mark.
                let end = max(e.end, e.start + 0.25)
                ctx.stroke(arc(e.start, end, radius: outer), with: .color(Theme.accent), style: StrokeStyle(lineWidth: 5, lineCap: .round))
            }
            for low in compact ? [] : clock.lows {
                let p = DayClock.point(hour: low, radius: dots, center: c)
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - 3, y: p.y - 3, width: 6, height: 6)), with: .color(Theme.muted.opacity(0.55)))
            }
            if let own = clock.ownLow, !tiny {
                let p = DayClock.point(hour: own, radius: dots, center: c)
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10)), with: .color(Theme.ink))
            }
            if let now = clock.now {
                var hand = Path()
                hand.move(to: tiny ? c : DayClock.point(hour: now, radius: dots - 12, center: c))
                hand.addLine(to: DayClock.point(hour: now, radius: tiny ? outer : outer + 6, center: c))
                ctx.stroke(hand, with: .color(Theme.ink), style: StrokeStyle(lineWidth: tiny ? 2 : 2.5, lineCap: .round))
            }
            for (h, text) in compact ? [] : [(0.0, "12 AM"), (6.0, "6 AM"), (12.0, "12 PM"), (18.0, "6 PM")] {
                ctx.draw(Text(text).font(.caption2.weight(.medium)).foregroundStyle(Theme.muted),
                         at: DayClock.point(hour: h, radius: outer + 20, center: c))
            }
            if !compact {
                let lines = clock.centerLines
                if lines.isEmpty {
                    ctx.draw(Text(center).font(.footnote.weight(.semibold)).foregroundStyle(Theme.ink), at: c)
                } else {
                    // The dots sit on the right-hand side of the face for most people, so the words keep to the middle.
                    ctx.draw(Text(lines[0]).font(.system(.title3, design: .rounded, weight: .bold)).foregroundStyle(Theme.ink), at: CGPoint(x: c.x, y: c.y - 16))
                    ctx.draw(Text(lines[1]).font(.caption2.weight(.medium)).foregroundStyle(Theme.muted), at: CGPoint(x: c.x, y: c.y + 4))
                    if lines.count > 2 { ctx.draw(Text(lines[2]).font(.caption2).foregroundStyle(Theme.muted), at: CGPoint(x: c.x, y: c.y + 18)) }
                }
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private var label: String {
        var parts = ["A 24-hour clock of the day, midnight at the top."]
        parts += clock.states.map { "\($0.state.label) from \(TeamOutlook.aboutHour(Int($0.start) % 24)) to \(TeamOutlook.aboutHour(Int($0.end) % 24))." }
        parts += clock.usualSleep.map { "Usual sleep \(DayClock.words($0))." }
        if !clock.events.isEmpty { parts.append("\(clock.events.count) calendar \(clock.events.count == 1 ? "event" : "events").") }
        return parts.joined(separator: " ")
    }
}

/// The ring with a compact legend. The explanations are behind the info button.
struct DayClockSheet: View {
    var clock: DayClock
    var who: String
    var me = false
    var day: Date
    var live: Bool
    /// Stored participants to compare with, by alias. Empty when there are none (the section is then hidden).
    var others: [TeamPerson] = []
    var feedPeople: [FeedPerson] = []
    @State private var showAbout = false
    /// Launch argument `-clockFriend B` picks the second person (for screenshots).
    @State private var friendAlias = UserDefaults.standard.string(forKey: "clockFriend")

    var body: some View {
        InfoSheet(DayClock.cardTitle) {
            Text(DayClock.heading(name: me ? nil : who)).font(.headline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
            if !others.isEmpty { compare }
            if let line = summary {
                Text(line).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
            }
            MoreLine(text: "A 24-hour clock of this day, midnight at the top.") { showAbout = true }
                .sheet(isPresented: $showAbout) {
                    InfoSheet("About this clock") { Paragraphs(lines: DayClockSheet.about) }
                }
        }
    }

    /// "Compare with a friend": a second stored participant's newest day beside this one. Aliases only.
    @ViewBuilder
    private var compare: some View {
        let friend = others.first { $0.alias == friendAlias }
        Card("Compare with a friend") {
            Menu {
                Button("Nobody") { friendAlias = nil }
                ForEach(others, id: \.alias) { p in Button(p.label) { friendAlias = p.alias } }
            } label: {
                HStack {
                    Text(friend?.label ?? "Nobody").font(.subheadline.weight(.semibold))
                    Image(systemName: "chevron.up.chevron.down").font(.caption)
                    Spacer(minLength: 0)
                }
                .foregroundStyle(Theme.accent)
            }
            .accessibilityLabel("Compare with a friend: \(friend?.label ?? "Nobody")")
            if let friend, let last = friend.rows.last {
                let start = Calendar.current.startOfDay(for: last.start)
                let feed = feedPeople.first { $0.alias == friend.alias }
                let other = DayClock.make(rows: friend.rows, usualFromFeed: feed?.usualStates, dayStart: start, events: [], now: last.start,
                                          lows: feedPeople.filter { $0.alias != friend.alias }.compactMap(\.heartLowHour), ownLow: feed?.heartLowHour)
                HStack(alignment: .top, spacing: 12) {
                    side(clock, name: me ? "You" : who, day: day)
                    side(other, name: friend.label, day: start)
                }
                ForEach(DayClock.compareLines(DayClock.Side(name: me ? nil : who, low: clock.ownLow, usual: clock.usual),
                                              DayClock.Side(name: friend.label, low: other.ownLow, usual: other.usual)), id: \.self) { line in
                    Text(line).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                Text("Each ring is that person's usual day; the dot is their own heart-rate low. Stored participants are real hackathon participants, shown under aliases.")
                    .font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            } else {
                DayClockRing(clock: clock, center: Fmt.day(day)).frame(maxWidth: 300).frame(maxWidth: .infinity)
            }
        }
    }

    private func side(_ c: DayClock, name: String, day: Date) -> some View {
        VStack(spacing: 4) {
            Text(name).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
            DayClockRing(clock: c, center: Fmt.day(day), compact: true)
        }
        .frame(maxWidth: .infinity)
    }

    private var summary: String? {
        var parts: [String] = []
        if let s = clock.usualSleep.max(by: { $0.end - $0.start < $1.end - $1.start }) { parts.append("Usual sleep \(DayClock.words(s)).") }
        if let low = clock.ownLow { parts.append("Heart rate lowest about \(DayClock.clockTime(low)).") }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    static let about = [
        "This is a 24-hour clock of one day. Midnight is at the top, noon at the bottom, and the day runs clockwise.",
        "The thick ring is the usual state at each clock hour, in the same colours as everywhere else: Asleep, Active, Fatigued, Recovering, Rested. Hours with no data are left grey. Usual means the most common state at that hour across the recorded days: a pattern in past days, not a prediction.",
        "The thin inner arc is usual sleep: the clock hours that were asleep on at least half of the recorded days. It is a pattern in past days, not a prediction of tonight.",
        "The marks on the outer edge are calendar events for this day. The calendar is only read, never changed.",
        "The hand is the time of the newest reading (now, for a live band).",
        "Each dot is the hour one person's heart rate is lowest, from the daily rhythm fitted to their own heart rate: the dark dot is this person, the grey dots are the stored participants. The words in the middle give that time and how many of the others have a later one. They show how differently the same hours land on different bodies. They are group information from stored snapshots, shown under aliases.",
    ]
}

struct DayClockLegend: View {
    var clock: DayClock
    var live: Bool

    var body: some View {
        FlowLayout(spacing: 12, lineSpacing: 6) {
            ForEach(Array(Set(clock.states.map(\.state))).sorted { $0.label < $1.label }, id: \.self) { s in
                item("usually \(s.label)") { RoundedRectangle(cornerRadius: 2).fill(s.color).frame(width: 12, height: 10) }
            }
            if !clock.usualSleep.isEmpty { item("usual sleep") { Capsule().fill(BodyState.asleep.color).frame(width: 16, height: 4) } }
            if !clock.events.isEmpty { item("events") { Capsule().fill(Theme.accent).frame(width: 16, height: 4) } }
            if clock.now != nil { item(live ? "now" : "newest reading") { Capsule().fill(Theme.ink).frame(width: 3, height: 12) } }
            if !clock.lows.isEmpty { item("heart-rate lows") { Circle().fill(Theme.muted.opacity(0.55)).frame(width: 7, height: 7) } }
        }
        .accessibilityHidden(true)
    }

    private func item<Mark: View>(_ text: String, @ViewBuilder mark: () -> Mark) -> some View {
        HStack(spacing: 4) {
            mark()
            Text(text).font(.caption2).foregroundStyle(Theme.muted)
        }
    }
}
