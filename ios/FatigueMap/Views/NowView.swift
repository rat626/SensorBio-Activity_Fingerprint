import SwiftUI

struct NowView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dynamicTypeSize) private var typeSize
    /// Launch argument `-openWhy YES` opens the Why sheet (for screenshots).
    @State private var showWhy = UserDefaults.standard.bool(forKey: "openWhy")

    var body: some View {
        Page(title: "Now") {
            SourceBanner()
                .toolbar { ToolbarItem(placement: .topBarTrailing) { AskEntry() } }
            if let snap = model.snapshot {
                content(snap)
            } else {
                switch model.loadState {
                case .failed(let message):
                    MessageCard(symbol: "exclamationmark.triangle.fill", title: "No reading to show", message: message, tint: BodyState.fatigued.color) {
                        HStack(spacing: 10) {
                            Button("Try again") { Task { await model.refresh() } }.buttonStyle(.borderedProminent)
                            if model.source != .feed {
                                Button("Use the live feed") { model.source = .feed }.buttonStyle(.bordered)
                            }
                        }
                        Button("Try sample data") { model.source = .sample }.font(.subheadline)
                    }
                default:
                    LoadingCard(text: "Getting the newest reading…")
                }
            }
        }
    }

    @ViewBuilder
    private func content(_ snap: MySnapshot) -> some View {
        let f = NowFacts(model: model, snap: snap)
        if case .failed(let message) = model.loadState {
            BannerLine(color: BodyState.recovering.color, text: "Could not refresh. \(message) Showing the last reading.")
        }
        hero(snap, now: f.now, outlook: f.outlook, kss: f.kss, maybeAsleep: f.possiblyAsleep, old: f.old, tired: f.tired)
            .sheet(isPresented: $showWhy) {
                InfoSheet("Why") { why(snap, f) }.environmentObject(model)
            }
        if let rating = model.signalsFile?.selfRating {
            SelfRatingCard(rating: rating, predicted: snap.state == .asleep || f.possiblyAsleep != nil || f.old != nil ? nil : f.kss)
        }
        if model.mode.tabs.contains(.calendar) { CalendarSummary() }
        BodyEntry()
        if model.mode.tabs.contains(.day) { DaySummary() }
    }

    /// Everything behind the answer: the reasons, the model's number and the readings.
    @ViewBuilder
    private func why(_ snap: MySnapshot, _ f: NowFacts) -> some View {
        let outlook = f.outlook, forecast = f.forecast, kss = f.kss
        if let maybe = f.possiblyAsleep {
            Card(maybe.label) {
                ForEach([maybe.note, maybe.rule].compactMap { $0 }, id: \.self) { text in
                    Text(text).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                Text((snap.ifAwakeLine.map { "\($0), by the heart numbers. " } ?? "") + "This reading is not counted as Recovering or Fatigued."
                     + (maybe.basis == "group" ? " " + MySnapshot.groupRangeNote : "")).font(.footnote).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        if !snap.possiblyAsleep {
        Card(f.tired == nil ? "Why \(snap.state.label)" : "Why \(TiredLead.headline.lowercased()), and why \(snap.state.label)") {
            if let tired = f.tired {
                Text(tired.sentence).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            Text(snap.state.meaning).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            ForEach(outlook.evidence, id: \.self) { line in
                Text(line).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            // Only for a state the engine decided: the phone's own rules already use the 15.84 h line.
            if snap.stateBasis == .engine, let lines = FatiguedNote.lines(state: snap.state, effectiveAwake: snap.reading?.effectiveAwake) {
                Text(lines.effective).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                if let under = lines.underLine {
                    Text(under).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
            }
            Text(basisText(snap.stateBasis, own: f.second)).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            Text("A pattern is a count of past hours, not a prediction. The model is a published group average, not a measurement of one person.")
                .font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        }
        Card("Predicted sleepiness") {
            if snap.state == .asleep {
                Text("Not scored while asleep.").font(.subheadline).foregroundStyle(Theme.muted)
            } else if f.possiblyAsleep != nil {
                Text("Not reliable for this reading.").font(.subheadline).foregroundStyle(Theme.muted)
            } else if let kss {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        kssNumber(kss)
                        Spacer()
                        riskText(kss, alignment: .trailing)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        kssNumber(kss)
                        riskText(kss, alignment: .leading)
                    }
                }
                KSSBar(kss: kss)
                Text(sleepBasisText(forecast)).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            } else {
                Text("Not known yet: the model needs one sleep to start from.").font(.subheadline).foregroundStyle(Theme.muted)
            }
        }
        if let check = model.signalsFile?.onsetCheck {
            OnsetCheckCard(check: check, invented: model.signalsFile?.invented == true)
        }
        numbers(snap, now: f.now, forecast: forecast, unreliable: f.possiblyAsleep != nil)
        activeLineCard()
        if !snap.notes.isEmpty {
            Card("Good to know") {
                ForEach(snap.notes, id: \.self) { n in
                    Text(n).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func kssNumber(_ kss: Double) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(Fmt.kss(kss)).font(.system(.largeTitle, design: .rounded, weight: .bold)).monospacedDigit()
                .foregroundStyle(kss >= Science.kssSevere ? BodyState.fatigued.color : Theme.ink)
            Text("of 9").font(.headline).foregroundStyle(Theme.muted)
        }
    }

    private func riskText(_ kss: Double, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 2) {
            Text("Risk \(String(format: "%.2f", ThreeProcess.fatigueRisk(kss: kss)))").font(.subheadline.weight(.semibold)).monospacedDigit()
            Text("1.00 = the severe line").font(.caption2).foregroundStyle(Theme.muted)
        }
    }

    /// The top of the screen, in reading order: the state, what is next, what to do.
    private func hero(_ snap: MySnapshot, now: Date, outlook: Outlook, kss: Double?, maybeAsleep: PossiblyAsleep? = nil,
                      old: (lead: String, body: String)? = nil, tired: TiredLead? = nil) -> some View {
        let shownLabel = old?.lead ?? maybeAsleep?.label ?? (tired == nil ? snap.state.label : TiredLead.headline)
        let labelFont: Font = old == nil ? .system(.largeTitle, design: .rounded, weight: .bold) : .system(.title2, design: .rounded, weight: .bold)
        // When the sleepiness verdict leads, the card takes the tired colour, not the body state's.
        let shownColor = tired != nil ? BodyState.fatigued.color : (maybeAsleep == nil ? snap.state.color : BodyState.asleep.color)
        let shownSymbol = tired != nil ? "exclamationmark.triangle.fill" : (maybeAsleep == nil ? snap.state.symbol : "moon.zzz.fill")
        let secondText = tired?.second ?? (old == nil && maybeAsleep != nil ? snap.ifAwakeLine : nil)
        let second = secondText.map { text in
            HStack(spacing: 6) {
                RoundedRectangle(cornerRadius: 3).fill((snap.bandState ?? snap.state).color).frame(width: 10, height: 10).accessibilityHidden(true)
                Text(text).font(.subheadline.weight(.medium)).foregroundStyle(Theme.muted).lineLimit(typeSize.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.7)
            }
        }
        let age = snap.reading?.ageMinutes(at: snap.isLive ? model.now : now)
        let stale = snap.isLive && (age ?? 0) > Science.staleReadingMinutes
        let plain = snap.state == .unknown && tired == nil
        let shape = RoundedRectangle(cornerRadius: 20, style: .continuous)
        return VStack(alignment: .leading, spacing: 12) {
            let reading = HStack(alignment: .firstTextBaseline, spacing: 4) {
                if stale { Image(systemName: "exclamationmark.triangle.fill").accessibilityHidden(true) }
                Text(snap.isLive ? "Reading \(Fmt.age(minutes: age))" + (stale ? ". The band may not have synced." : "")
                                 : "Reading from \(Fmt.dayTime(snap.reading?.time ?? snap.asOf))")
                    .fixedSize(horizontal: false, vertical: true)
            }
            .font(.caption.weight(.medium))
            .foregroundStyle(stale ? BodyState.fatigued.color : Theme.muted)
            let whyButton = Button { showWhy = true } label: {
                Label("Why", systemImage: "info.circle").font(.subheadline.weight(.semibold)).fixedSize()
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(Theme.surface, in: Capsule())
            }
            .buttonStyle(.plain).foregroundStyle(Theme.accent)
            .accessibilityHint("Shows the reasons and the numbers behind this")
            if typeSize.isAccessibilitySize {
                // Largest text sizes: the picture is dropped and the pieces stack so nothing is squeezed.
                VStack(alignment: .leading, spacing: 4) {
                    reading
                    Text(shownLabel).font(labelFont).foregroundStyle(Theme.ink)
                        .lineLimit(2).minimumScaleFactor(0.6)
                    second
                    whyButton
                }
            } else {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: shownSymbol).font(.title2.weight(.semibold))
                        .foregroundStyle(plain && maybeAsleep == nil ? Theme.ink : Color.white)
                        .frame(width: 52, height: 52)
                        .background(shownColor, in: Circle())
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 0) {
                        reading
                        Text(shownLabel).font(labelFont).foregroundStyle(Theme.ink)
                            .lineLimit(old == nil ? 1 : 2).minimumScaleFactor(0.5)
                        second
                    }
                    Spacer(minLength: 0)
                    whyButton
                }
            }
            if let old {
                // An old reading: the body state then, and nothing about now. No advice and no number.
                Text(old.body).font(.body.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            } else if let maybeAsleep {
                // The engine's own note. No sentence or number about sleepiness is claimed for this reading.
                if let note = maybeAsleep.note {
                    Text(note).font(.body.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                HStack(alignment: .center, spacing: 10) {
                    Text("Predicted sleepiness").font(.caption).foregroundStyle(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
                    Capsule().fill(Theme.track).frame(height: 8)
                    Text("not reliable for this reading").font(.caption.weight(.medium)).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Predicted sleepiness is not reliable for this reading.")
            } else {
            Text(tired?.sentence ?? outlook.headline).font(.body.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if snap.state != .asleep {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: "lightbulb.fill").font(.footnote).foregroundStyle(Theme.accent).accessibilityHidden(true)
                    Text(outlook.advice ?? "Nothing to change for the next \(Science.horizonHours) hours.")
                        .font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("What to do: " + (outlook.advice ?? "Nothing to change for the next \(Science.horizonHours) hours."))
                if let kss {
                    HStack(alignment: .center, spacing: 10) {
                        if !typeSize.isAccessibilitySize {
                            Text("Predicted sleepiness").font(.caption).foregroundStyle(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
                        }
                        MiniKSSBar(kss: kss)
                        Text("\(Fmt.kss(kss)) of 9").font(.subheadline.weight(.bold)).monospacedDigit().fixedSize()
                            .foregroundStyle(kss >= Science.kssSevere ? BodyState.fatigued.color : Theme.ink)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Predicted sleepiness \(Fmt.kss(kss)) of 9. 7 or more is severe.")
                }
            }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(shownColor.opacity(plain ? 0.35 : 0.16), in: shape)
        .background(Theme.surface, in: shape)
        .overlay(shape.stroke(shownColor.opacity(0.55), lineWidth: 1.5))
    }

    private func basisText(_ b: StateBasis, own: Bool) -> String {
        switch b {
        case .engine: return "Worked out by the Vigil state engine."
        case .rules: return "Worked out on this phone from the published rules, against \(own ? "your" : "the wearer's") own averages."
        case .sleepOnly: return "From movement and sleep timing only: there is not enough history yet for \(own ? "your" : "the wearer's") own averages."
        case .asleep: return "The band recorded sleep."
        }
    }

    private func sleepBasisText(_ f: Forecast) -> String {
        switch f.basis {
        case .recorded(let s):
            return "Three-process model of alertness, run on recorded sleep (last sleep \(Fmt.time(s.start)) to \(Fmt.time(s.end)))."
        case .wakeTimeOnly(let wake):
            return "Three-process model of alertness. The feed gave the wake time (\(Fmt.time(wake))) but not the sleep before it, so a usual night of \(Fmt.hours(f.habits.hours)) is assumed."
        case .assumed:
            return "Three-process model of alertness. No recent sleep was recorded, so this assumes the usual sleep times in Settings (\(Fmt.clock(f.habits.bedHour)) to \(Fmt.clock(f.habits.wakeHour))). Treat it as a rough guide."
        }
    }

    private func numbers(_ snap: MySnapshot, now: Date, forecast: Forecast, unreliable: Bool = false) -> some View {
        let r = snap.reading
        let lastSleep: SleepEpisode? = { if case .recorded(let s) = forecast.basis { return s } else { return nil } }()
        let awake: Double? = lastSleep.map { max(0, now.timeIntervalSince($0.end) / 3600) } ?? r?.hoursAwake
        let effective = StateRules.effectiveAwake(hoursAwake: awake, sleepHours: lastSleep?.hours, sleepNeed: model.sleepNeed)
        let hrvAge = r?.rmssdTime.map { max(0, (snap.isLive ? model.now : now).timeIntervalSince($0) / 60) }
        return Card("The numbers behind it") {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .top), count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 10) {
                StatTile(label: "Heart rate", value: r?.hr.map { String(format: "%.0f", $0) } ?? "Not known", unit: r?.hr == nil ? "" : "bpm")
                StatTile(label: "HRV (rMSSD)", value: r?.rmssd.map { String(format: "%.0f", $0) } ?? "Not known", unit: r?.rmssd == nil ? "" : "ms",
                         note: (hrvAge ?? 0) > 15 ? "measured \(Fmt.age(minutes: hrvAge).replacingOccurrences(of: " old", with: " ago"))" : nil)
                StatTile(label: "Steps, last hour", value: r?.steps.map { String(format: "%.0f", $0) } ?? "Not known")
                StatTile(label: "Hours awake", value: awake.map { String(format: "%.1f", $0) } ?? "Not known", unit: awake == nil ? "" : "h",
                         note: unreliable ? "not reliable for this reading"
                             : effective.flatMap { e in lastSleep == nil ? nil : "\(String(format: "%.1f", e)) h counting sleep shortfall; 15.84 h is the line" },
                         dim: unreliable)
                StatTile(label: "Last sleep", value: lastSleep.map { Fmt.hours(($0.hours * 4).rounded() / 4) } ?? "Not known",
                         note: lastSleep.map { "\(Fmt.time($0.start)) to \(Fmt.time($0.end))" })
                StatTile(label: "Sleep need", value: String(format: "%.2f", model.sleepNeed), unit: "h",
                         note: lastSleep.map { s in
                             let short = max(0, model.sleepNeed - s.hours)
                             return short > 0.05 ? "\(Fmt.hours((short * 4).rounded() / 4)) short last night" : "met last night"
                         })
            }
        }
    }

    @ViewBuilder
    private func activeLineCard() -> some View {
        if let line = model.activeLine(age: model.age) {
            Card("Active by heart rate") {
                Text("\(String(format: "%.0f", line.bpm)) bpm or more").font(.title3.weight(.semibold)).monospacedDigit()
                Text("For age \(model.age): 40% of the way from \(line.own ? "your" : "the group's") resting heart rate (\(String(format: "%.0f", line.resting)) bpm) to a maximum of \(String(format: "%.1f", Science.hrMax(age: model.age))) bpm. Change your age in Settings.")
                    .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// What the Now screen and its Why sheet both work from.
struct NowFacts {
    var now: Date
    var forecast: Forecast
    var second: Bool
    var outlook: Outlook
    var kss: Double?
    /// Set when this live reading meets the engine's "Possibly asleep" rule.
    var possiblyAsleep: PossiblyAsleep?
    /// Set when the reading is more than 90 minutes old: what the card leads with, and the body state then.
    var old: (lead: String, body: String)?
    /// Set when predicted sleepiness is 7 of 9 or more for a fresh reading that is not Asleep or Fatigued:
    /// the sleepiness verdict leads the card and the body state comes second.
    var tired: TiredLead?

    @MainActor
    init(model: AppModel, snap: MySnapshot) {
        now = model.referenceNow
        forecast = model.forecast(at: now, stayAwakeUntil: now.addingTimeInterval(Double(OutlookBuilder.aheadHours + 1) * 3600),
                                  through: now.addingTimeInterval(24 * 3600))
        second = snap.personLabel == "You"
        let who = second ? "You" : (snap.personLabel == "Live band" ? "The band wearer" : snap.personLabel)
        outlook = OutlookBuilder.describe(who: who, second: second, state: snap.state, now: now, curve: forecast.curve, rows: snap.rows)
        // For a stored snapshot the engine's own value for the newest hour is shown; live, the model at this minute.
        kss = snap.isLive ? forecast.curve.kss(at: now) : (snap.rows.last?.kss ?? forecast.curve.kss(at: now.addingTimeInterval(-1800)))
        // Launch argument `-possiblyAsleepDemo YES`, sample data only: show the state for a screenshot.
        let demo = model.source == .sample && UserDefaults.standard.bool(forKey: "possiblyAsleepDemo")
        if demo || snap.possiblyAsleep {
            // The website's label and note when it sent them, with the rule's own text from signals.json.
            let file = model.signalsFile?.possiblyAsleep
            possiblyAsleep = snap.asleepWords ?? file
            if possiblyAsleep?.rule == nil { possiblyAsleep?.rule = file?.rule }
        }
        let then = snap.isLive ? snap.reading.flatMap { forecast.curve.kss(at: $0.time) } : snap.rows.last?.kss
        old = snap.oldReading(now: snap.isLive ? model.now : now, kss: then)
        if old == nil, possiblyAsleep == nil {
            tired = TiredLead.make(state: snap.state, kss: kss, hoursAwake: snap.reading?.hoursAwake ?? snap.rows.last?.hoursAwake)
            // Launch argument `-likelyTiredDemo YES`, sample data only: show the lead for a screenshot with an invented 7.4 after 18 hours.
            if tired == nil, model.source == .sample, UserDefaults.standard.bool(forKey: "likelyTiredDemo"), snap.state != .asleep, snap.state != .fatigued {
                kss = 7.4
                tired = TiredLead.make(state: snap.state, kss: 7.4, hoursAwake: 18)
            }
        }
    }
}

/// The 1 to 9 scale as one thin bar with the severe line at 7, for a single row.
struct MiniKSSBar: View {
    var kss: Double
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let x = { (k: Double) in w * (k - 1) / 8 }
            ZStack(alignment: .leading) {
                Capsule().fill(Theme.track)
                Capsule().fill(kss >= Science.kssSevere ? BodyState.fatigued.color : Theme.accent)
                    .frame(width: max(6, x(min(9, max(1, kss)))))
                Rectangle().fill(Theme.ink).frame(width: 2, height: 12).offset(x: x(Science.kssSevere) - 1)
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: 8)
    }
}

/// Today's and tomorrow's events in one line. Tapping opens the Calendar tab.
struct CalendarSummary: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore

    var body: some View {
        let usingSample = model.source == .sample && (calendar.access != .granted || calendar.events.isEmpty)
        let events: [CalEvent]? = usingSample ? CalendarStore.sampleEvents(day: model.now) : (calendar.access == .granted ? calendar.events : nil)
        Button { model.tab = .calendar } label: {
            if let events {
                let f = model.calendarForecasts()
                let today = Calendar.current.startOfDay(for: model.now)
                let all = CalendarAdvisor.advise(events: events, dayStart: today, forecast: f.today, now: model.now, dayName: "today")
                    + CalendarAdvisor.advise(events: events, dayStart: today.addingTimeInterval(24 * 3600), forecast: f.tomorrow, now: model.now, dayName: "tomorrow")
                let flagged = all.filter { $0.status == .highRisk }
                SummaryRow(symbol: "calendar", title: "Calendar",
                           line: flagged.first.map { "\($0.event.title), \(CalendarAdvisor.range($0.event.start, $0.event.end))" }
                               ?? (all.isEmpty ? "No timed events today or tomorrow." : "\(all.count) \(all.count == 1 ? "event" : "events") today and tomorrow."),
                           tint: flagged.isEmpty ? Theme.accent : BodyState.fatigued.color) {
                    if !flagged.isEmpty { Chip(text: "\(flagged.count) high risk", color: BodyState.fatigued.color, filled: true) }
                    else if !all.isEmpty { Chip(text: "Clear", color: BodyState.rested.color) }
                }
            } else {
                SummaryRow(symbol: "calendar", title: "Calendar",
                           line: calendar.access == .denied ? "Calendar access is off." : "Check your events against predicted sleepiness.")
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the Calendar tab")
        .task(id: model.now.hourStart) { calendar.load(from: Calendar.current.startOfDay(for: model.now)) }
    }
}

/// Today's predicted sleepiness as a small line. Tapping opens My day.
struct DaySummary: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        let ref = model.referenceNow
        let dayStart = Calendar.current.startOfDay(for: ref)
        let points = model.dayForecast().curve.points(from: dayStart, to: dayStart.addingTimeInterval(24 * 3600 + 1), step: 1800)
        let awake = points.filter { !$0.asleep && $0.kss != nil }
        let peak = awake.max { ($0.kss ?? 0) < ($1.kss ?? 0) }
        Button { model.tab = .day } label: {
            SummaryRow(symbol: "chart.xyaxis.line", title: "My day",
                       line: peak.flatMap { p in p.kss.map { "Highest \(Fmt.kss($0)) of 9 at about \(Fmt.hour(p.date.hourStart))." } } ?? "No predicted sleepiness for today yet.") {
                // A small copy of the 24-hour clock from My day: usual states, usual sleep and the hand.
                if let snap = model.snapshot {
                    DayClockRing(clock: DayClock.thumbnail(rows: snap.rows, usualFromFeed: model.feedPeople.first { $0.alias == model.followedAlias }?.usualStates,
                                                           dayStart: dayStart, now: ref), center: "", compact: true)
                        .frame(width: 46, height: 46)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens My day")
    }
}

/// Predicted sleepiness across one day with no axes: the line, the severe line at 7 and a dot for now.
struct Sparkline: View {
    var points: [SleepinessCurve.Point]
    var dayStart: Date
    var now: Date

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width, h = geo.size.height
            let x = { (d: Date) in w * d.timeIntervalSince(dayStart) / (24 * 3600) }
            let y = { (k: Double) in h * (1 - (min(9, max(1, k)) - 1) / 8) }
            ZStack(alignment: .topLeading) {
                Path { p in p.move(to: CGPoint(x: 0, y: y(Science.kssSevere))); p.addLine(to: CGPoint(x: w, y: y(Science.kssSevere))) }
                    .stroke(BodyState.fatigued.color.opacity(0.7), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
                Path { p in
                    var pen = false
                    for pt in points {
                        guard !pt.asleep, let k = pt.kss else { pen = false; continue }
                        let c = CGPoint(x: x(pt.date), y: y(k))
                        if pen { p.addLine(to: c) } else { p.move(to: c); pen = true }
                    }
                }
                .stroke(Theme.accent, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                if now >= dayStart, now < dayStart.addingTimeInterval(24 * 3600) {
                    Rectangle().fill(Theme.ink.opacity(0.5)).frame(width: 1, height: h).offset(x: x(now))
                }
            }
        }
        .accessibilityHidden(true)
    }
}
