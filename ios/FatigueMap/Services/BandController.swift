import Combine
import Foundation
import SensorBioSDK

/// The direct Bluetooth path: the Sensor Bio iOS SDK (SensorBioSDK 7.0.0) behind one object.
///
/// Rules this type keeps:
///  - The SDK is not touched until Direct band is switched on in Settings, so the default
///    live feed never depends on it.
///  - In the iOS Simulator the SDK is never started: there is no Bluetooth there.
///  - The organization SDK Key is never on the phone. The phone holds a pairing code (in
///    the Keychain) which the website swaps for a single-use token, fetched right before
///    `registerUser` and never kept.
///
/// What the SDK documents, and so what this relies on (SDK_INTERFACE.md):
///  - `registerUser(userId:)` "is a register-or-login entry point": the first call for an
///    id creates a password-less user in the organization, later calls sign the same user in.
///    It cannot sign in an account made in the official Sensor Bio app.
///  - Pairing is `beginPairing()`, `selectDevice(id)`, a press of the band's button, then
///    `.paired`. "Nothing is persisted, registered, or reported to the server until the
///    user confirms on the band."
///  - `signOut()` "unlinks the paired device from the account server-side".
///
/// None of this has been run against a band. See ios/README.md.
@MainActor
final class BandController: ObservableObject {

    enum PairingStep: Equatable {
        case scanning([Device])
        case connecting(String)
        case pressButton(String)
        case paired(String)
        case failed(String)
    }

    struct Device: Identifiable, Equatable {
        var id: String
        var name: String
    }

    /// False in the simulator, where the SDK is never started.
    static var isSupported: Bool {
        #if targetEnvironment(simulator)
        return false
        #else
        return true
        #endif
    }

    @Published private(set) var started = false
    @Published private(set) var signedIn = false
    @Published private(set) var pairing: PairingStep?
    @Published private(set) var pairedName: String?
    @Published private(set) var connected = false
    @Published private(set) var bluetoothAvailable = true
    @Published private(set) var syncing = false
    @Published private(set) var percentSynced = 0
    @Published private(set) var battery: Int?
    @Published private(set) var worn: Bool?
    @Published private(set) var liveHR: BandSample?
    @Published private(set) var liveHRV: BandSample?
    @Published private(set) var busy = false
    /// The last problem, in plain words.
    @Published var problem: String?
    /// Whether the website's token route says it is set up. Nil until asked.
    @Published private(set) var tokenRouteEnabled: Bool?

    private var bag = Set<AnyCancellable>()
    private var pairedId: String?
    private let defaults = UserDefaults.standard

    var hasCode: Bool { Keychain.has(.bandPairingCode) }

    /// The id this phone registers with. Random, made once, kept in the Keychain, so a
    /// later sign-in returns to the same SDK user.
    var userId: String {
        if let id = Keychain.get(.bandUserId) { return id }
        let id = "fatiguemap-" + UUID().uuidString.lowercased()
        Keychain.set(.bandUserId, id)
        return id
    }

    /// One line for Settings.
    var status: String {
        if !Self.isSupported { return "Not available in the Simulator" }
        if !started { return "Off" }
        if !bluetoothAvailable { return "Bluetooth is off" }
        if !signedIn { return hasCode ? "Not registered yet" : "Needs the pairing code" }
        guard let name = pairedName else { return "No band paired" }
        if !connected { return "\(name): not connected" }
        return syncing ? "\(name): syncing \(percentSynced)%" : "\(name): connected"
    }

    // MARK: Start

    /// Starts the SDK (once) and restores a stored session. Safe to call again.
    /// It never asks the website for a token: only a tap on Register does that.
    func start(base: String, recheckRoute: Bool = false) async {
        guard Self.isSupported else { return }
        if !started {
            started = true
            SB_SDK.environment = .production
            subscribe()
        }
        if tokenRouteEnabled == nil || recheckRoute { tokenRouteEnabled = await SDKTokenService(base: base).isEnabled() }
        switch await sensorBio.hydrateSession() {
        case .signedIn: signedIn = true
        case .needsRegistration: signedIn = false
        @unknown default: signedIn = false
        }
    }

