import SwiftUI

/// Today's and tomorrow's events checked against predicted sleepiness, with a suggested
/// better time for the ones that fall in a high-risk hour. The calendar is only read.
struct CalendarView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore
    /// Launch argument `-openCalendarAbout YES` opens the sheet (for screenshots).
    @State private var showAbout = UserDefaults.standard.bool(forKey: "openCalendarAbout")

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
                                message: "Turn it on in the Settings app under Privacy & Security > Calendars > Vigil (Full Access). The app only reads events.")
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
            Text("Let Vigil read your Apple Calendar to check your real events. It reads only: it never adds, moves or deletes anything.")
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

        let todayNote = SleepPlan.currentSleepWindow(now: model.now, habits: f.today.habits, calendar: .current) != nil
            ? "It is before your usual wake time, so today assumes you sleep from now until \(Fmt.clock(f.today.habits.wakeHour))."
            : "The rest of today is checked as if you stay awake until each event."
        let tomorrowNote = "Tomorrow assumes you sleep at your usual times tonight (\(Fmt.clock(f.tomorrow.habits.bedHour)) to \(Fmt.clock(f.tomorrow.habits.wakeHour))\(habitSource(f.tomorrow.habits)))."
        let snapshotNote = model.snapshot?.isLive == false
            ? "The data on show is a stored snapshot, so today's check uses \(model.snapshot?.personLabel ?? "the person")'s usual bed and wake times, not last night's sleep." : nil

        HStack(spacing: 10) {
            Image(systemName: flagged == 0 ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                .font(.title2).foregroundStyle(flagged == 0 ? BodyState.rested.color : BodyState.fatigued.color).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(flagged == 0 ? "No events fall in a high-risk hour." : "\(flagged) \(flagged == 1 ? "event falls" : "events fall") in a high-risk hour.")
                    .font(.headline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
                Text("High risk: predicted sleepiness of 7 of 9 or more." + (snapshotNote == nil ? "" : " Based on usual sleep times."))
                    .font(.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
        day("Today", a)
        day("Tomorrow", b)
        MoreLine(text: "Read only: Vigil never changes your calendar. How events are checked") { showAbout = true }
            .sheet(isPresented: $showAbout) {
                InfoSheet("How events are checked") {
                    Paragraphs(lines: ["High risk means predicted sleepiness of 7 of 9 or more during the event."]
                               + [snapshotNote].compactMap { $0 }
                               + [todayNote, tomorrowNote, CalendarAdvisor.basisLine(f.today),
                                  "The suggested slot is the free time on the same day, inside your usual waking hours and long enough for the event, with the lowest predicted sleepiness. How the slot is picked is this app's own choice. Move the event yourself if you agree; the app does not change your calendar."])
                }
            }
    }

    private func habitSource(_ h: SleepHabits) -> String {
        switch h.basis {
        case .recorded(let n): return ", from \(n) recorded \(n == 1 ? "night" : "nights")"
        case .settings: return ", set in Settings"
        }
    }

    private func day(_ title: String, _ items: [EventAdvice]) -> some View {
        Card(title) {
            if items.isEmpty {
                Text("No timed events.").font(.subheadline).foregroundStyle(Theme.muted)
            }
            // Flagged events first, opened; the others one line each.
            let sorted = items.filter { $0.status == .highRisk } + items.filter { $0.status != .highRisk }
            ForEach(Array(sorted.enumerated()), id: \.element.id) { index, item in
                if index > 0 { Divider().overlay(Theme.line) }
                EventRow(item: item)
            }
        }
    }
}

private struct EventRow: View {
    var item: EventAdvice
    @State private var open = false

    var body: some View {
        let flagged = item.status == .highRisk
        VStack(alignment: .leading, spacing: 6) {
            if flagged {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top) { heading; Spacer(minLength: 8); badge }
                    VStack(alignment: .leading, spacing: 6) { heading; badge }
                }
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(Fmt.time(item.event.start)).font(.caption).monospacedDigit().foregroundStyle(Theme.muted)
                    Text(item.event.title).font(.subheadline).foregroundStyle(Theme.ink).lineLimit(open ? nil : 1)
                    Spacer(minLength: 6)
                    badge
                }
            }
            if flagged || open, let text = item.text {
                Text(text).font(.footnote).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            if !flagged, open {
                Text(CalendarAdvisor.range(item.event.start, item.event.end)).font(.caption).foregroundStyle(Theme.muted)
            }
            if flagged, open, let k = item.peakKSS {
                Text("Basis: predicted sleepiness \(Fmt.kss(k)) of 9 at its highest during the event (risk \(String(format: "%.2f", ThreeProcess.fatigueRisk(kss: k))), where 1.00 is the severe line)."
                     + (item.suggestion.map { " Suggested slot: mean \(Fmt.kss($0.meanKSS)), highest \(Fmt.kss($0.peakKSS))." } ?? ""))
                    .font(.caption2).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            if flagged, !open, item.peakKSS != nil {
                Text("Tap for the numbers").font(.caption2).foregroundStyle(Theme.accent)
            }
        }
        .padding(.vertical, 1)
        .contentShape(Rectangle())
        .onTapGesture { open.toggle() }
        .accessibilityAddTraits(.isButton)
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
