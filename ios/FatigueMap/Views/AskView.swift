import SwiftUI

/// Asked once per launch: is the assistant set up on the website? Hidden until it says yes.
@MainActor
final class ChatAvailability: ObservableObject {
    @Published private(set) var enabled = false
    private var checkedBase: String?

    func check(base: String) async {
        guard checkedBase != base else { return }
        checkedBase = base
        enabled = await FatigueMapChat(base: base).isEnabled()
        if !enabled { checkedBase = nil }   // try again next time the screen appears
    }
}

/// The card on the Now screen that opens the assistant. Renders nothing when the
/// assistant is not available or there is no clear state to ask about.
struct AskEntry: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore
    @EnvironmentObject private var chat: ChatAvailability
    @State private var open = false

    var body: some View {
        Group {
            if chat.enabled, model.snapshot != nil, model.snapshot?.state != .unknown {
                Button { open = true } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "bubble.left.and.text.bubble.right").font(.title3)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Ask about my day").font(.headline)
                            Text("An AI assistant explains the numbers on this screen. It does not decide any state or score.")
                                .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(UIColor.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(.plain)
                .sheet(isPresented: $open) { AskView().environmentObject(model).environmentObject(calendar) }
            }
        }
        .onAppear {
            // Launch argument `-ask "question"` opens the assistant (used for the README screenshots).
            if chat.enabled, UserDefaults.standard.string(forKey: "ask") != nil { open = true }
        }
        .onChange(of: chat.enabled) { _, on in
            if on, UserDefaults.standard.string(forKey: "ask") != nil { open = true }
        }
    }
}

struct AskView: View {
    @EnvironmentObject private var model: AppModel
    @EnvironmentObject private var calendar: CalendarStore
    @Environment(\.dismiss) private var dismiss

    private struct Exchange: Identifiable {
        let id = UUID()
        var question: String
        var answer: String?
        var problem: String?
    }

    @State private var text = ""
    @State private var busy = false
    @State private var log: [Exchange] = []
    @State private var modelName: String?
    @AppStorage("chatIncludeEvents") private var includeEvents = true
    @FocusState private var focused: Bool

    /// The events the Calendar screen is showing, checked the same way.
    private var advice: [EventAdvice] {
        let usingSample = model.source == .sample && (calendar.access != .granted || calendar.events.isEmpty)
        let events = usingSample ? CalendarStore.sampleEvents(day: model.now) : (calendar.access == .granted ? calendar.events : [])
        guard !events.isEmpty else { return [] }
        let f = model.calendarForecasts()
        let today = Calendar.current.startOfDay(for: model.now)
        return CalendarAdvisor.advise(events: events, dayStart: today, forecast: f.today, now: model.now, dayName: "today")
            + CalendarAdvisor.advise(events: events, dayStart: today.addingTimeInterval(24 * 3600), forecast: f.tomorrow, now: model.now, dayName: "tomorrow")
    }

    private var isYou: Bool { model.snapshot?.personLabel == "You" }

    private func context() -> ChatContext? {
        guard let snap = model.snapshot else { return nil }
        let now = model.referenceNow
        let forecast = model.forecast(at: now, stayAwakeUntil: now.addingTimeInterval(Double(OutlookBuilder.aheadHours + 1) * 3600),
                                      through: now.addingTimeInterval(24 * 3600))
        let who = isYou ? "You" : (snap.personLabel == "Live band" ? "The band wearer" : snap.personLabel)
        let outlook = OutlookBuilder.describe(who: who, second: isYou, state: snap.state, now: now, curve: forecast.curve, rows: snap.rows)
        let kss = snap.state == .asleep ? nil
            : (snap.isLive ? forecast.curve.kss(at: now) : (snap.rows.last?.kss ?? forecast.curve.kss(at: now.addingTimeInterval(-1800))))
        let events = includeEvents ? advice : []
        let flagged = events.filter { $0.status == .highRisk }
        let line = events.isEmpty ? nil
            : (flagged.isEmpty ? "No events today or tomorrow fall in a high-risk hour."
               : flagged.compactMap(\.text).prefix(2).joined(separator: " "))
        return ChatContextBuilder.build(
            subject: who, sample: model.source == .sample || !snap.isLive, state: snap.state, sleepiness: kss,
            readingAgeMinutes: snap.isLive ? snap.reading?.ageMinutes(at: model.now) : nil, asOf: now, outlook: outlook,
            rows: snap.rows, habits: forecast.habits, recordedSleeps: snap.sleeps, events: events, calendarLine: line)
    }

