import Foundation
import SwiftUI

enum DataSourceKind: String, CaseIterable, Identifiable {
    case feed, sensorBio, band, sample
    var id: String { rawValue }
    var title: String {
        switch self {
        case .feed: return "Vigil live feed"
        case .sensorBio: return "My Sensor Bio account"
        case .band: return "Direct band (Bluetooth)"
        case .sample: return "Sample data"
        }
    }
    var detail: String {
        switch self {
        case .feed: return "The band reading the Vigil website shows, checked once a minute. No sign-in."
        case .sensorBio: return "Your own readings from Sensor Bio, with your sign-in or a key you paste. States are worked out on this phone."
        case .band: return "Straight from the band over Bluetooth, through the Sensor Bio SDK. Needs a pairing code and a real iPhone. Not yet proven against a band."
        case .sample: return "Invented numbers so you can try the app with no band and no network."
        }
    }
}

enum AppTab: String, CaseIterable {
    case now, day, team, board, calendar, settings
}

enum LoadState: Equatable {
    case idle, loading, loaded
    case failed(String)
}

/// Where the model's sleep times came from, so the screens can say so.
enum SleepBasis: Equatable {
    case recorded(SleepEpisode)
    case wakeTimeOnly(Date)
    case assumed
}

struct Forecast {
    var curve: SleepinessCurve
    var habits: SleepHabits
    var basis: SleepBasis
    var now: Date
}

/// App state: settings, the loaded snapshot, and the forecast built from them.
/// Settings (including age) are kept in UserDefaults on this device only. Keys and
/// tokens are kept in the Keychain (Keychain.swift).
@MainActor
final class AppModel: ObservableObject {
    private let defaults = UserDefaults.standard

    @Published var tab: AppTab
    /// Personal, Team or Both. Kept on this phone, and on the person's account when signed in.
    @Published var mode: AppMode { didSet { defaults.set(mode.rawValue, forKey: AppMode.defaultsKey); tab = mode.resolve(tab); account.phoneChanged(mode: mode) } }
    @Published var source: DataSourceKind { didSet { defaults.set(source.rawValue, forKey: "source"); sourceChanged() } }
    /// "live" for the band wearer on the website, or a participant alias from the public snapshot.
    @Published var feedPerson: String { didSet { defaults.set(feedPerson, forKey: "feedPerson"); sourceChanged() } }
    @Published var feedBase: String { didSet { defaults.set(feedBase, forKey: "feedBase") } }
    @Published var age: Int { didSet { defaults.set(age, forKey: "age"); recomputeAfterSettings(); if ageConfirmed { account.phoneChanged(age: age) } } }
    @Published var ageConfirmed: Bool { didSet { defaults.set(ageConfirmed, forKey: "ageConfirmed"); if ageConfirmed { account.phoneChanged(age: age) } } }
    @Published var sleepNeed: Double { didSet { defaults.set(sleepNeed, forKey: "sleepNeed"); recomputeAfterSettings() } }
    @Published var usualBedHour: Double { didSet { defaults.set(usualBedHour, forKey: "usualBedHour") } }
    @Published var usualWakeHour: Double { didSet { defaults.set(usualWakeHour, forKey: "usualWakeHour") } }
    @Published var bandEnabled: Bool { didSet { defaults.set(bandEnabled, forKey: "bandEnabled") } }
    @Published var notifyBeforeFlagged: Bool { didSet { defaults.set(notifyBeforeFlagged, forKey: "notifyBeforeFlagged") } }

    @Published private(set) var snapshot: MySnapshot?
    @Published private(set) var team: TeamBoard?
    @Published private(set) var feedPeople: [FeedPerson] = []
    @Published private(set) var groupModerateHR: Double?
    @Published private(set) var loadState: LoadState = .idle
    @Published private(set) var teamError: String?
    /// The engine's signals file (or the invented sample), once a load has finished.
    @Published private(set) var signalsFile: SignalsFile?
    @Published private(set) var signalsLoaded = false
    private var signalsFetchedAt: Date?
    /// Flags dismissed with one tap. Kept on this phone only.
    @Published private(set) var dismissals = SignalDismissals.load()

