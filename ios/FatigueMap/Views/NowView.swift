import SwiftUI

struct NowView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Page(title: "Now") {
            SourceBanner()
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
        let now = model.referenceNow
        let forecast = model.forecast(at: now, stayAwakeUntil: now.addingTimeInterval(Double(OutlookBuilder.aheadHours + 1) * 3600),
                                      through: now.addingTimeInterval(24 * 3600))
        let second = snap.personLabel == "You"
        let who = second ? "You" : (snap.personLabel == "Live band" ? "The band wearer" : snap.personLabel)
        let outlook = OutlookBuilder.describe(who: who, second: second, state: snap.state, now: now, curve: forecast.curve, rows: snap.rows)
        // For a stored snapshot the engine's own value for the newest hour is shown; live, the model at this minute.
        let kss = snap.isLive ? forecast.curve.kss(at: now) : (snap.rows.last?.kss ?? forecast.curve.kss(at: now.addingTimeInterval(-1800)))

        if case .failed(let message) = model.loadState {
            MessageCard(symbol: "wifi.exclamationmark", title: "Could not refresh", message: "\(message) Showing the last reading.", tint: BodyState.recovering.color)
        }
        hero(snap, now: now, outlook: outlook)
        Card("Why") {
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
            Text(basisText(snap.stateBasis, own: second)).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            Text("A pattern is a count of past hours, not a prediction. The model is a published group average, not a measurement of one person.")
                .font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        if let rating = model.signalsFile?.selfRating {
            SelfRatingCard(rating: rating, predicted: snap.state == .asleep ? nil : kss)
        }
        BodyEntry()
        AskEntry()
        Card("Predicted sleepiness") {
            if snap.state == .asleep {
                Text("Not scored while asleep.").font(.subheadline).foregroundStyle(Theme.muted)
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
        numbers(snap, now: now, forecast: forecast)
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

    /// The top of the screen, in reading order: the state, one sentence, what to do.
    private func hero(_ snap: MySnapshot, now: Date, outlook: Outlook) -> some View {
        let age = snap.reading?.ageMinutes(at: snap.isLive ? model.now : now)
        let stale = snap.isLive && (age ?? 0) > Science.staleReadingMinutes
        let plain = snap.state == .unknown
        let shape = RoundedRectangle(cornerRadius: 20, style: .continuous)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 14) {
                Image(systemName: snap.state.symbol).font(.title.weight(.semibold))
                    .foregroundStyle(plain ? Theme.ink : Color.white)
                    .frame(width: 60, height: 60)
                    .background(snap.state.color, in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(snap.isLive ? "Right now" : "At the newest reading").font(.subheadline).foregroundStyle(Theme.muted)
                    Text(snap.state.label).font(.system(.largeTitle, design: .rounded, weight: .bold)).foregroundStyle(Theme.ink)
                        .lineLimit(2).minimumScaleFactor(0.6)
                }
                Spacer(minLength: 0)
            }
            Text(outlook.headline).font(.body.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if snap.state != .asleep {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "lightbulb.fill").foregroundStyle(Theme.accent).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("What to do").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                        Text(outlook.advice ?? "Nothing to change for the next \(Science.horizonHours) hours.")
                            .font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: stale ? "exclamationmark.triangle.fill" : "clock").accessibilityHidden(true)
                Text(snap.isLive ? "Reading \(Fmt.age(minutes: age))" + (stale ? ". The band may not have synced." : "")
                                 : "Reading from \(Fmt.dayTime(snap.reading?.time ?? snap.asOf))")
                    .fixedSize(horizontal: false, vertical: true)
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(stale ? BodyState.fatigued.color : Theme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(snap.state.color.opacity(plain ? 0.35 : 0.16), in: shape)
        .background(Theme.surface, in: shape)
        .overlay(shape.stroke(snap.state.color.opacity(0.55), lineWidth: 1.5))
        .accessibilityElement(children: .combine)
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

    private func numbers(_ snap: MySnapshot, now: Date, forecast: Forecast) -> some View {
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
                         note: effective.flatMap { e in lastSleep == nil ? nil : "\(String(format: "%.1f", e)) h counting sleep shortfall; 15.84 h is the line" })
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