    private func subscribe() {
        let sdk = sensorBio
        let main = DispatchQueue.main
        sdk.$session.receive(on: main).sink { [weak self] in self?.signedIn = $0 != nil }.store(in: &bag)
        sdk.$connected.receive(on: main).sink { [weak self] in self?.connected = $0 }.store(in: &bag)
        sdk.$bluetoothAvailable.receive(on: main).sink { [weak self] in self?.bluetoothAvailable = $0 }.store(in: &bag)
        sdk.$deviceSyncing.receive(on: main).sink { [weak self] in self?.syncing = $0 }.store(in: &bag)
        sdk.$percentSynced.receive(on: main).sink { [weak self] in self?.percentSynced = $0 }.store(in: &bag)
        sdk.$batteryLevel.receive(on: main).sink { [weak self] in self?.battery = $0 }.store(in: &bag)
        sdk.$worn.receive(on: main).sink { [weak self] in self?.worn = $0 }.store(in: &bag)
        sdk.$pairedDevice.receive(on: main).sink { [weak self] d in
            self?.pairedName = d?.name
            self?.pairedId = d?.macAddress
        }.store(in: &bag)
        sdk.$pairingState.receive(on: main).sink { [weak self] s in self?.pairing = s.map(Self.step) }.store(in: &bag)
        // The stream's own timestamp unit is not documented, so the arrival time is used.
        sdk.hr.receive(on: main).sink { [weak self] _, bpm in
            if bpm > 0 { self?.liveHR = BandSample(time: Date(), value: Double(bpm)) }
        }.store(in: &bag)
        sdk.hrv.receive(on: main).sink { [weak self] _, ms in
            if ms > 0 { self?.liveHRV = BandSample(time: Date(), value: Double(ms)) }
        }.store(in: &bag)
        sdk.deviceLinkFailed.receive(on: main).sink { [weak self] _ in
            self?.problem = "Sensor Bio refused to link this band to the app's user (the band's serial number is tied to a subscription). Pair it again in the official Sensor Bio app and use the live feed."
        }.store(in: &bag)
        sdk.subscriptionLost.receive(on: main).sink { [weak self] in
            self?.problem = "Sensor Bio says the app's user has no active device subscription, so the band will not connect or sync here. Use the live feed."
        }.store(in: &bag)
        sdk.reauthenticationRequired.receive(on: main).sink { [weak self] in
            self?.signedIn = false
            self?.problem = "The band session ended. Open Direct band in Settings and register again."
        }.store(in: &bag)
    }

    static func step(_ s: SB_PairingState) -> PairingStep {
        switch s {
        case .scanning(let found): return .scanning(found.map { Device(id: $0.id, name: $0.name.isEmpty ? "Sensor Bio band" : $0.name) })
        case .connecting(let d): return .connecting(d.name)
        case .awaitingConfirmation(let d): return .pressButton(d.name)
        case .paired(let d): return .paired(d.name)
        case .failed(let why): return .failed(Self.message(why))
        @unknown default: return .failed("The band reported a pairing step this app does not know.")
        }
    }

    static func message(_ f: SB_PairingFailure) -> String {
        switch f {
        case .bluetoothOff: return "Bluetooth is switched off. Turn it on in Control Center or Settings, then try again."
        case .scanTimeout: return "No band was found. Keep it charged and close to the phone, close the official Sensor Bio app, and try again."
        case .connectTimeout: return "The band was found but did not connect in time. Move it closer and try again."
        case .connectionLost: return "The connection dropped while pairing. Try again."
        case .notConfirmed: return "The button on the band was not pressed in time. Nothing was changed. Try again."
        case .deviceUnavailable: return "That band is not available. It may be connected to another phone or app."
        @unknown default: return "Pairing failed."
        }
    }

    // MARK: Register

    /// Fetches a fresh single-use token from the website and registers, or signs back in.
    func register(base: String) async {
        guard Self.isSupported, started, !busy else { return }
        guard let code = Keychain.get(.bandPairingCode) else { problem = SDKTokenError.noCode.errorDescription; return }
        busy = true
        defer { busy = false }
        problem = nil
        do {
            let token = try await SDKTokenService(base: base).mint(code: code)
            SB_SDK.sdkCredentials = SB_SDKCredentials(organizationId: token.organizationId, sdkToken: token.sdkToken)
            switch try await sensorBio.registerUser(userId: userId) {
            case .success:
                signedIn = true
                defaults.set(true, forKey: "bandRegistered")
            case .failure(let errorCode):
                signedIn = false
                problem = "Sensor Bio did not register this phone (\(errorCode))."
            @unknown default:
                problem = "Sensor Bio gave an answer this app does not know."
            }
        } catch let e as SDKTokenError {
            if case .notSetUp = e { tokenRouteEnabled = false }
            problem = e.errorDescription
        } catch {
            problem = "Registering with Sensor Bio failed: \(error.localizedDescription)"
        }
    }

