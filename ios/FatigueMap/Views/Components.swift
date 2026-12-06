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
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

struct StatTile: View {
    var label: String
    var value: String
    var unit: String = ""
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.title3.weight(.semibold)).monospacedDigit()
                if !unit.isEmpty { Text(unit).font(.caption).foregroundStyle(.secondary) }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            if let note { Text(note).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .topLeading)
        .padding(12)
        .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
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
                    Capsule().fill(Color(.systemGray5))
                    Capsule().fill(kss >= Science.kssSevere ? BodyState.fatigued.color : Color.accentColor)
                        .frame(width: max(8, x(min(9, max(1, kss)))))
                    Rectangle().fill(Color.primary).frame(width: 2, height: 16).offset(x: x(Science.kssSevere) - 1)
                }
            }
            .frame(height: 10)
            HStack {
                Text("1 very alert").font(.caption2).foregroundStyle(.secondary)
                Spacer()
                Text("7 severe").font(.caption2.weight(.semibold))
                Spacer().frame(width: 18)
                Text("9").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Predicted sleepiness \(Fmt.kss(kss)) of 9. 7 or more is severe.")
    }
}

struct StateLegend: View {
    var states: [BodyState] = BodyState.waking + [.asleep]
    var body: some View {
        HStack(spacing: 10) {
            ForEach(states, id: \.self) { s in
                HStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 3).fill(s.color).frame(width: 10, height: 10)
                    Text(s.label).font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }
}

/// Says where the data on screen comes from, and warns when it is not live.
struct SourceBanner: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(dotColor).frame(width: 8, height: 8)
            Text(text).font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
    }

    private var dotColor: Color {
        if case .failed = model.loadState { return .red }
        guard let s = model.snapshot else { return .gray }
        if model.source == .sample { return .purple }
        return s.isLive ? .green : .orange
    }

    private var text: String {
        guard let s = model.snapshot else { return model.source.title }
        if model.source == .sample { return "Sample data. Invented numbers, not a real person." }
        if !s.isLive { return "\(s.personLabel), stored snapshot from \(Fmt.dayTime(s.asOf)). Not live." }
        return "\(model.source.title) · \(s.personLabel)"
    }
}

struct MessageCard: View {
    var symbol: String
    var title: String
    var message: String
    var body: some View {
        Card {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: symbol).font(.title2).foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.headline)
                    Text(message).font(.subheadline).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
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
            .background(Color(.systemGroupedBackground))
            .navigationTitle(title)
            .refreshable { await model.refresh() }
        }
    }
}
