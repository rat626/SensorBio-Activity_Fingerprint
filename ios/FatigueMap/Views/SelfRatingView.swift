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
    @State private var showAll = false

    private var mine: [SleepinessRating] { model.ratings.filter { $0.person == model.ratingPerson }.sorted { $0.t > $1.t } }

    var body: some View {
        Card(rating.question) {
            let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: typeSize.isAccessibilitySize ? 3 : 9)
            LazyVGrid(columns: columns, spacing: 6) {
                ForEach(rating.scale) { step in
                    Button {
                        model.addRating(felt: step.value, predicted: predicted)
                        justSaved = step.value
                    } label: {
                        Text("\(step.value)").font(.headline).monospacedDigit()
                            .frame(maxWidth: .infinity, minHeight: 40)
                            .background(justSaved == step.value ? Theme.accent : Theme.soft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .foregroundStyle(justSaved == step.value ? Color.white : Theme.ink)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(step.value), \(step.label ?? "")")
                }
            }
            if let first = rating.scale.first, let last = rating.scale.last {
                HStack(alignment: .top) {
                    Text("\(first.value): \(first.label ?? "")").multilineTextAlignment(.leading)
                    Spacer(minLength: 12)
                    Text("\(last.value): \(last.label ?? "")").multilineTextAlignment(.trailing)
                }
                .font(.caption2).foregroundStyle(Theme.muted)
            }
            if let saved = justSaved {
                Text("Saved: \(saved)\(rating.label(saved).map { ", \($0)" } ?? "")." + (predicted == nil ? " No prediction for this hour, so it is kept without one." : ""))
                    .font(.footnote.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }

            let list = mine
            if !list.isEmpty {
                Divider().overlay(Theme.line)
                if let title = rating.title {
                    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                }
                if let text = RatingComparison(list, minPairs: rating.minPairs, closePoints: rating.closePoints).text(rating) {
                    Text(text).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                ForEach(showAll ? list : Array(list.prefix(3))) { r in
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
                if list.count > 3 {
                    Button(showAll ? "Show fewer" : "Show all \(list.count) ratings") { showAll.toggle() }.font(.footnote.weight(.medium)).tint(Theme.accent)
                }
            }
            if let caveat = rating.caveat {
                Text(caveat).font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Text("Your ratings stay on this phone.").font(.caption2).foregroundStyle(Theme.muted)
        }
    }
}
