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
    /// Greyed: the value is shown but should not be relied on.
    var dim = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.title3.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(value == "Not known" || dim ? Theme.muted : Theme.ink)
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
            // A small title leaves the top of the screen for the answer.
            .navigationBarTitleDisplayMode(.inline)
            .refreshable { await model.refresh() }
        }
    }
}

/// A small coloured label for a number or a status.
struct Chip: View {
    var text: String
    var color: Color
    var filled = false
    var body: some View {
        Text(text).font(.caption.weight(.semibold)).monospacedDigit().lineLimit(1).fixedSize()
            .padding(.horizontal, 8).padding(.vertical, 4)
            .foregroundStyle(filled ? Color.white : Theme.ink)
            .background(filled ? color : color.opacity(0.22), in: Capsule())
    }
}

/// One tappable line that sums up another screen: a symbol, a title, one line and something small on the right.
struct SummaryRow<Trailing: View>: View {
    var symbol: String
    var title: String
    var line: String
    var tint: Color = Theme.accent
    var chevron = true
    @ViewBuilder var trailing: Trailing

    init(symbol: String, title: String, line: String, tint: Color = Theme.accent, chevron: Bool = true, @ViewBuilder trailing: () -> Trailing = { EmptyView() }) {
        self.symbol = symbol; self.title = title; self.line = line; self.tint = tint; self.chevron = chevron
        self.trailing = trailing()
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol).font(.body.weight(.semibold)).foregroundStyle(tint)
                .frame(width: 34, height: 34)
                .background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                Text(line).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2).multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing
            if chevron { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.muted).accessibilityHidden(true) }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).stroke(Theme.line, lineWidth: 1))
        .contentShape(Rectangle())
    }
}

/// A sheet for the detail behind a screen: a title, a Done button and a scrolling column.
struct InfoSheet<Content: View>: View {
    var title: String
    @ViewBuilder var content: Content
    @Environment(\.dismiss) private var dismiss

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) { content }
                    .padding(.horizontal, 16).padding(.vertical, 12)
            }
            .background(Theme.bg)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .tint(Theme.accent)
    }
}

/// One short line with the full wording a tap away.
struct MoreLine: View {
    var text: String
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(text).font(.caption).foregroundStyle(Theme.muted).multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Image(systemName: "info.circle").font(.caption).foregroundStyle(Theme.accent)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Shows the full text")
    }
}

/// Plain paragraphs for an info sheet.
struct Paragraphs: View {
    var lines: [String]
    var body: some View {
        Card {
            ForEach(lines, id: \.self) { line in
                Text(line).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The answer at the top of a list screen: a tick or a warning, one headline and one small line.
struct Verdict: View {
    var ok: Bool
    var title: String
    var caption: String
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 10) {
            // At the largest text sizes the picture is dropped so the words get the width.
            if !typeSize.isAccessibilitySize {
                Image(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                    .font(.title2).foregroundStyle(ok ? BodyState.rested.color : BodyState.fatigued.color).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.headline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                Text(caption).font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
    }
}

/// The engine's first check of the sleepiness model against recorded sleep: its sentence and
/// comparison, with the method and caveat behind a disclosure. A first check, nothing more.
struct OnsetCheckCard: View {
    var check: OnsetCheck
    var invented = false
    @State private var open = UserDefaults.standard.bool(forKey: "openOnsetMethod")

    var body: some View {
        Card("A first check against recorded sleep") {
            Text(check.sentence).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if let comparison = check.comparison {
                Text(comparison).font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            if invented {
                Text("Sample: these counts are invented.").font(.caption2).foregroundStyle(Theme.muted)
            }
            if check.method != nil || check.caveat != nil {
                DisclosureGroup("How it was checked", isExpanded: $open) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach([check.method, check.caveat].compactMap { $0 }, id: \.self) { text in
                            Text(text).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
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
}