    private var ideas: [String] {
        [isYou ? "When should I do my hardest work today?" : "When is this person likely to be most tired today?",
         isYou ? "Why am I in this state right now?" : "Why is this person in this state right now?",
         (includeEvents && !advice.isEmpty) ? "Which of the upcoming events should be moved?" : "What does predicted sleepiness mean?"]
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        Text("An AI assistant that explains the numbers the app already shows, in plain words. It does not decide any state or score, and it is not medical advice.")
                            .font(.subheadline).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)

                        ForEach(log) { x in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(x.question).font(.subheadline.weight(.semibold))
                                    .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                if let a = x.answer {
                                    Text(a).font(.body).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                                } else if let p = x.problem {
                                    Label(p, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(.red)
                                        .fixedSize(horizontal: false, vertical: true)
                                } else {
                                    HStack(spacing: 8) { ProgressView(); Text("Thinking…").font(.subheadline).foregroundStyle(.secondary) }
                                }
                            }
                            .id(x.id)
                        }

                        if log.isEmpty {
                            ForEach(ideas, id: \.self) { q in
                                Button(q) { Task { await ask(q) } }
                                    .buttonStyle(.bordered).disabled(busy)
                            }
                        }

                        if !advice.isEmpty {
                            Toggle("Include calendar event titles and times", isOn: $includeEvents).font(.footnote)
                        }
                        Text(disclosure).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(16)
                }
                .onChange(of: log.count) { _, _ in if let last = log.last { withAnimation { proxy.scrollTo(last.id, anchor: .top) } } }
            }
            .safeAreaInset(edge: .bottom) {
                HStack(spacing: 8) {
                    TextField(isYou ? "For example: when should I take a break?" : "Ask about this day", text: $text, axis: .vertical)
                        .lineLimit(1...3)
                        .textFieldStyle(.roundedBorder)
                        .focused($focused)
                        .submitLabel(.send)
                        .onSubmit { Task { await ask(text) } }
                        .onChange(of: text) { _, new in if new.count > ChatLimits.question { text = String(new.prefix(ChatLimits.question)) } }
                    Button(busy ? "Asking…" : "Ask") { Task { await ask(text) } }
                        .buttonStyle(.borderedProminent)
                        .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding(.horizontal, 16).padding(.vertical, 10)
                .background(.bar)
            }
            .task {
                if log.isEmpty, let q = UserDefaults.standard.string(forKey: "ask"), !q.isEmpty { await ask(q) }
            }
            .navigationTitle("Ask about my day")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }

    private var disclosure: String {
        let events = includeEvents && !advice.isEmpty ? ", and the titles and times of today's and tomorrow's calendar events" : ""
        let who = modelName.map { " (\($0))" } ?? ""
        return "Sent to Groq, through the Fatigue Map server, when you ask: your question, the states and predicted sleepiness for the day shown, the summary sentences on the Now screen, usual sleep times\(events). Not sent: names, emails, age, heart rate or HRV numbers. Nothing is stored. The answer is written by an AI model\(who) and can be wrong: the numbers in the app are the record."
    }

    private func ask(_ question: String) async {
        let q = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, !busy else { return }
        guard let context = context() else {
            log.append(Exchange(question: q, problem: "There is no clear state right now, so there is nothing to explain yet."))
            return
        }
        busy = true
        text = ""
        let history = ChatContextBuilder.history(log.map { ($0.question, $0.answer) })
        log.append(Exchange(question: q))
        let index = log.count - 1
        do {
            let answer = try await FatigueMapChat(base: model.feedBase).ask(ChatRequest(question: q, context: context, history: history))
            log[index].answer = answer.answer
            modelName = answer.model
        } catch {
            log[index].problem = (error as? ChatError)?.errorDescription ?? ChatError.unreachable.errorDescription
        }
        busy = false
    }
}
