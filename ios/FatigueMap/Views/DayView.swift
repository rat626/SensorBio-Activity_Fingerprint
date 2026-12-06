import Charts
import SwiftUI

/// Predicted sleepiness across one day, with the day's states and calendar events.
struct DayView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore
    /// Days back from the reference day.
    @State private var daysBack = 0

    var body: some View {
        Page(title: "My day") {
            SourceBanner()
            if let snap = model.snapshot {
                content(snap)
            } else if case .failed(let message) = model.loadState {
                MessageCard(symbol: "exclamationmark.triangle", title: "Nothing to chart", message: message)
            } else {
                ProgressView("Loading…").padding(.top, 60)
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

        HStack {
            Button { daysBack += 1 } label: { Image(systemName: "chevron.left") }
                .disabled(daysBack >= 4 || (snap.rows.first.map { $0.start >= dayStart } ?? true))
            Spacer()
            VStack(spacing: 2) {
                Text(Fmt.day(dayStart)).font(.headline)
                Text(isRefDay ? (snap.isLive ? "Today" : "The snapshot's newest day") : "Earlier").font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Button { daysBack -= 1 } label: { Image(systemName: "chevron.right") }.disabled(daysBack == 0)
        }
        .padding(.horizontal, 8)

        Card("Predicted sleepiness") {
            if points.filter({ !$0.asleep }).isEmpty {
                Text("The model has no value for this day: it needs a sleep before it to start from.")
                    .font(.subheadline).foregroundStyle(.secondary)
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
                            .foregroundStyle(Color.purple.opacity(0.75))
                            .cornerRadius(2)
                    }
                    RuleMark(y: .value("Severe", Science.kssSevere))
                        .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
                        .foregroundStyle(BodyState.fatigued.color)
                        .annotation(position: .top, alignment: .leading) {
                            Text("7: severe sleepiness").font(.caption2.weight(.semibold)).foregroundStyle(BodyState.fatigued.color)
                        }
                    ForEach(segments) { seg in
                        ForEach(seg.points, id: \.date) { p in
                            LineMark(x: .value("Time", p.date), y: .value("Predicted sleepiness", p.kss ?? 1), series: .value("Part", seg.id))
                                .interpolationMethod(.monotone)
                                .lineStyle(StrokeStyle(lineWidth: 2.5, dash: seg.projected ? [4, 4] : []))
                                .foregroundStyle(seg.projected ? Color.accentColor.opacity(0.75) : Color.accentColor)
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
                .chartYAxis { AxisMarks(position: .leading, values: [1, 3, 5, 7, 9]) }
                .chartXAxis {
                    AxisMarks(values: .stride(by: .hour, count: 6)) { _ in
                        AxisGridLine()
                        AxisValueLabel(format: .dateTime.hour())
                    }
                }
                .frame(height: 230)
                .accessibilityLabel("Predicted sleepiness through the day on the Karolinska scale, 1 to 9")

                HStack(spacing: 12) {
                    legendLine("recorded", dashed: false)
                    legendLine("if you stay awake", dashed: true)
                    legendBox("sleep", BodyState.asleep.color.opacity(0.4))
                    if !events.isEmpty { legendBox("events", .purple.opacity(0.75)) }
                }
                if let peak, let k = peak.kss {
                    Text(summary(peak: peak, k: k, firstSevere: isRefDay ? firstSevere : nil))
                        .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
        }

        Card("States through the day") {
            StateStrip(dayStart: dayStart, rows: rows)
            StateLegend(states: BodyState.waking + [.asleep] + (rows.contains { $0.state == .unknown } ? [.unknown] : []))
            if rows.isEmpty {
                Text(snap.personLabel == "Live band"
                     ? "The live feed sends only the newest reading, so past hours fill in while the app is open."
                     : "No hours recorded on this day.")
                    .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }

        if !events.isEmpty {
            Card("Events on this day") {
                ForEach(events) { e in
                    let k = forecast.curve.peakKSS(from: e.start, to: e.end)
                    HStack {
                        VStack(alignment: .leading) {
                            Text(e.title).font(.subheadline.weight(.medium))
                            Text(CalendarAdvisor.range(e.start, e.end)).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if let k {
                            Text(Fmt.kss(k)).font(.subheadline.weight(.semibold)).monospacedDigit()
                                .foregroundStyle(k >= Science.kssSevere ? BodyState.fatigued.color : .primary)
                        } else {
                            Text("sleep hours").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                Text("The number is the highest predicted sleepiness during the event, of 9.").font(.caption2).foregroundStyle(.tertiary)
            }
        }

        Text("Predicted sleepiness is the three-process model of alertness (Åkerstedt, Folkard and Portin 2004; settings from Ingre et al. 2014), a published group average run on \(basisWords(forecast)). It is not a measurement of you.")
            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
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
                .overlay(Line().stroke(Color.accentColor, style: StrokeStyle(lineWidth: 2.5, dash: dashed ? [4, 3] : [])))
            Text(text).font(.caption2).foregroundStyle(.secondary)
        }
    }

    private func legendBox(_ text: String, _ color: Color) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 10, height: 10)
            Text(text).font(.caption2).foregroundStyle(.secondary)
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
                        .fill(state?.color ?? Color(.systemGray5))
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
                Text(t).font(.caption2).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}