    // MARK: Pair

    func beginPairing() {
        guard Self.isSupported, started, signedIn else { return }
        problem = nil
        sensorBio.beginPairing()
    }

    func select(_ id: String) { sensorBio.selectDevice(id) }

    /// Cancels, or dismisses a finished pairing. Before the button press this leaves no trace.
    func endPairing() {
        guard started else { return }
        sensorBio.endPairing()
    }

    func reconnect() {
        guard started, let pairedId else { return }
        sensorBio.connect(pairedId)
    }

    /// Forgets the band on this phone.
    func unpair() {
        guard started, let pairedId else { return }
        sensorBio.removeDeviceFromPairedDevices(pairedId)
        liveHR = nil
        liveHRV = nil
    }

    /// Signs the app's SDK user out. The SDK docs: this "unlinks the paired device from the
    /// account server-side" and clears the SDK's stored data on this phone.
    func signOut() async {
        guard started else { return }
        busy = true
        defer { busy = false }
        do {
            try await sensorBio.signOut()
            signedIn = false
            defaults.set(false, forKey: "bandRegistered")
            liveHR = nil
            liveHRV = nil
        } catch {
            problem = "Signing out failed: \(error.localizedDescription)"
        }
    }

    // MARK: Read

    /// The last three days the SDK has on the phone (it reads local data first and only
    /// falls back to the server for days from before the band was paired here).
    func history(now: Date) async -> BandHistory {
        var h = BandHistory()
        var steps: [BandSample] = []
        var stepsOK = false
        var hr: [Int64: Double] = [:], hrv: [Int64: Double] = [:]
        var sleeps = Set<SleepEpisode>()
        let cal = Calendar.current
        for back in 0...3 {
            guard let day = cal.date(byAdding: .day, value: -back, to: now) else { continue }
            if let p = try? await sensorBio.getHRPoints(date: day) { for x in p.points { hr[x.epoch] = Double(x.value) } }
            if let p = try? await sensorBio.getHRVPoints(date: day) { for x in p.points { hrv[x.epoch] = Double(x.value) } }
            if let p = try? await sensorBio.getStepsPoints(date: day) {
                stepsOK = true
                steps += p.points.map { BandSample(time: BandMapping.date(epoch: $0.epoch), value: Double($0.steps)) }
            }
            if let items = try? await sensorBio.getSleepSessions(date: day) {
                for s in items where s.end > s.start {
                    sleeps.insert(SleepEpisode(start: BandMapping.date(epoch: s.start), end: BandMapping.date(epoch: s.end)))
                }
            }
        }
        h.hr = hr.map { BandSample(time: BandMapping.date(epoch: $0.key), value: $0.value) }.sorted { $0.time < $1.time }
        h.hrv = hrv.map { BandSample(time: BandMapping.date(epoch: $0.key), value: $0.value) }.sorted { $0.time < $1.time }
        h.steps = stepsOK ? Array(Set(steps.map { [$0.time.timeIntervalSince1970, $0.value] })).map { BandSample(time: Date(timeIntervalSince1970: $0[0]), value: $0[1]) } : nil
        h.sleeps = sleeps.sorted { $0.start < $1.start }
        return h
    }

    /// The snapshot for the Now and My day screens, with clear reasons when there is none.
    func snapshot(base: String, now: Date, age: Int, sleepNeed: Double, groupModerateHR: Double?) async throws -> MySnapshot {
        guard Self.isSupported else {
            throw SourceError.notConfigured("Direct band needs Bluetooth, which the iOS Simulator does not have. Run the app on an iPhone, or pick another data source.")
        }
        await start(base: base)
        guard bluetoothAvailable else { throw SourceError.notConfigured("Bluetooth is off or not allowed. Turn it on, and allow it for Fatigue Map in the Settings app.") }
        guard signedIn else {
            throw SourceError.notConfigured(hasCode ? (problem ?? "This phone is not registered with Sensor Bio yet. Open Settings > Direct band.")
                                                    : "Direct band needs the pairing code. Enter it in Settings > Direct band.")
        }
        guard pairedName != nil else { throw SourceError.notConfigured("No band is paired with this app yet. Open Settings > Direct band to pair.") }
        var snap = try BandMapping.snapshot(await history(now: now), liveHR: liveHR, liveHRV: liveHRV, now: now, age: age,
                                            sleepNeed: sleepNeed, groupModerateHR: groupModerateHR)
        if !connected { snap.notes.insert("The band is not connected right now, so this is the last data it synced.", at: 0) }
        return snap
    }
}
