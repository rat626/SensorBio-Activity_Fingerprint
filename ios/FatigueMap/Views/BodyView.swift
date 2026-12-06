import SwiftUI

extension SignalStatus {
    /// A flag is amber, not red: it is something worth checking, not an alarm.
    var tint: Color {
        switch self {
        case .flag: return BodyState.recovering.color
        case .clear: return BodyState.rested.color
        case .collecting: return Theme.accent
        case .unavailable: return Theme.muted
        }
    }
}

/// The card on the Now screen that leads to the Body screen. Personal screens only: this is
/// health data about one person, so it is never shown on the team screens.
struct BodyEntry: View {
    @EnvironmentObject private var model: AppModel
    @State private var open = UserDefaults.standard.bool(forKey: "openBody")

    var body: some View {
        Group {
            switch model.bodyContent {
            case .ready(let file, let person):
                let cards = SignalCard.cards(for: person, in: file, alias: model.followedAlias, dismissals: model.dismissals)
                Button { open = true } label: {
                    Card("Body signals and your patterns") {
                        HStack(alignment: .top, spacing: 12) {
                            VStack(alignment: .leading, spacing: 6) {
                                if !cards.isEmpty {
                                    Text(SignalCard.summary(cards)).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                                        .fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
                                }
                                if let headline = person.patterns?.headline {
                                    Text(headline).font(.footnote).foregroundStyle(Theme.muted)
                                        .fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
                                }
                                Text("Signals worth checking, from your own numbers.").font(.caption2).foregroundStyle(Theme.muted)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.muted)
                        }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens body signals and your patterns")
            case .loading:
                EmptyView()
            case .unsupportedSource:
                Card("Body signals and your patterns") { quiet(BodyContent.unsupportedText) }
            case .liveWearer:
                Card("Body signals and your patterns") {
                    quiet(BodyContent.liveWearerText)
                    Button("Look at a stored participant instead") { open = true }.font(.subheadline.weight(.medium))
                }
            case .notAvailable, .noPerson:
                Card("Body signals and your patterns") {
                    quiet("Not available yet for \(model.snapshot?.personLabel ?? "this person"). Nothing is wrong: the Vigil engine has not published them here yet.")
                }
            }
        }
        .navigationDestination(isPresented: $open) { BodyView() }
    }

    private func quiet(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "hourglass").foregroundStyle(Theme.muted).accessibilityHidden(true)
            Text(text).font(.subheadline).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// "Body signals" and "Your patterns" for the person the personal screens follow. The
/// engine decides every card and writes every sentence; this screen only lays them out.
struct BodyView: View {
    @EnvironmentObject private var model: AppModel
    /// A stored participant picked to look at while the Now screen follows the live wearer.
    @State private var pickedAlias: String? = UserDefaults.standard.string(forKey: "bodyAlias")

    var body: some View {
        ScrollViewReader { proxy in
        ScrollView {
            VStack(spacing: 14) {
                switch model.bodyContent {
                case .ready(let file, let person):
                    ready(file, person, alias: model.followedAlias, label: model.snapshot?.personLabel ?? "This person", stoodIn: false)
                case .liveWearer(let file):
                    MessageCard(symbol: "dot.radiowaves.left.and.right", title: "Not available for the live wearer yet", message: BodyContent.liveWearerText) {
                        Picker("Look at a stored participant instead", selection: $pickedAlias) {
                            Text("Choose a participant").tag(String?.none)
                            ForEach(file.people.keys.sorted(), id: \.self) { alias in
                                Text(model.label(forAlias: alias)).tag(String?.some(alias))
                            }
                        }
                        .pickerStyle(.menu)
                        .tint(Theme.accent)
                    }
                    if let alias = pickedAlias, let person = file.people[alias] {
                        ready(file, person, alias: alias, label: model.label(forAlias: alias), stoodIn: true)
                    } else {
                        notice(file)
                    }
                case .loading:
                    LoadingCard(text: "Getting body signals…")
                case .unsupportedSource:
                    MessageCard(symbol: "hourglass", title: "Not available for this source yet", message: BodyContent.unsupportedText)
                case .notAvailable:
                    MessageCard(symbol: "hourglass", title: "Not available yet",
                                message: "The Vigil website has not published body signals yet. Nothing is wrong. Pull down to check again.")
                case .noPerson(let file):
                    MessageCard(symbol: "hourglass", title: "Not available yet",
                                message: "There are no body signals for \(model.snapshot?.personLabel ?? "this person") yet. Nothing is wrong: the Vigil engine works them out from stored nights, and this person is not in its newest file.")
                    notice(file)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .background(Theme.bg)
        // Launch argument `-bodyScroll "Your patterns"` opens the screen at that section (for screenshots).
        .task {
            guard let target = UserDefaults.standard.string(forKey: "bodyScroll") else { return }
            try? await Task.sleep(nanoseconds: 600_000_000)
            proxy.scrollTo(target, anchor: .top)
        }
        }
        .navigationTitle("Body")
        .navigationBarTitleDisplayMode(.large)
        .refreshable { await model.refresh() }
    }

    @ViewBuilder
    private func ready(_ file: SignalsFile, _ person: SignalsPerson, alias: String?, label: String, stoodIn: Bool) -> some View {
        let cards = SignalCard.cards(for: person, in: file, alias: alias, dismissals: model.dismissals)
        BannerLine(color: file.invented ? Theme.accent : BodyState.recovering.color,
                   text: file.invented ? "Sample signals. Invented numbers, not a real person."
                                       : "\(label), from the Vigil website's stored snapshot\(file.asOf.map { " of \(Fmt.dayTime($0))" } ?? ""). \(stoodIn ? "This is not the live band wearer." : "Not live.")")
        notice(file)

        sectionTitle("Body signals")
        if cards.isEmpty {
            MessageCard(symbol: "hourglass", title: "Not available yet", message: "No signals have been worked out for this person yet.")
        }
        ForEach(cards) { card in
            SignalCardView(card: card) { dismissed in
                if let alias, let key = card.flagKey { model.setDismissed(dismissed, alias: alias, flagKey: key) }
            }
            .id(card.id)   // `-bodyScroll rest_hr_high` opens the screen at that card
        }

        sectionTitle("Your patterns")
        if let patterns = person.patterns {
            PatternsCard(patterns: patterns, method: file.patternMethod)
        } else {
            MessageCard(symbol: "hourglass", title: "Still collecting", message: "No normal ranges have been learned for this person yet.")
        }

        if !file.notAvailable.isEmpty {
            sectionTitle("What we cannot check")
            Card {
                ForEach(Array(file.notAvailable.enumerated()), id: \.element.id) { index, item in
                    if index > 0 { Divider().overlay(Theme.line) }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.signal).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                        if let reason = item.reason {
                            Text(reason).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    /// The engine's disclaimer and its urgent line, always shown.
    @ViewBuilder
    private func notice(_ file: SignalsFile) -> some View {
        if file.disclaimer != nil || file.urgent != nil {
            VStack(alignment: .leading, spacing: 8) {
                if let disclaimer = file.disclaimer {
                    Text(disclaimer).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                if let urgent = file.urgent {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "cross.case.fill").foregroundStyle(BodyState.fatigued.color).accessibilityHidden(true)
                        Text(urgent).font(.footnote.weight(.semibold)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
            .background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
        }
    }

    private func sectionTitle(_ text: String) -> some View {
        Text(text).font(.title3.weight(.bold)).foregroundStyle(Theme.ink)
            .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 6).padding(.horizontal, 4)
            .accessibilityAddTraits(.isHeader)
            .id(text)
    }
}

private struct SignalCardView: View {
    var card: SignalCard
    /// Called with true to dismiss the flag and false to undo.
    var setDismissed: (Bool) -> Void = { _ in }
    @State private var showWhy = false
    /// Launch argument `-bodyHours YES` opens "Hours we checked" (for screenshots).
    @State private var showHours = UserDefaults.standard.bool(forKey: "bodyHours")

    var body: some View {
        Card {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: card.dismissed ? "checkmark.circle" : card.status.symbol).accessibilityHidden(true)
                Text(card.dismissed ? "Dismissed" : card.status.label)
            }
            .font(.caption.weight(.semibold))
            .foregroundStyle(card.status == .unavailable || card.dismissed ? Theme.muted : Theme.ink)
            .padding(.horizontal, 10).padding(.vertical, 5)
            .background((card.dismissed ? Theme.muted : card.status.tint).opacity(0.2), in: Capsule())

            Text(card.title).font(.headline).foregroundStyle(card.status == .unavailable ? Theme.muted : Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let headline = card.headline {
                Text(headline).font(.subheadline).foregroundStyle(card.status == .unavailable ? Theme.muted : Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let share = card.progressShare, let progress = card.progress {
                ProgressView(value: share).tint(Theme.accent).accessibilityLabel("Collected \(progress)")
            }
            if let detail = card.detail {
                Text(detail).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            if let context = card.context {
                Text(context).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            if card.dismissed {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(card.dismissedText ?? "Dismissed by you.").font(.footnote).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
                    Button("Undo") { setDismissed(false) }.font(.footnote.weight(.semibold)).tint(Theme.accent)
                }
            } else if let label = card.dismissLabel {
                Button(label) { setDismissed(true) }
                    .buttonStyle(.bordered).tint(Theme.accent).font(.subheadline.weight(.medium))
                    .accessibilityHint("Dismisses this card on this phone")
            }
            if !card.hoursChecked.isEmpty {
                DisclosureGroup("Hours we checked (\(card.hoursChecked.count))", isExpanded: $showHours) {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(card.hoursChecked) { hour in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(SignalFmt.hourChecked(hour)).font(.footnote.weight(.semibold)).foregroundStyle(Theme.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                                if let reason = hour.reason {
                                    Text(reason).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 8)
                }
                .font(.subheadline.weight(.medium))
                .tint(Theme.accent)
            }
            if card.mayMean != nil || card.whatToDo != nil {
                VStack(alignment: .leading, spacing: 8) {
                    if let mayMean = card.mayMean { labelled("What it may mean", mayMean) }
                    if let whatToDo = card.whatToDo { labelled("What to do", whatToDo) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Theme.soft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            if let rule = card.rule {
                DisclosureGroup("Why", isExpanded: $showWhy) {
                    VStack(alignment: .leading, spacing: 8) {
                        if let text = rule.rule { labelled("The rule", text) }
                        if let text = rule.needs { labelled("What it needs", text) }
                        if let text = rule.evidence { labelled("Evidence", text) }
                        if let source = rule.source {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Source").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                                if let link = rule.sourceURL.flatMap(URL.init(string:)), link.scheme == "https" {
                                    Link(destination: link) {
                                        Text(source).font(.footnote).underline().multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                    }
                                } else {
                                    Text(source).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                        if !rule.ourChoices.isEmpty {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Our own choices").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                                ForEach(rule.ourChoices, id: \.self) { choice in
                                    Text("• \(choice)").font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 8)
                }
                .font(.subheadline.weight(.medium))
                .tint(Theme.accent)
            }
        }
    }

    private func labelled(_ head: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(head).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
            Text(text).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct PatternsCard: View {
    var patterns: PersonPatterns
    var method: PatternMethod?

    var body: some View {
        Card {
            if let headline = patterns.headline {
                Text(headline).font(.headline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            if let latest = patterns.latestText {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "waveform.path.ecg").foregroundStyle(Theme.accent).accessibilityHidden(true)
                    Text(latest).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Theme.soft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            ForEach(patterns.states) { state in
                Divider().overlay(Theme.line)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        RoundedRectangle(cornerRadius: 3).fill(BodyState(rawValue: state.state)?.color ?? Theme.track).frame(width: 12, height: 12)
                        Text(state.label ?? state.state.capitalized).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if state.ready, state.hr != nil || state.rmssd != nil {
                        if let hr = SignalFmt.range(state.hr, unit: "bpm") { line("Heart rate", hr) }
                        if let hrv = SignalFmt.range(state.rmssd, unit: "ms") { line("HRV (rMSSD)", hrv) }
                    } else {
                        Text(SignalFmt.collecting(state)).font(.footnote).foregroundStyle(Theme.muted)
                        if let hours = state.hours, let need = state.need, need > 0 {
                            ProgressView(value: min(1, max(0, hours / need))).tint(Theme.accent).accessibilityHidden(true)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
            if method?.range != nil || method?.check != nil || method?.byConstruction != nil {
                Divider().overlay(Theme.line)
                VStack(alignment: .leading, spacing: 6) {
                    // "Consistency": the check shows how steady a range is. Nobody recorded what
                    // state a person was really in, so it is never called accuracy.
                    Text("How consistent these ranges are").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                    ForEach([method?.range, method?.check, method?.byConstruction].compactMap { $0 }, id: \.self) { text in
                        Text(text).font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }

    private func line(_ head: String, _ value: String) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline) {
                Text(head).foregroundStyle(Theme.muted)
                Spacer(minLength: 8)
                Text(value).foregroundStyle(Theme.ink).monospacedDigit()
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(head).foregroundStyle(Theme.muted)
                Text(value).foregroundStyle(Theme.ink).monospacedDigit().fixedSize(horizontal: false, vertical: true)
            }
        }
        .font(.footnote)
    }
}
