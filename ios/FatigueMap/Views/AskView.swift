import SwiftUI
import Speech
import AVFoundation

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
                    Label("Ask", systemImage: "bubble.left.and.text.bubble.right").labelStyle(.titleAndIcon)
                        .font(.subheadline.weight(.semibold))
                }
                .accessibilityLabel("Ask about my day")
                .accessibilityHint("An AI assistant explains the numbers on this screen. It does not decide any state or score.")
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
    @StateObject private var voice = VoiceInput()
    @StateObject private var speaker = AnswerVoice()
    @AppStorage("chatSpeakAnswers") private var speakAnswers = true
    /// What was typed before the microphone was switched on; spoken words are added after it.
    @State private var typedBeforeVoice = ""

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
                                    .background(Theme.accent.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                if let a = x.answer {
                                    Text(a).font(.body).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                                    Button {
                                        if speaker.speaking { speaker.stop() } else { speaker.speak(a) }
                                    } label: {
                                        Label(speaker.speaking ? "Stop reading" : "Read aloud", systemImage: speaker.speaking ? "stop.fill" : "speaker.wave.2.fill")
                                            .font(.footnote.weight(.medium))
                                    }
                                    .buttonStyle(.bordered)
                                } else if let p = x.problem {
                                    Label(p, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(.red)
                                        .fixedSize(horizontal: false, vertical: true)
                                } else {
                                    HStack(spacing: 8) { ProgressView(); Text("Thinking…").font(.subheadline).foregroundStyle(.secondary) }
                                }
                            }
                            .id(x.id)
                        }

                        Toggle("Say the answer out loud, kept brief", isOn: $speakAnswers).font(.footnote)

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
                VStack(alignment: .leading, spacing: 6) {
                if let note = voice.problem ?? (voice.listening ? VoiceInput.listeningNote : nil) {
                    Text(note).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 8) {
                    TextField(isYou ? "For example: when should I take a break?" : "Ask about this day", text: $text, axis: .vertical)
                        .lineLimit(1...3)
                        .textFieldStyle(.roundedBorder)
                        .focused($focused)
                        .submitLabel(.send)
                        .onSubmit { Task { await ask(text) } }
                        .onChange(of: text) { _, new in if new.count > ChatLimits.question { text = String(new.prefix(ChatLimits.question)) } }
                    Button {
                        speaker.stop()
                        if !voice.listening { typedBeforeVoice = text }
                        voice.toggle()
                    } label: {
                        Label(VoiceInput.label(listening: voice.listening), systemImage: VoiceInput.symbol(listening: voice.listening))
                            .labelStyle(.titleAndIcon)
                            .font(.subheadline.weight(.medium))
                    }
                    .buttonStyle(.bordered)
                    .tint(voice.listening ? .red : Theme.ink)
                    .accessibilityLabel(VoiceInput.label(listening: voice.listening))
                    Button(busy ? "Asking…" : "Ask") { voice.stop(); Task { await ask(text) } }
                        .buttonStyle(.borderedProminent)
                        .disabled(busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                }
                .onChange(of: voice.transcript) { _, spoken in
                    guard voice.listening || !spoken.isEmpty else { return }
                    text = VoiceInput.joined(typed: typedBeforeVoice, spoken: spoken)
                }
                .onDisappear { voice.stop(); speaker.stop() }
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
        return "Sent to Groq, through the Vigil server, when you ask: your question, the states and predicted sleepiness for the day shown, the summary sentences on the Now screen, usual sleep times\(events). Not sent: names, emails, age, heart rate or HRV numbers. Nothing is stored. The answer is written by an AI model\(who) and can be wrong: the numbers in the app are the record."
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
        speaker.stop()
        let history = ChatContextBuilder.history(log.map { ($0.question, $0.answer) })
        log.append(Exchange(question: q))
        let index = log.count - 1
        do {
            let answer = try await FatigueMapChat(base: model.feedBase).ask(ChatRequest(question: speakAnswers ? AnswerVoice.briefly(q) : q, context: context, history: history))
            let words = AnswerVoice.plain(answer.answer)
            log[index].answer = words
            if speakAnswers { speaker.speak(words) }
            modelName = answer.model
        } catch {
            log[index].problem = (error as? ChatError)?.errorDescription ?? ChatError.unreachable.errorDescription
        }
        busy = false
    }
}


// MARK: - Voice to text

/// Turns a spoken question into text for the Ask box. Tap to start, tap to stop; the words
/// fill the text field and the person still presses Ask. Recognition runs on the phone when
/// the iPhone supports it, so the audio does not leave the device then.
@MainActor
final class VoiceInput: ObservableObject {
    enum Permission: Equatable { case allowed, denied, restricted, notAsked }
    enum Problem: Equatable { case speechDenied, microphoneDenied, restricted, recognizerUnavailable, noMicrophone, couldNotStart, heardNothing }

    @Published private(set) var listening = false
    @Published private(set) var transcript = ""
    @Published private(set) var problem: String?

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var tapped = false

    nonisolated static let listeningNote = "Listening. Tap Stop when you are done, then press Ask."

    nonisolated static func symbol(listening: Bool) -> String { listening ? "stop.circle.fill" : "mic.fill" }
    nonisolated static func label(listening: Bool) -> String { listening ? "Stop" : "Speak" }

    /// What stands in the way of listening, if anything, from the two permissions and the recogniser.
    nonisolated static func problem(speech: Permission, microphone: Permission, recognizerAvailable: Bool) -> Problem? {
        if speech == .restricted || microphone == .restricted { return .restricted }
        if speech == .denied { return .speechDenied }
        if microphone == .denied { return .microphoneDenied }
        if !recognizerAvailable { return .recognizerUnavailable }
        return nil
    }