    func setDismissed(_ dismissed: Bool, alias: String, flagKey: String) {
        if dismissed { dismissals.dismiss(alias: alias, flagKey: flagKey) } else { dismissals.undo(alias: alias, flagKey: flagKey) }
        dismissals.save()
    }

    /// Names given to stored participants for the team screens. Kept on this phone only.
    @Published private(set) var nicknames = Nicknames.load()

    func setNickname(_ name: String, alias: String) {
        nicknames.set(name, for: alias)
        nicknames.save()
    }

    func resetNicknames() {
        nicknames.reset()
        nicknames.save()
    }

    /// Taps on "How sleepy do you feel right now?". Kept on this phone only.
    @Published private(set) var ratings = SleepinessRating.load()

    /// Who a rating belongs to: the alias being followed, "account", or the source's name.
    var ratingPerson: String { followingAccount ? AccountStore.feedPersonTag : (followedAlias ?? source.rawValue) }

    func addRating(felt: Int, predicted: Double?) {
        let t = currentTime()
        ratings.append(SleepinessRating(person: ratingPerson, t: t, hour: t.hourStart, felt: felt, predicted: predicted.map { ($0 * 100).rounded() / 100 }))
        SleepinessRating.save(ratings)
    }

    func deleteRating(_ rating: SleepinessRating) {
        ratings.removeAll { $0.id == rating.id }
        SleepinessRating.save(ratings)
    }

    /// The alias the personal screens are following, when the source has one.
    @Published private(set) var followedAlias: String?
    /// True while the personal screens show the signed-in person's own account data.
    @Published private(set) var followingAccount = false
    @Published private(set) var lastLoaded: Date?
    /// The clock the screens read, refreshed every 20 s so ages keep counting.
    @Published private(set) var now: Date
    /// Bumped when a key or sign-in changes, so Settings redraws.
    @Published var credentialsVersion = 0

    /// Set by the launch argument `-fixedNow 2026-12-06T21:30:00-06:00`, for repeatable screenshots.
    private let fixedNow: Date?
    private var pollTask: Task<Void, Never>?
    private let sensorBio = SensorBioSource()
    let band = BandController()
    /// Optional sign-in to the Vigil website. Does nothing while signed out.
    let account = AccountStore()
    /// States seen from the live feed while the app has been running, by hour.
    private var seenLive: [Date: BodyState] = [:]

    init() {
        let d = UserDefaults.standard
        // `-key value` launch arguments land in UserDefaults, which is how the README's
        // screenshot commands pick a tab and a source.
        let m = AppMode(rawValue: d.string(forKey: AppMode.defaultsKey) ?? "") ?? .both
        mode = m
        tab = m.resolve(AppTab(rawValue: d.string(forKey: "tab") ?? "") ?? m.tabs[0])
        source = DataSourceKind(rawValue: d.string(forKey: "source") ?? "") ?? .feed
        feedPerson = d.string(forKey: "feedPerson") ?? "live"
        feedBase = d.string(forKey: "feedBase") ?? FeedClient.defaultBase
        age = d.object(forKey: "age") as? Int ?? Science.assumedAge
        ageConfirmed = d.bool(forKey: "ageConfirmed")
        sleepNeed = d.object(forKey: "sleepNeed") as? Double ?? Science.sleepNeedHours
        usualBedHour = d.object(forKey: "usualBedHour") as? Double ?? Science.fallbackBedHour
        usualWakeHour = d.object(forKey: "usualWakeHour") as? Double ?? Science.fallbackWakeHour
        bandEnabled = d.bool(forKey: "bandEnabled")
        notifyBeforeFlagged = d.bool(forKey: "notifyBeforeFlagged")
        fixedNow = FeedDate.parse(d.string(forKey: "fixedNow"))
        now = fixedNow ?? Date()
        account.model = self
    }

    private func currentTime() -> Date { fixedNow ?? Date() }

    // MARK: Loading

