import SwiftUI

/// Wording and limits follow the website's age field (web/lib/age.ts, web/components/AgeField.tsx).
enum AgeRule {
    static let minAge = 18
    static let maxAge = 100
    /// Oldest person measured in the laboratory part of Tanaka 2001.
    static let studyMaxAge = 81
    /// bpm the Active heart-rate line drops for each year of age: 0.40 x 0.7.
    static let linePerYear = Science.moderateHeartRateReserve * Science.hrMaxPerYear
}

/// The age control with the resulting Active heart-rate line, updated as the age changes.
struct AgeControl: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Stepper(value: Binding(get: { model.age }, set: { model.age = $0; model.ageConfirmed = true }),
                    in: AgeRule.minAge...AgeRule.maxAge) {
                HStack {
                    Text("Your age")
                    Spacer()
                    Text("\(model.age)").font(.title3.weight(.semibold)).monospacedDigit()
                }
            }
            Text(model.ageConfirmed
                 ? "Age \(model.age) is in use, kept on this phone only. It changes one rule: the heart rate at which an hour counts as Active without steps."
                 : "No age given, so \(Science.assumedAge) is assumed. Age changes one rule: the heart rate at which an hour counts as Active without steps.")
                .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)

            VStack(alignment: .leading, spacing: 4) {
                Text("Your Active heart-rate line").font(.caption).foregroundStyle(.secondary)
                if let line = model.activeLine(age: model.age) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(String(format: "%.0f", line.bpm)).font(.system(size: 34, weight: .bold, design: .rounded)).monospacedDigit()
                            .contentTransition(.numericText())
                        Text("bpm or more").font(.subheadline).foregroundStyle(.secondary)
                    }
                    Text("\(String(format: "%.0f", line.resting)) + 0.40 × (\(String(format: "%.1f", Science.hrMax(age: model.age))) − \(String(format: "%.0f", line.resting))), using \(line.own ? "your resting heart rate from sleep" : "the group's resting heart rate, because yours is not known yet").")
                        .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("Maximum heart rate \(String(format: "%.1f", Science.hrMax(age: model.age))) bpm")
                        .font(.title3.weight(.semibold)).monospacedDigit()
                    Text("The line itself needs a resting heart rate, taken from sleep. None is available from this data source yet.")
                        .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(BodyState.active.color.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .animation(.snappy, value: model.age)

            if model.age > AgeRule.studyMaxAge {
                Text("The formula behind this was measured on healthy adults aged 18 to \(AgeRule.studyMaxAge), so past that age it is an extension.")
                    .font(.footnote).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

struct AgeExplainer: View {
    @EnvironmentObject private var model: AppModel
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            item("Changes", "An hour is Active without steps when its average heart rate reaches 40% of the way from resting to maximum heart rate (ACSM position stand, Garber 2011). Maximum heart rate is taken as 208 − 0.7 × age (Tanaka 2001, healthy adults aged 18 to \(AgeRule.studyMaxAge)). So each ten years of age lowers that line by about \(Int((AgeRule.linePerYear * 10).rounded())) bpm. A few hours near the line can move between Active and another state; most hours do not change.")
            item("Does not change", "Predicted sleepiness, the HRV and heart rate test behind Recovering and Fatigued, time awake, missed sleep and the body clock. None of the published rules behind them takes age, and no age adjustment has been added without a source.")
            item("Where it applies", "Your own hours from your Sensor Bio account, the live band reading, the person you view from the public snapshot, and Sample data.\(model.mode.hasTeam ? " The team board keeps the assumed age of \(Science.assumedAge)." : "")")
            item("Limits", "The formula gives the average maximum for an age. Its authors note it may not precisely predict one person's true maximum, so treat the line as an estimate.")
        }
    }

    private func item(_ head: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(head).font(.footnote.weight(.semibold))
            Text(text).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// One choice of how the app is used, as a tappable row.
struct ModeRow: View {
    var mode: AppMode
    var selected: Bool
    var action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                // At the largest text sizes the picture is dropped so the words get the width.
                if !typeSize.isAccessibilitySize {
                Image(systemName: mode.symbol).font(.body.weight(.semibold))
                    .foregroundStyle(selected ? Color.white : Theme.accent)
                    .frame(width: 36, height: 36)
                    .background(selected ? Theme.accent : Theme.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(mode.title).font(.headline).foregroundStyle(Theme.ink)
                    Text(mode.detail).font(.subheadline).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.title3).foregroundStyle(selected ? Theme.accent : Theme.line)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }
}

/// The three ways to use the app, as a list of rows.
struct ModeChooser: View {
    @EnvironmentObject private var model: AppModel
    var body: some View {
        VStack(spacing: 10) {
            ForEach(AppMode.allCases) { mode in
                ModeRow(mode: mode, selected: model.mode == mode) { model.mode = mode }
                    .padding(14)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
                        .stroke(model.mode == mode ? Theme.accent : Theme.line, lineWidth: model.mode == mode ? 2 : 1))
            }
        }
    }
}

/// Shown once, on first launch: how the app will be used, then (unless Team only) the age question.
struct WelcomeView: View {
    @EnvironmentObject private var model: AppModel
    var done: () -> Void
    @State private var step = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if step == 0 {
                        Text(AppMode.question).font(.title2.weight(.bold)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                        Text(AppMode.changeNote).font(.subheadline).foregroundStyle(Theme.muted)
                        ModeChooser()
                        Text("Your choice stays on this phone.").font(.footnote).foregroundStyle(Theme.muted)
                    } else {
                        Text("One question before you start").font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
                        Text("Vigil uses your age for one thing: where your heart rate counts as exercise.")
                            .font(.body).fixedSize(horizontal: false, vertical: true)
                        Card { AgeControl() }
                        Card("What age changes, and what it does not") { AgeExplainer() }
                        Text("Your age stays on this phone. You can change it any time in Settings.")
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
                .padding(16)
            }
            .background(Theme.bg)
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
                    if step == 0 {
                        Button {
                            // Team only has no screen that uses age, so the question is skipped.
                            if model.mode.hasPersonal { step = 1 } else { done() }
                        } label: { Text(model.mode.hasPersonal ? "Continue" : "Start").frame(maxWidth: .infinity) }
                            .buttonStyle(.borderedProminent).controlSize(.large)
                    } else {
                        Button {
                            model.ageConfirmed = true
                            done()
                        } label: { Text("Use age \(model.age)").frame(maxWidth: .infinity) }
                            .buttonStyle(.borderedProminent).controlSize(.large)
                        Button("Skip, assume \(Science.assumedAge)") {
                            model.age = Science.assumedAge
                            model.ageConfirmed = false
                            done()
                        }
                        .font(.subheadline)
                        Button("Back") { step = 0 }.font(.subheadline)
                    }
                }
                .padding(16)
                .background(.bar)
            }
        }
        .onAppear { if UserDefaults.standard.bool(forKey: "welcomeAgeStep") { step = 1 } }
    }
}