    nonisolated static func message(_ problem: Problem) -> String {
        switch problem {
        case .speechDenied: return "Voice to text is switched off for Vigil. To speak your question, turn on Speech Recognition for Vigil in the Settings app. You can still type it."
        case .microphoneDenied: return "The microphone is switched off for Vigil. To speak your question, turn on Microphone for Vigil in the Settings app. You can still type it."
        case .restricted: return "Voice to text is not allowed on this iPhone. You can still type your question."
        case .recognizerUnavailable: return "Voice to text is not available right now. You can still type your question."
        case .noMicrophone: return "No microphone was found. You can still type your question."
        case .heardNothing: return "Voice to text stopped before any words were heard. Tap Speak to try again. You can still type your question."
        case .couldNotStart: return "Voice to text could not start. You can still type your question."
        }
    }

    /// Spoken words go after what was already typed, within the question length limit.
    nonisolated static func joined(typed: String, spoken: String) -> String {
        let before = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let joined = before.isEmpty ? spoken : (spoken.isEmpty ? before : before + " " + spoken)
        return String(joined.prefix(ChatLimits.question))
    }

    func toggle() {
        if listening { stop() } else { Task { await start() } }
    }

    func stop() {
        guard listening || tapped else { return }
        if engine.isRunning { engine.stop() }
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        request?.endAudio()
        task?.finish()
        request = nil
        task = nil
        listening = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func fail(_ p: Problem) {
        stop()
        problem = Self.message(p)
    }

    private func start() async {
        problem = nil
        transcript = ""
        let speech = await Self.askSpeech()
        let microphone: Permission = speech == .allowed ? await Self.askMicrophone() : .notAsked
        let recognizer = SFSpeechRecognizer()
        if let p = Self.problem(speech: speech, microphone: microphone, recognizerAvailable: recognizer?.isAvailable ?? false) { return fail(p) }
        guard let recognizer, speech == .allowed, microphone == .allowed else { return fail(.couldNotStart) }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { return fail(.noMicrophone) }
            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            // Keep the audio on the phone whenever this iPhone can recognise speech by itself.
            if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
            self.request = request
            Self.tap(input, format: format, into: request)
            tapped = true
            engine.prepare()
            try engine.start()
            task = Self.recognise(recognizer, request) { [weak self] words, finished, failed in
                Task { @MainActor in
                    guard let self, self.listening else { return }
                    if let words { self.transcript = words }
                    guard finished else { return }
                    let silent = self.transcript.isEmpty
                    self.stop()
                    // Never end without a word: say so when nothing was heard.
                    if failed && silent { self.problem = Self.message(.heardNothing) }
                }
            }
            listening = true
        } catch {
            fail(.couldNotStart)
        }
    }

    // These run off the main thread, so they are kept outside the main actor.
    nonisolated private static func tap(_ input: AVAudioInputNode, format: AVAudioFormat, into request: SFSpeechAudioBufferRecognitionRequest) {
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
    }

    nonisolated private static func recognise(_ recognizer: SFSpeechRecognizer, _ request: SFSpeechAudioBufferRecognitionRequest, _ report: @escaping @Sendable (String?, Bool, Bool) -> Void) -> SFSpeechRecognitionTask {
        recognizer.recognitionTask(with: request) { result, error in
            report(result?.bestTranscription.formattedString, error != nil || (result?.isFinal ?? false), error != nil)
        }
    }

    nonisolated private static func askSpeech() async -> Permission {
        await withCheckedContinuation { done in
            SFSpeechRecognizer.requestAuthorization { status in
                switch status {
                case .authorized: done.resume(returning: .allowed)
                case .denied: done.resume(returning: .denied)
                case .restricted: done.resume(returning: .restricted)
                default: done.resume(returning: .notAsked)
                }
            }
        }
    }

    nonisolated private static func askMicrophone() async -> Permission {
        await withCheckedContinuation { done in
            AVAudioApplication.requestRecordPermission { granted in done.resume(returning: granted ? .allowed : .denied) }
        }
    }
}


// MARK: - The answer, said out loud

/// Reads the assistant's answer aloud with the iPhone's own voice. The words are the answer the
/// AI model on Groq wrote; the voice is made on the phone. With it switched on, the question asks
/// for a short answer that names the time.
@MainActor
final class AnswerVoice: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published private(set) var speaking = false
    private let synth = AVSpeechSynthesizer()

    nonisolated static let briefNote = " Answer briefly, in one or two short sentences, and name the clock time."

    /// The question as sent when the answer will be spoken: the person's words plus a request to keep it short.
    nonisolated static func briefly(_ question: String) -> String {
        String(question.prefix(max(0, ChatLimits.question - briefNote.count))) + briefNote
    }

    /// The answer without formatting marks, for the screen and the voice.
    nonisolated static func plain(_ answer: String) -> String {
        var out = answer.replacingOccurrences(of: "**", with: "").replacingOccurrences(of: "__", with: "").replacingOccurrences(of: "`", with: "")
        out = out.split(separator: "\n", omittingEmptySubsequences: false).map { line -> String in
            var l = String(line)
            while l.hasPrefix("#") { l.removeFirst() }
            if l.hasPrefix("* ") || l.hasPrefix("- ") { l.removeFirst(2) }
            return l.trimmingCharacters(in: .whitespaces)
        }.joined(separator: "\n")
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    override init() {
        super.init()
        synth.delegate = self
    }

    func speak(_ words: String) {
        stop()
        guard !words.isEmpty else { return }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
        try? session.setActive(true)
        let utterance = AVSpeechUtterance(string: words)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        speaking = true
        synth.speak(utterance)
    }

    func stop() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        speaking = false
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.speaking = false }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        Task { @MainActor in self.speaking = false }
    }
}
