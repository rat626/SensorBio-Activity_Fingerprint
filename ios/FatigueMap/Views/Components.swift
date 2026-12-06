import SwiftUI

struct Card<Content: View>: View {
    var title: String?
    @ViewBuilder var content: Content

    init(_ title: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).stroke(Theme.line, lineWidth: 1))
    }
}

struct StatTile: View {
    var label: String
    var value: String
    var unit: String = ""
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.title3.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(value == "Not known" ? Theme.muted : Theme.ink)
                if !unit.isEmpty { Text(unit).font(.caption).foregroundStyle(Theme.muted) }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            if let note { Text(note).font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .topLeading)
        .padding(12)
        .background(Theme.soft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Predicted sleepiness on the 1 to 9 Karolinska scale, with the severe line at 7.
struct KSSBar: View {
    var kss: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            GeometryReader { geo in
                let w = geo.size.width
                let x = { (k: Double) in w * (k - 1) / 8 }
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.track)
                    Capsule().fill(kss >= Science.kssSevere ? BodyState.fatigued.color : Theme.accent)
                        .frame(width: max(8, x(min(9, max(1, kss)))))
                    Rectangle().fill(Theme.ink).frame(width: 2, height: 16).offset(x: x(Science.kssSevere) - 1)
                }
            }
            .frame(height: 10)
            ViewThatFits(in: .horizontal) {
                HStack {
                    Text("1 very alert").foregroundStyle(Theme.muted)
                    Spacer()
                    Text("7 severe").fontWeight(.semibold)
                    Spacer().frame(width: 18)
                    Text("9").foregroundStyle(Theme.muted)
                }
                Text("Scale: 1 very alert to 9. The mark is 7, severe.").foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            .font(.caption2)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Predicted sleepiness \(Fmt.kss(kss)) of 9. 7 or more is severe.")
    }
}

/// A colour swatch with its state name.
struct StateChip: View {
    var state: BodyState
    var body: some View {
        HStack(spacing: 5) {
            RoundedRectangle(cornerRadius: 3).fill(state.color).frame(width: 11, height: 11)
            Text(state.label).font(.caption).foregroundStyle(Theme.muted)
        }
    }
}

struct StateLegend: View {
    var states: [BodyState] = BodyState.waking + [.asleep]
    var body: some View {
        FlowLayout(spacing: 12, lineSpacing: 6) {
            ForEach(states, id: \.self) { StateChip(state: $0) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Colours: " + states.map(\.label).joined(separator: ", "))
    }
}

/// A coloured dot with one line saying what is on screen.
struct BannerLine: View {
    var color: Color
    var text: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Circle().fill(color).frame(width: 8, height: 8).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 1 }
            Text(text).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
    }
}

/// Says where the data on screen comes from, and warns when it is not live.
struct SourceBanner: View {
    @EnvironmentObject private var model: AppModel

    var body: some View { BannerLine(color: dotColor, text: text) }

    private var dotColor: Color {
        if case .failed = model.loadState { return BodyState.fatigued.color }
        guard let s = model.snapshot else { return .gray }
        if model.source == .sample { return Theme.accent }
        return s.isLive ? BodyState.rested.color : BodyState.recovering.color
    }

    private var text: String {
        guard let s = model.snapshot else { return model.source.title }
        if model.source == .sample { return "Sample data. Invented numbers, not a real person." }
        if !s.isLive { return "\(s.personLabel), stored snapshot from \(Fmt.dayTime(s.asOf)). Not live." }
        return "\(model.source.title) · \(s.personLabel)"
    }
}

/// An empty or error state: what happened, in words, with room for buttons under it.
struct MessageCard<Actions: View>: View {
    var symbol: String
    var title: String
    var message: String
    var tint: Color = Theme.muted
    @ViewBuilder var actions: Actions

    init(symbol: String, title: String, message: String, tint: Color = Theme.muted, @ViewBuilder actions: () -> Actions = { EmptyView() }) {
        self.symbol = symbol
        self.title = title
        self.message = message
        self.tint = tint
        self.actions = actions()
    }

    var body: some View {
        Card {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: symbol).font(.title3.weight(.semibold)).foregroundStyle(tint)
                    .frame(width: 40, height: 40)
                    .background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.headline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    Text(message).font(.subheadline).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            actions
        }
    }
}

/// Shown while the first load is running.
struct LoadingCard: View {
    var text: String
    var body: some View {
        Card {
            HStack(spacing: 12) {
                ProgressView()
                Text(text).font(.subheadline).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 6)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The page frame every tab uses.
struct Page<Content: View>: View {
    var title: String
    @ViewBuilder var content: Content
    @EnvironmentObject private var model: AppModel

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) { content }
                    .padding(.horizontal, 16)
                    .padding(.bottom, 24)
            }
            .background(Theme.bg)
            .navigationTitle(title)
            .refreshable { await model.refresh() }
        }
    }
}
