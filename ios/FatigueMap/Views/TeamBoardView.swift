import SwiftUI

/// The team screens. People are shown under aliases only.
///   overview  who is heading for a tired stretch, and each person's newest state
///   board     rows are people, columns are the hours of one day, colour is the state
///   all       both together (the Team tab when the app is used as "Both")
struct TeamBoardView: View {
    enum Part { case all, overview, board }
    var part: Part = .all
    /// True when the board is shown as a sheet over the Team tab.
    var asSheet = false

    @EnvironmentObject private var model: AppModel
    @State private var dayIndex: Int?
    @State private var picked: Picked?
    @State private var showNames = false
    /// Launch argument `-openBoard YES` opens the hour board (for screenshots).
    @State private var showBoard = UserDefaults.standard.bool(forKey: "openBoard")
    @State private var showAbout = false
    @Environment(\.dismiss) private var dismiss

    private struct Picked: Equatable {
        var label: String
        var row: HourRow?
        var hour: Date
    }

    var body: some View {
        Page(title: part == .board ? "Board" : "Team") {
            VStack(spacing: 14) {
                TeamBody(account: model.account, part: part, publicTeam: model.team, local: model.nicknames, publicBody: { AnyView(publicBody) }, sections: { AnyView(sections($0)) })
            }
            .toolbar { if asSheet { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } } }
        }
    }

    @ViewBuilder
    private func sections(_ team: TeamBoard) -> some View {
        if part != .board { attention(team) }
        if part == .board { board(team) }
        if part == .all, !asSheet {
            Button { showBoard = true } label: {
                SummaryRow(symbol: "square.grid.3x3.fill", title: "Hour board", line: "Every person, hour by hour, coloured by state.")
            }
            .buttonStyle(.plain)
            .sheet(isPresented: $showBoard) { TeamBoardView(part: .board, asSheet: true).environmentObject(model).tint(Theme.accent) }
        }
    }

    /// The board every copy of the app shows: the website's public snapshot, or the sample.
    @ViewBuilder
    private var publicBody: some View {
        Group {
            if let team = model.team, !team.people.isEmpty {
                BannerLine(color: team.isSample ? Theme.accent : BodyState.recovering.color,
                           text: team.isSample ? "Sample team. Invented numbers, not real people."
                                               : "Public snapshot. Stored, not live. Aliases only.")
                // Nicknames are for showing only; the stored team itself keeps its alias labels.
                sections(team.isSample ? team : model.nicknames.applied(to: team))
                if !team.isSample, part != .board {
                    Button { showNames = true } label: { Label("Give participants your own names", systemImage: "pencil") }
                        .font(.subheadline.weight(.medium)).tint(Theme.accent)
                        .sheet(isPresented: $showNames) { NavigationStack { NamesView(closable: true) }.environmentObject(model).tint(Theme.accent) }
                }
            } else if let team = model.team, team.people.isEmpty {
                MessageCard(symbol: "person.3", title: "No one on the team yet", message: "The team data loaded, but it has no people in it.") {
                    Button("Try sample data") { model.source = .sample }.buttonStyle(.bordered)
                }
            } else if let error = model.teamError {
                MessageCard(symbol: "wifi.exclamationmark", title: "The team data could not be loaded", message: error, tint: BodyState.fatigued.color) {
                    HStack(spacing: 10) {
                        Button("Try again") { Task { await model.refresh() } }.buttonStyle(.borderedProminent)
                        Button("Try sample data") { model.source = .sample }.buttonStyle(.bordered)
                    }
                }
            } else {
                LoadingCard(text: "Loading the team…")
            }
        }
    }

    // MARK: Who needs attention

    @ViewBuilder
    private func attention(_ team: TeamBoard) -> some View {
        let list = TeamOutlook.attention(team.people)
        let flagged = list.filter(\.flagged).count
        Verdict(ok: flagged == 0,
                title: flagged == 0 ? "No one is flagged." : "\(flagged) of \(list.count) \(flagged == 1 ? "needs" : "need") a check.",
                caption: "Severe predicted sleepiness now, within \(Science.horizonHours) hours if they stay awake, or at an old last reading.")
        Card {
            ForEach(Array(list.enumerated()), id: \.element.id) { index, p in
                if index > 0 { Divider().overlay(Theme.line) }
                AttentionRow(person: p)
                    .contextMenu { if model.team?.isSample == false, model.account.board == nil { Button("Rename") { showNames = true } } }
            }
        }
        MoreLine(text: "A group-average pattern, not a measurement of anyone.") { showAbout = true }
            .sheet(isPresented: $showAbout) {
                InfoSheet("About this list") {
                    Paragraphs(lines: [
                        "Order: severe predicted sleepiness now or within \(Science.horizonHours) hours comes first, then by state (Fatigued, Recovering, Active, Rested), then the soonest predicted crossing. Old readings and people asleep come last.",
                        "A row names a time (\"Tired from about 9 PM\") only when the predicted crossing is more than \(TeamOutlook.bedtimeWindowHours) hours before the person's usual bedtime, taken from their own recorded nights: feeling sleepy around one's own bedtime is ordinary. Otherwise the row shows only the state. The bedtime comparison, the \(TeamOutlook.bedtimeWindowHours) hours and the order are our own settings.",
                        "A reading more than \(Int(Science.staleReadingMinutes)) minutes older than the newest one is shown as \"Last seen\", with \"likely tired\" when predicted sleepiness was already 7 of 9 or more then. Nothing is said about now for that person.",
                        "From a published sleepiness model carried forward as if each person stays awake, starting at their newest stored hour. It is a group-average pattern, not a measurement of anyone and not a medical prediction. Heart numbers are not shown on team screens.",
                    ])
                    Card("Colours") { StateLegend() }
                }
            }
    }

    // MARK: The hour board

    @ViewBuilder
    private func board(_ team: TeamBoard) -> some View {
        let cal = Calendar.current
        let days = Array(Set(team.people.flatMap { $0.rows.map { cal.startOfDay(for: $0.start) } })).sorted()
        let index = min(dayIndex ?? (days.count - 1), days.count - 1)
        let day = days.isEmpty ? cal.startOfDay(for: model.now) : days[max(0, index)]

        Card {
            HStack {
                Button { dayIndex = index - 1; picked = nil } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                    .disabled(index <= 0).accessibilityLabel("Earlier day")
                Spacer()
                Text(Fmt.day(day)).font(.headline).foregroundStyle(Theme.ink)
                Spacer()
                Button { dayIndex = index + 1; picked = nil } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }
                    .disabled(index >= days.count - 1).accessibilityLabel("Later day")
            }
            VStack(spacing: 10) {
                ForEach(team.people) { person in
                    let byHour = Dictionary(person.rows.map { ($0.start, $0) }, uniquingKeysWith: { _, b in b })
                    VStack(alignment: .leading, spacing: 4) {
                        Text(person.label).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink)
                            .contextMenu { if model.team?.isSample == false, model.account.board == nil { Button("Rename") { showNames = true } } }
                        HStack(spacing: 2) {
                            ForEach(0..<24, id: \.self) { h in
                                let t = day.addingTimeInterval(Double(h) * 3600)
                                let row = byHour[t]
                                let isPicked = picked?.label == person.label && picked?.hour == t
                                RoundedRectangle(cornerRadius: 3)
                                    .fill(row?.state.color ?? Theme.track)
                                    .frame(height: 28)
                                    .overlay(RoundedRectangle(cornerRadius: 3).stroke(Theme.ink, lineWidth: isPicked ? 2 : 0))
                                    .overlay(alignment: .top) {
                                        if ThreeProcess.isSevere(kss: row?.kss), row?.state != .asleep {
                                            Circle().fill(Theme.ink).frame(width: 4, height: 4).offset(y: 3)
                                        }
                                    }
                                    .contentShape(Rectangle())
                                    .onTapGesture { picked = Picked(label: person.label, row: row, hour: t) }
                                    .accessibilityLabel("\(person.label), \(Fmt.hour(t)), \(row?.state.label ?? "no data")")
                            }
                        }
                    }
                }
                HourAxis()
            }
            StateLegend()
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Circle().fill(Theme.ink).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
                Text("Predicted sleepiness of 7 of 9 or more in that hour").font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Divider().overlay(Theme.line)
            pickedDetail
        }
    }

    @ViewBuilder
    private var pickedDetail: some View {
        if let p = picked {
            Text("\(p.label), \(Fmt.hour(p.hour))").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
            if let r = p.row {
                StateChip(state: r.state)
                if let k = r.kss {
                    Text("Predicted sleepiness \(Fmt.kss(k)) of 9\(k >= Science.kssSevere ? " (7 or more is severe)" : "").")
                        .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                } else if r.state != .asleep {
                    Text("No predicted sleepiness for this hour: the model starts at a person's first recorded sleep.")
                        .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
                }
            } else {
                Text("No reading in this hour.").font(.footnote).foregroundStyle(Theme.muted)
            }
        } else {
            Text("Tap a square to see the state and predicted sleepiness for that person and hour. Heart numbers are not shown here.")
                .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// One person on the team list: colour, name, state, and when they reach 7 if they do.
private struct AttentionRow: View {
    var person: TeamAttention

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 10) { who(wrap: false).fixedSize(); Spacer(minLength: 8); value }
            VStack(alignment: .leading, spacing: 4) { who(wrap: true); value }
        }
        .padding(.vertical, 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private func who(wrap: Bool) -> some View {
        let old = person.outlook?.stale == true
        return HStack(alignment: .center, spacing: 10) {
            RoundedRectangle(cornerRadius: 3).fill(person.state.color.opacity(old ? 0.45 : 1)).frame(width: 12, height: 12)
            VStack(alignment: .leading, spacing: 1) {
                Text(person.label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                    .lineLimit(wrap ? nil : 1).fixedSize(horizontal: false, vertical: wrap)
                Text(person.detail).font(.caption.weight(person.outlook?.likelyTired == true ? .semibold : .regular))
                    .foregroundStyle(person.outlook?.likelyTired == true ? Theme.ink : Theme.muted)
                    .lineLimit(wrap ? nil : 1).fixedSize(horizontal: false, vertical: wrap)
            }
        }
    }

    @ViewBuilder
    private var value: some View {
        if let o = person.outlook, !o.stale, !o.words.isEmpty, person.state != .asleep {
            switch o.tone {
            case .alert: Chip(text: o.words, color: BodyState.fatigued.color, filled: true)
            case .warn: Chip(text: o.words, color: BodyState.recovering.color)
            case .calm: Chip(text: o.words, color: Theme.muted)
            case .muted: Text(o.words).font(.caption).foregroundStyle(Theme.muted)
            }
        }
    }

    private var label: String {
        var s = "\(person.label), \(person.detail)"
        if let o = person.outlook, !o.stale, !o.words.isEmpty, person.state != .asleep { s += ", \(o.words)" }
        return s
    }
}

/// Chooses between the signed-in person's own team board and the public one. Signed out, or
/// in no team, this is exactly the public board.
private struct TeamBody: View {
    @ObservedObject var account: AccountStore
    var part: TeamBoardView.Part
    var publicTeam: TeamBoard?
    var local: Nicknames
    var publicBody: () -> AnyView
    var sections: (TeamBoard) -> AnyView

    var body: some View {
        TeamChoice(account: account)
        if let own = account.shownBoard(publicTeam: publicTeam, local: local), let team = account.team {
            BannerLine(color: account.isSample ? Theme.accent : BodyState.rested.color,
                       text: account.isSample ? "Sample account team. Invented names and numbers."
                                              : "\(team.name), from your Vigil account. Names are shown to team members only."
                                                + (own.people.contains { $0.alias.hasPrefix("s:") } ? " Sample members are stored participants from the public snapshot, not live." : ""))
            if own.people.isEmpty {
                MessageCard(symbol: "person.3", title: "No readings on this board yet", message: "No member of this team has hours to show today.") { EmptyView() }
            } else {
                sections(own)
            }
            if part != .board { TeamMembersWithoutData(members: account.members) }
        } else if account.teamKey != nil, account.boardLoading {
            // The chooser above says the team's bands are being read.
            EmptyView()
        } else {
            publicBody()
        }
    }
}