    func start() {
        guard pollTask == nil else { return }
        // Sign-in is optional and never waited for: the screens load whether or not this finishes.
        Task { await account.start(base: feedBase) }
        pollTask = Task { [weak self] in
            var ticks = 0
            while !Task.isCancelled {
                guard let self else { return }
                if ticks % 3 == 0 { await self.refresh() }       // about once a minute
                self.now = self.currentTime()
                ticks += 1
                try? await Task.sleep(nanoseconds: 20_000_000_000)
            }
        }
    }

    private func sourceChanged() {
        snapshot = nil
        followedAlias = nil
        if signalsFile?.invented == true { signalsFile = nil; signalsLoaded = false }
        loadState = .idle
        Task { await sensorBio.reset(); await refresh() }
    }

    private func recomputeAfterSettings() {
        // Age and sleep need feed the rules, so states worked out on the phone are redone.
        Task { await refresh() }
    }

    func credentialsChanged() {
        credentialsVersion += 1
        Task { await sensorBio.reset(); if source == .sensorBio { await refresh() } }
    }

    func refresh() async {
        let now = currentTime()
        self.now = now
        if snapshot == nil { loadState = .loading }
        do {
            let snap: MySnapshot
            switch source {
            case .sample:
                snap = SampleData.snapshot(now: now, age: age, sleepNeed: sleepNeed)
                team = SampleData.teamBoard(now: now, age: age, sleepNeed: sleepNeed)
                teamError = nil
                signalsFile = SampleSignals.load()
                signalsLoaded = true
                signalsFetchedAt = nil
                followedAlias = SampleSignals.alias
            case .feed:
                await loadTeamIfNeeded()
                await loadSignalsIfNeeded()
                snap = try await loadFeed(now: now)
            case .sensorBio:
                await loadTeamIfNeeded()
                snap = try await loadSensorBio(now: now)
            case .band:
                await loadTeamIfNeeded()
                guard bandEnabled else { throw SourceError.notConfigured("Direct band is switched off. Turn it on in Settings.") }
                snap = try await band.snapshot(base: feedBase, now: now, age: age, sleepNeed: sleepNeed, groupModerateHR: groupModerateHR)
            }
            // The website already applies the account's own age to "My account's data".
            // A live reading that meets the engine's "Possibly asleep" rule is never counted as a waking state.
            let shown = (source == .feed && !followingAccount ? applyAge(to: snap) : snap)
                .markingPossiblyAsleep(signalsFile?.possiblyAsleep, alias: followedAlias)
            if shown.possiblyAsleep, let hour = shown.reading?.time.hourStart, seenLive[hour] != nil { seenLive[hour] = .unknown }
            snapshot = shown
            loadState = .loaded
            lastLoaded = now
        } catch {
            loadState = .failed((error as? LocalizedError)?.errorDescription ?? "Something went wrong.")
        }
    }

    private var feedClient: FeedClient { FeedClient(base: feedBase) }

    /// The label for an alias in the stored snapshot: "Participant A". Never a real name.
    func label(forAlias alias: String) -> String {
        team?.people.first { $0.alias == alias }?.label ?? (alias.count <= 2 ? "Participant \(alias)" : alias)
    }

    /// What the Body screen shows for the person being followed.
    var bodyContent: BodyContent {
        BodyContent.resolve(file: signalsFile, loaded: signalsLoaded, alias: followedAlias, source: source,
                            live: source == .feed && feedPerson == "live" && snapshot?.isLive == true)
    }

    /// signals.json from the website. Fetched once, then every 10 minutes; a missing file is
    /// tried again after a minute, because the site may not have been redeployed yet.
    private func loadSignalsIfNeeded() async {
        let age = signalsFetchedAt.map { Date().timeIntervalSince($0) }
        if let age, signalsFile?.invented == false, age < 600 { return }
        if let age, signalsFile == nil, age < 60 { return }
        signalsFile = await feedClient.signals()
        signalsLoaded = true
        signalsFetchedAt = Date()
    }

    /// The team board and the public snapshot. Fetched once, then every 10 minutes.
    private func loadTeamIfNeeded() async {
        if let team, !team.isSample, Date().timeIntervalSince(team.fetchedAt) < 600 { return }
        do {
            let (board, people) = try await feedClient.team()
            team = board
            feedPeople = people
            teamError = nil
            groupModerateHR = (try? await feedClient.map())?.hrModerate
        } catch {
            if team?.isSample ?? true { team = nil }
            teamError = (error as? LocalizedError)?.errorDescription ?? "The team data could not be loaded."
        }
    }

