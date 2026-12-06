import SwiftUI

/// "How sleepy do you feel right now?" on the Now screen: one tap from 1 to 9, then the
/// person's ratings beside what the model predicted for the same hour. Every sentence and
/// number setting comes from the engine's signals.json; with no file this card is not shown.
struct SelfRatingCard: View {
    var rating: SelfRatingText
    /// The model's predicted sleepiness for this hour, if there is one.
    var predicted: Double?

    @EnvironmentObject private var model: AppModel
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var justSaved: Int?
    /// Launch argument `-openRatings YES` opens the ratings sheet (for screenshots).
    @State private var showAll = UserDefaults.standard.bool(forKey: "openRatings")

    private var mine: [SleepinessRating] { model.ratings.filter { $0.person == model.ratingPerson }.sorted { $0.t > $1.t } }

    var body: some View {
        let list = mine
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(rating.question).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                Button { showAll = true } label: {
                    Label(list.isEmpty ? "About" : "\(list.count)", systemImage: list.isEmpty ? "info.circle" : "clock.arrow.circlepath")
                        .font(.footnote.weight(.semibold))
                }
                .tint(Theme.accent)
                .accessibilityLabel(list.isEmpty ? "About this question" : "Your \(list.count) ratings")
            }
            let columns = Array(repeating: GridItem(.flexible(), spacing: 5), count: typeSize.isAccessibilitySize ? 3 : 9)
            LazyVGrid(columns: columns, spacing: 5) {
                ForEach(rating.scale) { step in
                    Button {
                        model.addRating(felt: step.value, predicted: predicted)
                        justSaved = step.value
                    } label: {
                        Text("\(step.value)").font(.subheadline.weight(.semibold)).monospacedDigit()
                            .frame(maxWidth: .infinity, minHeight: 34)
                            .background(justSaved == step.value ? Theme.accent : Theme.soft, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                            .foregroundStyle(justSaved == step.value ? Color.white : Theme.ink)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(step.value), \(step.label ?? "")")
                }
            }
            if let saved = justSaved {
                Text("Saved: \(saved)\(rating.label(saved).map { ", \($0)" } ?? "")." + (predicted == nil ? " No prediction for this hour, so it is kept without one." : ""))
                    .font(.caption.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            } else if let first = rating.scale.first, let last = rating.scale.last {
                HStack(alignment: .top) {
                    Text("\(first.value): \(first.label ?? "")").multilineTextAlignment(.leading)
                    Spacer(minLength: 12)
                    Text("\(last.value): \(last.label ?? "")").multilineTextAlignment(.trailing)
                }
                .font(.caption2).foregroundStyle(Theme.muted)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).stroke(Theme.line, lineWidth: 1))
        .sheet(isPresented: $showAll) {
            InfoSheet(rating.title ?? "Your ratings") { history(list) }
        }
    }

    /// The person's ratings beside the model's number, the scale in words and the engine's caveat.
    @ViewBuilder
    private func history(_ list: [SleepinessRating]) -> some View {
        Card(list.isEmpty ? nil : "\(list.count) \(list.count == 1 ? "rating" : "ratings")") {
            if list.isEmpty {
                Text("No ratings yet. Tap a number on the Now screen.").font(.subheadline).foregroundStyle(Theme.muted)
            }
            if let text = RatingComparison(list, minPairs: rating.minPairs, closePoints: rating.closePoints).text(rating) {
                Text(text).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            ForEach(list) { r in
                Divider().overlay(Theme.line)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Felt \(r.felt) · " + (r.predicted.map { "predicted \(Fmt.kss($0))" } ?? "no prediction"))
                            .font(.footnote.weight(.medium)).foregroundStyle(Theme.ink).monospacedDigit()
                        Text(Fmt.dayTime(r.t)).font(.caption2).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 8)
                    Button(role: .destructive) { model.deleteRating(r); if justSaved == r.felt { justSaved = nil } } label: {
                        Image(systemName: "trash").font(.footnote).frame(width: 36, height: 32)
                    }
                    .buttonStyle(.plain).foregroundStyle(Theme.muted)
                    .accessibilityLabel("Delete the rating of \(Fmt.dayTime(r.t))")
                }
            }
            if let caveat = rating.caveat {
                Text(caveat).font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Text("Your ratings stay on this phone.").font(.caption).foregroundStyle(Theme.muted)
        }
        Card("The scale") {
            ForEach(rating.scale) { step in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text("\(step.value)").font(.subheadline.weight(.semibold)).monospacedDigit().frame(width: 18, alignment: .leading)
                    Text(step.label ?? "").font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}
