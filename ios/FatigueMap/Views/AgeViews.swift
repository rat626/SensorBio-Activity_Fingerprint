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
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            item("Changes", "An hour is Active without steps when its average heart rate reaches 40% of the way from resting to maximum heart rate (ACSM position stand, Garber 2011). Maximum heart rate is taken as 208 − 0.7 × age (Tanaka 2001, healthy adults aged 18 to \(AgeRule.studyMaxAge)). So each ten years of age lowers that line by about \(Int((AgeRule.linePerYear * 10).rounded())) bpm. A few hours near the line can move between Active and another state; most hours do not change.")
            item("Does not change", "Predicted sleepiness, the strain test on HRV and heart rate, time awake, missed sleep and the body clock. None of the published rules behind them takes age, and no age adjustment has been added without a source.")
            item("Where it applies", "Your own hours from your Sensor Bio account, the live band reading, the person you view from the public snapshot, and Sample data. The team board keeps the assumed age of \(Science.assumedAge).")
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

/// Shown once, on first launch.
struct AgePromptView: View {
    @EnvironmentObject private var model: AppModel
    var done: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("One question before you start").font(.title2.weight(.bold))
                    Text("Fatigue Map uses your age for one thing: where your heart rate counts as exercise.")
                        .font(.body).fixedSize(horizontal: false, vertical: true)
                    Card { AgeControl() }
                    Card("What age changes, and what it does not") { AgeExplainer() }
                    Text("Your age stays on this phone. You can change it any time in Settings.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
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
                }
                .padding(16)
                .background(.bar)
            }
        }
    }
}