    private func loadFeed(now: Date) async throws -> MySnapshot {
        followingAccount = false
        var accountNote: String?
        if feedPerson == AccountStore.feedPersonTag {
            do {
                let snap = try Self.accountSnapshot(try await account.timeline(), now: now)
                followedAlias = nil
                followingAccount = true
                return snap
            } catch {
                // The account's data could not be had: carry on with the live band, and say so.
                let why = (error as? LocalizedError)?.errorDescription ?? "The request did not finish."
                accountNote = "Your account's data could not be loaded (\(why)) Showing the live band instead."
            }
        }
        if feedPerson == "live" || accountNote != nil {
            do {
                let body = try await feedClient.now()
                guard let p = body.people.first(where: { $0.live != false }) else {
                    throw SourceError.noRecentReading("The live route answered with no reading.")
                }
                let t = p.t ?? now.addingTimeInterval(-(p.readingAgeMinutes ?? 0) * 60)
                let reading = LiveReading(time: t, hr: p.hr, rmssd: p.rmssd,
                                          rmssdTime: p.rmssdAgeMinutes.map { now.addingTimeInterval(-$0 * 60) },
                                          steps: p.steps, hoursAwake: p.hoursAwake, sleepHours: p.sleepHours, effectiveAwake: p.effectiveAwake)
                followedAlias = p.alias
                seenLive[t.hourStart] = p.state
                seenLive = seenLive.filter { now.timeIntervalSince($0.key) < 48 * 3600 }
                let rows = seenLive.keys.sorted().map { HourRow(start: $0, state: seenLive[$0] ?? .unknown, basis: .engine) }
                var notes = ["This is the band the Vigil website follows. Its state is worked out on the website's server."]
                if p.hoursAwake == nil { notes.append("The feed did not say how long the wearer has been awake, so predicted sleepiness uses the usual sleep times in Settings.") }
                if p.follow == "auto" { notes.insert(Self.followsNewestNote, at: 0) }
                if let accountNote { notes.insert(accountNote, at: 0) }
                // The website's own "Possibly asleep" answer is preferred; the phone's copy of the rule is the fallback (in refresh).
                return MySnapshot(personLabel: "Live band", state: p.state, stateBasis: .engine, reading: reading, rows: rows,
                                  lastWake: p.hoursAwake.map { t.addingTimeInterval(-$0 * 3600) },
                                  isLive: true, asOf: now, notes: notes)
                    .markingPossiblyAsleep(saidByWebsite: p.possiblyAsleep)
            } catch {
                // No live reading: show the first person of the public snapshot instead, and say so.
                let why = (error as? LocalizedError)?.errorDescription ?? "No live reading."
                guard let first = team?.people.first(where: { !$0.rows.isEmpty }), !(team?.isSample ?? true) else { throw error }
                followedAlias = first.alias
                var snap = participantSnapshot(first)
                snap.notes.insert("No live band reading right now (\(why)) Showing \(first.label) from the public snapshot instead.", at: 0)
                if let accountNote { snap.notes.insert(accountNote, at: 0) }
                return snap
            }
        }
        guard let person = team?.people.first(where: { $0.alias == feedPerson }), !person.rows.isEmpty else {
            throw SourceError.badResponse(teamError ?? "\(feedPerson) is not in the public snapshot.")
        }
        followedAlias = person.alias
        return participantSnapshot(person)
    }

    /// Said when the website's live row is set to follow the newest band (`follow: "auto"`).
    static let followsNewestNote = "This row follows whichever band synced most recently, so it can be a different wearer from one reading to the next."

