import SwiftUI

/// The team screens. People are shown under aliases only.
///   overview  who is heading for a tired stretch, and each person's newest state
///   board     rows are people, columns are the hours of one day, colour is the state
///   all       both together (the Team tab when the app is used as "Both")
struct TeamBoardView: View {
    enum Part { case all, overview, board }
    var part: Part = .all

    @EnvironmentObject private var model: AppModel
    @State private var dayIndex: Int?
    @State private var picked: Picked?
    @State private var showNames = false

    private struct Picked: Equatable {
        var label: String
        var row: HourRow?
        var hour: Date
    }

    var body: some View {
        Page(title: part == .board ? "Board" : "Team") {
            TeamBody(account: model.account, part: part, publicBody: { AnyView(publicBody) }, sections: { AnyView(sections($0)) })
        }
    }

    @ViewBuilder
    private func sections(_ team: TeamBoard) -> some View {
        if part != .board { tiredAhead(team) }
        if part != .overview { board(team) }
        if part != .board { newest(team) }
    }

    /// The board every copy of the app shows: the website's public snapshot, or the sample.
    @ViewBuilder
    private var publicBody: some View {
        Group {
            if let team = model.team, !team.people.isEmpty {
                BannerLine(color: team.isSample ? Theme.accent : BodyState.recovering.color,
                           text: team.isSample ? "Sample team. Invented numbers, not real people."
                                               : "From the Vigil website's public snapshot. Stored, not live. People are shown under aliases.")
                // Nicknames are for showing only; the stored team itself keeps its alias labels.
                sections(team.isSample ? team : model.nicknames.applied(to: team))
                if !team.isSample {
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

    // MARK: Heading for a tired stretch

    @ViewBuilder
    private func tiredAhead(_ team: TeamBoard) -> some View {
        let list = TeamOutlook.headingForTired(team.people)
        Card("Heading for a tired stretch") {
            if list.isEmpty {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(BodyState.rested.color).accessibilityHidden(true)
                    Text("No one is flagged. For everyone awake, predicted sleepiness stays under 7 of 9 for the \(Science.horizonHours) hours after their newest reading.")
                        .font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
            } else {
                Text("\(list.count) of \(team.people.count) people \(list.count == 1 ? "reaches" : "reach") predicted sleepiness of 7 of 9 within \(Science.horizonHours) hours of their newest reading.")
                    .font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                ForEach(list) { p in
                    Divider().overlay(Theme.line)
                    TiredRow(person: p)
                }
            }
            Text("From a published sleepiness model carried forward as if each person stays awake, starting at their newest stored hour. It is a group-average pattern, not a measurement of anyone and not a medical prediction. People asleep at their newest hour are left out.")
                .font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: The hour board

    @ViewBuilder
    private func board(_ team: TeamBoard) -> some View {
        let cal = Calendar.current
        let days = Array(Set(team.people.flatMap { $0.rows.map { cal.startOfDay(for: $0.start) } })).sorted()
        let index = min(dayIndex ?? (days.count - 1), days.count - 1)
        let day = days.isEmpty ? cal.startOfDay(for: model.now) : days[max(0, index)]

        Card(part == .all ? "Hour by hour" : nil) {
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

    // MARK: Newest state per person

    private func newest(_ team: TeamBoard) -> some View {
        Card("At each person's newest reading") {
            ForEach(Array(team.people.enumerated()), id: \.element.id) { index, person in
                if let last = person.rows.last {
                    if index > 0 { Divider().overlay(Theme.line) }
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        RoundedRectangle(cornerRadius: 3).fill(last.state.color).frame(width: 12, height: 12)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(person.label).font(.subheadline).foregroundStyle(Theme.ink)
                            Text(Fmt.dayTime(last.start)).font(.caption2).foregroundStyle(Theme.muted)
                        }
                        Spacer(minLength: 8)
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(last.state.label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                            if ThreeProcess.isSevere(kss: last.kss), last.state != .asleep, last.state != .fatigued {
                                Text("High predicted sleepiness").font(.caption2).foregroundStyle(BodyState.fatigued.color)
                            }
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

/// One person on the "heading for a tired stretch" list.
private struct TiredRow: View {
    var person: TiredAhead

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 8) { name; Spacer(minLength: 8); when(.trailing) }
            VStack(alignment: .leading, spacing: 4) { name; when(.leading) }
        }
        .accessibilityElement(children: .combine)
    }

    private var name: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            RoundedRectangle(cornerRadius: 3).fill(person.state.color).frame(width: 12, height: 12)
            VStack(alignment: .leading, spacing: 1) {
                Text(person.label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink)
                Text("\(person.state.label) in the hour to \(Fmt.dayTime(person.asOf))" + (person.kssNow.map { ", \(Fmt.kss($0)) of 9 then" } ?? ""))
                    .font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func when(_ alignment: HorizontalAlignment) -> some View {
        let hours = Int((person.crossAt.timeIntervalSince(person.asOf) / 3600).rounded())
        return VStack(alignment: alignment, spacing: 1) {
            Text(person.already ? "At 7 or more already" : "From about \(Fmt.hour(person.crossAt.hourStart))")
                .font(.subheadline.weight(.semibold)).foregroundStyle(BodyState.fatigued.color)
            if !person.already {
                Text(hours <= 1 ? "an hour later, if awake" : "\(hours) hours later, if awake").font(.caption2).foregroundStyle(Theme.muted)
            }
        }
    }
}

/// Chooses between the signed-in person's own team board and the public one. Signed out, or
/// in no team, this is exactly the public board.
private struct TeamBody: View {
    @ObservedObject var account: AccountStore
    var part: TeamBoardView.Part
    var publicBody: () -> AnyView
    var sections: (TeamBoard) -> AnyView

    var body: some View {
        TeamChoice(account: account)
        if let own = account.board, let team = account.team {
            BannerLine(color: account.isSample ? Theme.accent : BodyState.rested.color,
                       text: account.isSample ? "Sample account team. Invented names and numbers."
                                              : "\(team.name), from your Vigil account. Today's hours from each member's linked band. Names are shown to team members only.")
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
