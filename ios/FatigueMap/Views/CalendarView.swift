import SwiftUI

/// Today's and tomorrow's events checked against predicted sleepiness, with a suggested
/// better time for the ones that fall in a high-risk hour. The calendar is only read.
struct CalendarView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore

    var body: some View {
        Page(title: "Calendar") {
            let usingSample = model.source == .sample && (calendar.access != .granted || calendar.events.isEmpty)
            if usingSample {
                banner(color: Theme.accent, text: "Sample events. Invented, not from your calendar.")
                lists(events: CalendarStore.sampleEvents(day: model.now))
                if calendar.access == .notAsked { accessCard }
            } else {
                switch calendar.access {
                case .notAsked:
                    accessCard
                case .denied:
                    MessageCard(symbol: "calendar.badge.exclamationmark", title: "Calendar access is off",
                                message: "Turn it on in the Settings app under Privacy & Security > Calendars > Fatigue Map (Full Access). The app only reads events.")
                case .granted:
                    banner(color: BodyState.rested.color, text: "Reading your Apple Calendar. Nothing is changed.")
                    lists(events: calendar.events)
                }
            }
        }
        .task(id: model.now.hourStart) { await prepare() }
        .onChange(of: calendar.access) { _, _ in calendar.load(from: model.now) }
    }

    private func prepare() async {
        #if DEBUG && targetEnvironment(simulator)
        if UserDefaults.standard.bool(forKey: "seedCalendar") {
            if calendar.access == .notAsked { await calendar.requestAccess() }
            calendar.seedTestEvents(day: model.now)
        }
        #endif
        calendar.load(from: model.now)
    }

    private var accessCard: some View {
        Card("Your own calendar") {
            Text("Let Fatigue Map read your Apple Calendar to check your real events. It reads only: it never adds, moves or deletes anything.")
                .font(.subheadline).fixedSize(horizontal: false, vertical: true)
            Button("Allow calendar access") { Task { await calendar.requestAccess() } }
                .buttonStyle(.borderedProminent)
        }
    }

    private func banner(color: Color, text: String) -> some View { BannerLine(color: color, text: text) }

    @ViewBuilder
    private func lists(events: [CalEvent]) -> some View {
        let f = model.calendarForecasts()
        let today = Calendar.current.startOfDay(for: model.now)
        let tomorrow = today.addingTimeInterval(24 * 3600)
        let a = CalendarAdvisor.advise(events: events, dayStart: today, forecast: f.today, now: model.now, dayName: "today")
        let b = CalendarAdvisor.advise(events: events, dayStart: tomorrow, forecast: f.tomorrow, now: model.now, dayName: "tomorrow")
        let flagged = (a + b).filter { $0.status == .highRisk }.count
        let _ = model.notifyBeforeFlagged ? EventNotifier.schedule(for: a + b, now: Date()) : ()

        if model.snapshot?.isLive == false {
            MessageCard(symbol: "info.circle", title: "Based on usual sleep times",
                        message: "The data on show is a stored snapshot, so today's check uses \(model.snapshot?.personLabel ?? "the person")'s usual bed and wake times, not last night's sleep.")
        }
        Card {
            Text(flagged == 0 ? "No events fall in a high-risk hour." : "\(flagged) \(flagged == 1 ? "event falls" : "events fall") in a high-risk hour.")
                .font(.headline)
            Text("High risk means predicted sleepiness of 7 of 9 or more during the event.").font(.footnote).foregroundStyle(Theme.muted)
        }
        day("Today, \(Fmt.day(today))", a,
            note: SleepPlan.currentSleepWindow(now: model.now, habits: f.today.habits, calendar: .current) != nil
                ? "It is before your usual wake time, so today assumes you sleep from now until \(Fmt.clock(f.today.habits.wakeHour))."
                : "The rest of today is checked as if you stay awake until each event.")
        day("Tomorrow, \(Fmt.day(tomorrow))", b,
            note: "Tomorrow assumes you sleep at your usual times tonight (\(Fmt.clock(f.tomorrow.habits.bedHour)) to \(Fmt.clock(f.tomorrow.habits.wakeHour))\(habitSource(f.tomorrow.habits))).")
        Text(CalendarAdvisor.basisLine(f.today))
            .font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
        Text("The suggested slot is the free time on the same day, inside your usual waking hours and long enough for the event, with the lowest predicted sleepiness. How the slot is picked is this app's own choice. Move the event yourself if you agree; the app does not change your calendar.")
            .font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
    }

    private func habitSource(_ h: SleepHabits) -> String {
        switch h.basis {
        case .recorded(let n): return ", from \(n) recorded \(n == 1 ? "night" : "nights")"
        case .settings: return ", set in Settings"
        }
    }

    private func day(_ title: String, _ items: [EventAdvice], note: String) -> some View {
        Card(title) {
            if items.isEmpty {
                Text("No timed events.").font(.subheadline).foregroundStyle(Theme.muted)
            }
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                if index > 0 { Divider() }
                EventRow(item: item)
            }
            Text(note).font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct EventRow: View {
    var item: EventAdvice

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top) { heading; Spacer(minLength: 8); badge }
                VStack(alignment: .leading, spacing: 6) { heading; badge }
            }
            if let text = item.text {
                Text(text).font(.footnote).fixedSize(horizontal: false, vertical: true)
            }
            if item.status == .highRisk, let k = item.peakKSS {
                Text("Basis: predicted sleepiness \(Fmt.kss(k)) of 9 at its highest during the event (risk \(String(format: "%.2f", ThreeProcess.fatigueRisk(kss: k))), where 1.00 is the severe line)."
                     + (item.suggestion.map { " Suggested slot: mean \(Fmt.kss($0.meanKSS)), highest \(Fmt.kss($0.peakKSS))." } ?? ""))
                    .font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 2)
    }

    private var heading: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(item.event.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            Text(CalendarAdvisor.range(item.event.start, item.event.end)).font(.caption).foregroundStyle(Theme.muted)
        }
    }

    @ViewBuilder
    private var badge: some View {
        switch item.status {
        case .highRisk:
            chip("High risk · \(item.peakKSS.map(Fmt.kss) ?? "")", BodyState.fatigued.color, filled: true)
        case .sleepHours:
            chip("Sleep hours", BodyState.recovering.color, filled: true)
        case .clear:
            chip(item.peakKSS.map { "\(Fmt.kss($0)) of 9" } ?? "OK", BodyState.rested.color, filled: false)
        case .notScored:
            chip("Over", .gray, filled: false)
        }
    }

    private func chip(_ text: String, _ color: Color, filled: Bool) -> some View {
        Text(text).font(.caption.weight(.semibold)).monospacedDigit().lineLimit(1).fixedSize()
            .padding(.horizontal, 8).padding(.vertical, 4)
            .foregroundStyle(filled ? Color.white : color)
            .background(filled ? color : color.opacity(0.15), in: Capsule())
    }
}