    /// The signed-in person's own hours from the band linked to their account
    /// (GET /api/me/timeline). States are the website's; nothing is recomputed here.
    static func accountSnapshot(_ timeline: AccountTimeline, now: Date) throws -> MySnapshot {
        guard let last = timeline.rows.last else {
            throw SourceError.noRecentReading("Your linked band has no hours to show yet.")
        }
        let age = timeline.readingAgeMinutes
        // Treated as live while the newest reading is under two hours old.
        let live = age.map { $0 < 120 } ?? false
        let time = age.map { now.addingTimeInterval(-$0 * 60) } ?? timeline.asOf ?? last.start
        let records = timeline.rows.map { HourlyRecord(start: $0.start, asleep: $0.state == .asleep) }
        let reading = LiveReading(time: time, hr: last.hr, rmssd: last.rmssd, rmssdTime: last.rmssd == nil ? nil : last.start, steps: last.steps,
                                  sleepHours: last.sleepHours, effectiveAwake: last.effectiveAwake)
        return MySnapshot(personLabel: "You", state: last.state, stateBasis: last.state == .asleep ? .asleep : .engine,
                          reading: reading, rows: timeline.rows, sleeps: Pipeline.sleeps(in: records),
                          isLive: live, asOf: live ? now : last.start.addingTimeInterval(3600),
                          notes: ["From the band linked to your Vigil account. States are worked out on the website's server."
                                  + (live ? "" : " The newest reading is not recent, so this is shown as of its last hour.")])
    }

    /// A person from the website's public snapshot (aliases only), as of their newest hour.
    private func participantSnapshot(_ person: TeamPerson) -> MySnapshot {
        let rows = person.rows
        let last = rows[rows.count - 1]
        let records = rows.map { HourlyRecord(start: $0.start, asleep: $0.state == .asleep) }
        let reading = LiveReading(time: last.start, hr: last.hr, rmssd: last.rmssd, rmssdTime: last.rmssd == nil ? nil : last.start, steps: last.steps,
                                  sleepHours: last.sleepHours, effectiveAwake: last.effectiveAwake)
        let feed = feedPeople.first { $0.alias == person.alias }
        let newest = team?.people.compactMap { $0.rows.last?.start }.max()
        var snap = MySnapshot(personLabel: person.label, state: last.state, stateBasis: last.state == .asleep ? .asleep : .engine,
                          reading: reading, rows: rows, sleeps: Pipeline.sleeps(in: records), restingHR: feed?.hrRest,
                          isLive: false, asOf: last.start.addingTimeInterval(3600),
                          notes: ["A stored snapshot from the Vigil website, not a live reading. States and predicted sleepiness for past hours are the state engine's own."])
        snap.behindMinutes = newest.map { max(0, $0.timeIntervalSince(last.start) / 60) }
        return snap
    }

    private func loadSensorBio(now: Date) async throws -> MySnapshot {
        let auth: SensorBioAuth
        let identity: String
        if SensorBioOAuth.isSignedIn {
            auth = .bearer(try await SensorBioOAuth.validAccessToken(now: Date()))
            identity = "oauth"
        } else if let key = Keychain.get(.apiKey) {
            let user = Keychain.get(.apiUserId)
            auth = .apiKey(key, userId: user)
            identity = "key:\(user ?? "")"
        } else {
            throw SourceError.notConfigured("Not configured. In Settings, sign in to Sensor Bio or paste an API key.")
        }
        return try await sensorBio.load(client: SensorBioClient(auth: auth), identity: identity, now: now, age: age,
                                        sleepNeed: sleepNeed, groupModerateHR: groupLine(age: age))
    }

    // MARK: Age and the Active heart-rate line

    /// The website's group Active line is published for the engine's assumed age of 25.
    /// The line is resting + 0.40 x (HRmax - resting), so the group's resting heart rate can
    /// be read back out of it and the line redrawn for another age.
    var groupRestingHR: Double? {
        guard let line = groupModerateHR else { return nil }
        let rest = (line - Science.moderateHeartRateReserve * Science.hrMax(age: Science.assumedAge)) / (1 - Science.moderateHeartRateReserve)
        return rest > 30 && rest < 110 ? rest : nil
    }

    func groupLine(age: Int) -> Double? { groupRestingHR.map { Science.moderateHeartRate(resting: $0, age: age) } }

    struct ActiveLine: Equatable {
        var bpm: Double
        var resting: Double
        /// True when the resting heart rate is this person's own (median over sleep).
        var own: Bool
    }

