import SwiftUI

/// Rows are people (aliases only), columns are the hours of one day, colour is the state.
struct TeamBoardView: View {
    @EnvironmentObject private var model: AppModel
    @State private var dayIndex: Int?
    @State private var picked: Picked?

    private struct Picked: Equatable {
        var label: String
        var row: HourRow?
        var hour: Date
    }

    var body: some View {
        Page(title: "Team board") {
            if let team = model.team, !team.people.isEmpty {
                board(team)
            } else if let error = model.teamError {
                MessageCard(symbol: "wifi.exclamationmark", title: "The team data could not be loaded", message: error)
                Button("Try sample data") { model.source = .sample }.buttonStyle(.bordered)
            } else {
                ProgressView("Loading…").padding(.top, 60)
            }
        }
    }

    @ViewBuilder
    private func board(_ team: TeamBoard) -> some View {
        let cal = Calendar.current
        let days = Array(Set(team.people.flatMap { $0.rows.map { cal.startOfDay(for: $0.start) } })).sorted()
        let index = min(dayIndex ?? (days.count - 1), days.count - 1)
        let day = days.isEmpty ? cal.startOfDay(for: model.now) : days[index]

        HStack(spacing: 8) {
            Circle().fill(team.isSample ? Color.purple : Color.orange).frame(width: 8, height: 8)
            Text(team.isSample ? "Sample team. Invented numbers, not real people."
                               : "From the Fatigue Map website's public snapshot. People are shown under aliases.")
                .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)

        HStack {
            Button { dayIndex = index - 1; picked = nil } label: { Image(systemName: "chevron.left") }.disabled(index <= 0)
            Spacer()
            Text(Fmt.day(day)).font(.headline)
            Spacer()
            Button { dayIndex = index + 1; picked = nil } label: { Image(systemName: "chevron.right") }.disabled(index >= days.count - 1)
        }
        .padding(.horizontal, 8)

        Card {
            VStack(spacing: 6) {
                ForEach(team.people) { person in
                    let byHour = Dictionary(person.rows.map { ($0.start, $0) }, uniquingKeysWith: { _, b in b })
                    HStack(spacing: 6) {
                        Text(person.label).font(.caption.weight(.medium)).frame(width: 84, alignment: .leading).lineLimit(1).minimumScaleFactor(0.7)
                        HStack(spacing: 1.5) {
                            ForEach(0..<24, id: \.self) { h in
                                let t = day.addingTimeInterval(Double(h) * 3600)
                                let row = byHour[t]
                                let isPicked = picked?.label == person.label && picked?.hour == t
                                RoundedRectangle(cornerRadius: 2.5)
                                    .fill(row?.state.color ?? Color(.systemGray5))
                                    .frame(height: 24)
                                    .overlay(RoundedRectangle(cornerRadius: 2.5).stroke(Color.primary, lineWidth: isPicked ? 2 : 0))
                                    .overlay(alignment: .top) {
                                        if ThreeProcess.isSevere(kss: row?.kss), row?.state != .asleep {
                                            Circle().fill(Color.primary).frame(width: 3.5, height: 3.5).offset(y: 2)
                                        }
                                    }
                                    .contentShape(Rectangle())
                                    .onTapGesture { picked = Picked(label: person.label, row: row, hour: t) }
                                    .accessibilityLabel("\(person.label), \(Fmt.hour(t)), \(row?.state.label ?? "no data")")
                            }
                        }
                    }
                }
                HStack(spacing: 6) {
                    Spacer().frame(width: 84)
                    HourAxis()
                }
            }
            StateLegend()
            HStack(spacing: 4) {
                Circle().fill(Color.primary).frame(width: 4, height: 4)
                Text("predicted sleepiness 7 of 9 or more in that hour").font(.caption2).foregroundStyle(.secondary)
            }
        }

        Card("Tap an hour") {
            if let p = picked {
                Text("\(p.label), \(Fmt.hour(p.hour))").font(.subheadline.weight(.semibold))
                if let r = p.row {
                    HStack(spacing: 8) {
                        RoundedRectangle(cornerRadius: 3).fill(r.state.color).frame(width: 12, height: 12)
                        Text(r.state.label).font(.subheadline)
                    }
                    if let k = r.kss {
                        Text("Predicted sleepiness \(Fmt.kss(k)) of 9\(k >= Science.kssSevere ? " (7 or more is severe)" : "").")
                            .font(.footnote).foregroundStyle(.secondary)
                    } else if r.state != .asleep {
                        Text("No predicted sleepiness for this hour: the model starts at a person's first recorded sleep.").font(.footnote).foregroundStyle(.secondary)
                    }
                } else {
                    Text("No reading in this hour.").font(.footnote).foregroundStyle(.secondary)
                }
            } else {
                Text("Tap a square to see the state and predicted sleepiness for that person and hour. Heart numbers are not shown on the team board.")
                    .font(.footnote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }

        Card("At each person's newest reading") {
            ForEach(team.people) { person in
                if let last = person.rows.last {
                    HStack(spacing: 8) {
                        RoundedRectangle(cornerRadius: 3).fill(last.state.color).frame(width: 12, height: 12)
                        Text(person.label).font(.subheadline)
                        Spacer()
                        VStack(alignment: .trailing, spacing: 1) {
                            Text(last.state.label).font(.subheadline.weight(.medium))
                            if ThreeProcess.isSevere(kss: last.kss), last.state != .asleep, last.state != .fatigued {
                                Text("High predicted sleepiness").font(.caption2).foregroundStyle(BodyState.fatigued.color)
                            }
                        }
                    }
                }
            }
            if let newest = team.people.compactMap({ $0.rows.last?.start }).max() {
                Text("Newest hour in this data: \(Fmt.dayTime(newest)).").font(.caption2).foregroundStyle(.tertiary)
            }
        }
    }
}
