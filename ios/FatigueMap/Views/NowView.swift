import SwiftUI

struct NowView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Page(title: "Now") {
            SourceBanner()
            if let snap = model.snapshot {
                content(snap)
            } else {
                switch model.loadState {
                case .failed(let message):
                    MessageCard(symbol: "exclamationmark.triangle", title: "No reading to show", message: message)
                    if model.source != .feed {
                        Button("Use the live feed") { model.source = .feed }.buttonStyle(.borderedProminent)
                    }
                    Button("Try sample data") { model.source = .sample }.buttonStyle(.bordered)
                default:
                    ProgressView("Loading…").padding(.top, 60)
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
            MessageCard(symbol: "wifi.exclamationmark", title: "Could not refresh", message: "\(message) Showing the last reading.")
        }
        stateCard(snap, now: now)
        Card("What is likely next") {
            Text(outlook.headline).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true)
            if let advice = outlook.advice {
                Label(advice, systemImage: "lightbulb").font(.subheadline).fixedSize(horizontal: false, vertical: true)
            }
            ForEach(outlook.evidence, id: \.self) { line in
                Text(line).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Text("A pattern is a count of past hours, not a prediction. The model is a published group average, not a measurement of one person.")
                .font(.caption2).foregroundStyle(.tertiary).fixedSize(horizontal: false, vertical: true)
        }
        AskEntry()
        Card("Predicted sleepiness") {
            if snap.state == .asleep {
                Text("Not scored while asleep.").font(.subheadline).foregroundStyle(.secondary)
            } else if let kss {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(Fmt.kss(kss)).font(.system(size: 40, weight: .bold, design: .rounded)).monospacedDigit()
                    Text("of 9").font(.headline).foregroundStyle(.secondary)
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("Risk \(String(format: "%.2f", ThreeProcess.fatigueRisk(kss: kss)))").font(.subheadline.weight(.semibold)).monospacedDigit()
                        Text("1.00 = the severe line").font(.caption2).foregroundStyle(.secondary)
                    }
                }
                KSSBar(kss: kss)
                Text(sleepBasisText(forecast)).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            } else {
                Text("Not known yet: the model needs one sleep to start from.").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        numbers(snap, now: now, forecast: forecast)
        activeLineCard()
        if !snap.notes.isEmpty {
            Card("Good to know") {
                ForEach(snap.notes, id: \.self) { n in
                    Text(n).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func stateCard(_ snap: MySnapshot, now: Date) -> some View {
        let age = snap.reading?.ageMinutes(at: snap.isLive ? model.now : now)
        let stale = snap.isLive && (age ?? 0) > Science.staleReadingMinutes
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 14) {
                Image(systemName: snap.state.symbol).font(.system(size: 34, weight: .semibold))
                    .frame(width: 64, height: 64)
                    .background(.white.opacity(0.22), in: Circle())
                VStack(alignment: .leading, spacing: 2) {
                    Text(snap.isLive ? "Right now" : "At the newest reading").font(.subheadline).opacity(0.9)
                    Text(snap.state.label).font(.system(size: 38, weight: .bold, design: .rounded)).minimumScaleFactor(0.6).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            Text(snap.state.meaning).font(.subheadline).fixedSize(horizontal: false, vertical: true)
            Text(basisText(snap.stateBasis, own: snap.personLabel == "You")).font(.caption).opacity(0.9).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                Image(systemName: stale ? "exclamationmark.triangle.fill" : "clock")
                Text(snap.isLive ? "Reading \(Fmt.age(minutes: age))" + (stale ? ". The band may not have synced." : "")
                                 : "Reading from \(Fmt.dayTime(snap.reading?.time ?? snap.asOf))")
            }
            .font(.footnote.weight(.medium))
        }
        .foregroundStyle(snap.state == .unknown || snap.state == .asleep ? Color.primary : Color.white)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .background(snap.state.color.gradient, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private func basisText(_ b: StateBasis, own: Bool) -> String {
        switch b {
        case .engine: return "Worked out by the Fatigue Map state engine."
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
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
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
                    .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}