    /// The heart rate at or above which an hour counts as Active without steps, for an age.
    func activeLine(age: Int) -> ActiveLine? {
        if let rest = snapshot?.restingHR { return ActiveLine(bpm: Science.moderateHeartRate(resting: rest, age: age), resting: rest, own: true) }
        if let rest = groupRestingHR { return ActiveLine(bpm: Science.moderateHeartRate(resting: rest, age: age), resting: rest, own: false) }
        return nil
    }

    /// The website's data is built with the assumed age of 25. With another age given, the
    /// engine's per-hour heart-rate rule is re-applied as the website does (web/lib/age.ts):
    /// a waking hour whose heart rate reaches the line for this age is Active. Hours that are
    /// Active only because of the age-25 line are left as they are, because their state
    /// without the heart-rate route needs the engine.
    private func applyAge(to snap: MySnapshot) -> MySnapshot {
        guard ageConfirmed, age != Science.assumedAge else { return snap }
        let rest = snap.restingHR ?? groupRestingHR
        guard let rest else { return snap }
        let line = Science.moderateHeartRate(resting: rest, age: age)
        var out = snap
        var changed = 0
        out.rows = snap.rows.map { r in
            guard r.state != .asleep, r.state != .active, let hr = r.hr, hr >= line else { return r }
            var r = r
            r.state = .active
            changed += 1
            return r
        }
        if snap.state != .asleep, snap.state != .active, let hr = snap.reading?.hr, hr >= line {
            out.state = .active
            out.notes.append("Shown as Active because the heart rate reaches your line for age \(age) (\(Int(line.rounded())) bpm).")
        }
        if changed > 0 {
            out.notes.append("With age \(age), \(changed) past \(changed == 1 ? "hour counts" : "hours count") as Active by heart rate that did not at the assumed age of \(Science.assumedAge).")
        }
        return out
    }

    // MARK: Forecast

    /// "Now" for the me screens: the real time for a live reading, the snapshot's own time otherwise.
    var referenceNow: Date { (snapshot?.isLive ?? true) ? now : (snapshot?.asOf ?? now) }

    var settingsHabits: SleepHabits { SleepHabits(bedHour: usualBedHour, wakeHour: usualWakeHour, basis: .settings) }

    var habits: SleepHabits {
        SleepHabits.from(recorded: snapshot?.sleeps ?? [], timeZone: .current) ?? settingsHabits
    }

    /// The sleepiness model along the recorded sleeps, with usual nights assumed where
    /// nothing is recorded. A recorded sleep is used only if it ended in the 30 hours before
    /// `at` (as the website does); older than that, hours awake would be a guess.
    func forecast(at moment: Date, stayAwakeUntil: Date, through: Date) -> Forecast {
        ForecastBuilder.make(sleeps: snapshot?.sleeps ?? [], lastWake: snapshot?.lastWake, habits: habits, at: moment,
                             stayAwakeUntil: stayAwakeUntil, through: through)
    }

    /// For Now and My day: the rest of the reference day is drawn as if the person stays awake.
    func dayForecast() -> Forecast {
        let ref = referenceNow
        let endOfDay = Calendar.current.startOfDay(for: ref).addingTimeInterval(24 * 3600)
        return forecast(at: ref, stayAwakeUntil: endOfDay, through: endOfDay.addingTimeInterval(24 * 3600))
    }

    /// For the Calendar: always anchored on the real clock, because events are real.
    func calendarForecasts() -> (today: Forecast, tomorrow: Forecast) {
        let endOfToday = Calendar.current.startOfDay(for: now).addingTimeInterval(24 * 3600)
        let through = endOfToday.addingTimeInterval(48 * 3600)
        // In the small hours, before the usual wake time, "today" still has a night's sleep ahead of it.
        let inSleepWindow = SleepPlan.currentSleepWindow(now: now, habits: habits, calendar: .current) != nil
        return (forecast(at: now, stayAwakeUntil: inSleepWindow ? now : endOfToday, through: through),
                forecast(at: now, stayAwakeUntil: now, through: through))
    }
}
