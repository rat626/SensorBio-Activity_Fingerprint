import SwiftUI

/// Settings > Direct band: the pairing code, registering this phone, pairing the band,
/// and undoing it. Every step that changes something on Sensor Bio's side says so first.
struct BandView: View {
    @EnvironmentObject private var model: AppModel
    @ObservedObject var band: BandController
    @State private var code = ""
    @State private var codeSaved = Keychain.has(.bandPairingCode)
    @State private var confirmPair = false
    @State private var confirmSignOut = false
    @State private var showPairing = false

    var body: some View {
        Form {
        Group {
            if !BandController.isSupported {
                Section {
                    Label("The iOS Simulator has no Bluetooth, so Direct band cannot run here. Install the app on an iPhone to use it.", systemImage: "antenna.radiowaves.left.and.right.slash")
                        .font(.subheadline)
                }
            }

            Section {
                Label {
                    Text("Pairing here may take the band off your current Sensor Bio account.").font(.subheadline.weight(.semibold))
                } icon: { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
                Text("The Sensor Bio SDK cannot sign in to the account you made in the official app. It registers a separate user for this phone inside your organization and links the band to that user on Sensor Bio's server. Sensor Bio's documents do not say whether the band then leaves your current account. If it does, the Fatigue Map live feed and the official app stop getting new readings from this band until you pair it again in the official app.")
                    .font(.footnote).foregroundStyle(.secondary)
                Text("Scanning and cancelling is safe. The change happens when you press the button on the band.")
                    .font(.footnote).foregroundStyle(.secondary)
            } header: { Text("Read this first") }

            Section {
                LabeledContent("Status", value: band.status)
                if band.started, let on = band.tokenRouteEnabled, !on {
                    Text("Pairing is not switched on on the server yet, so this phone cannot register.").font(.footnote).foregroundStyle(.orange)
                }
                if let p = band.problem {
                    Label(p, systemImage: "exclamationmark.circle").font(.footnote).foregroundStyle(.red)
                }
                if let hr = band.liveHR {
                    LabeledContent("Heart rate from the band", value: "\(Int(hr.value)) bpm, \(Fmt.age(minutes: Date().timeIntervalSince(hr.time) / 60))")
                }
                if let v = band.liveHRV {
                    LabeledContent("HRV (rMSSD) from the band", value: "\(Int(v.value)) ms")
                }
                if let b = band.battery { LabeledContent("Band battery", value: "\(b)%") }
                if let w = band.worn { LabeledContent("Worn", value: w ? "Yes" : "No") }
            } header: { Text("Now") }

            Section {
                SecureField(codeSaved ? "Code saved. Type a new one to replace it" : "Pairing code", text: $code)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Save code") {
                    Keychain.set(.bandPairingCode, code)
                    code = ""
                    codeSaved = Keychain.has(.bandPairingCode)
                    band.problem = nil
                }
                .disabled(code.trimmingCharacters(in: .whitespaces).isEmpty)
                if codeSaved {
                    Button("Remove code", role: .destructive) {
                        Keychain.set(.bandPairingCode, nil)
                        codeSaved = false
                    }
                }
            } header: { Text("1. Pairing code") } footer: {
                Text("The code the Fatigue Map website asks for before it hands this phone a short-lived Sensor Bio token. It is kept in this phone's Keychain. The organization's SDK Key never reaches the phone.")
            }

            Section {
                if band.signedIn {
                    Label("This phone is registered with Sensor Bio.", systemImage: "checkmark.circle.fill").foregroundStyle(.green).font(.subheadline)
                } else {
                    Button(band.busy ? "Registering…" : "Register this phone") { Task { await band.register(base: model.feedBase) } }
                        .disabled(!BandController.isSupported || !codeSaved || band.busy || !band.started)
                }
            } header: { Text("2. Register") } footer: {
                Text("Creates (the first time) or signs back in to this phone's own user in your Sensor Bio organization. It appears in the Sensor Bio dashboard under a random id starting \"fatiguemap-\". This step does not touch the band.")
            }

            Section {
                if let name = band.pairedName {
                    LabeledContent("Paired band", value: name)
                    if !band.connected { Button("Reconnect") { band.reconnect() } }
                    Button("Use Direct band as the data source") { model.source = .band }
                        .disabled(model.source == .band)
                } else {
                    Button("Pair a band…") { confirmPair = true }
                        .disabled(!band.signedIn || !band.bluetoothAvailable)
                    if band.started && !band.bluetoothAvailable {
                        Text("Bluetooth is off or not allowed. Turn it on in Control Center, and allow it for Fatigue Map in the Settings app.")
                            .font(.footnote).foregroundStyle(.orange)
                    }
                }
            } header: { Text("3. Pair") } footer: {
                Text("Close the official Sensor Bio app first: a band talks to one app at a time.")
            }

            Section {
                Button("Go back to the live feed") { model.source = .feed }.disabled(model.source == .feed)
                if band.pairedName != nil {
                    Button("Forget the band on this phone", role: .destructive) { band.unpair() }
                }
                if band.signedIn {
                    Button("Sign out and unlink the band", role: .destructive) { confirmSignOut = true }
                }
            } header: { Text("Undo") } footer: {
                Text("To put things back as they were: sign out and unlink here, then open the official Sensor Bio app and pair the band there again. The live feed picks up once the official app has synced.")
            }
        }
        .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Direct band")
        .navigationBarTitleDisplayMode(.inline)
        .task { await band.start(base: model.feedBase, recheckRoute: true) }
        .alert("Pair the band with this app?", isPresented: $confirmPair) {
            Button("Cancel", role: .cancel) {}
            Button("Scan for bands") { showPairing = true; band.beginPairing() }
        } message: {
            Text("If you go on and press the button on the band, it is linked to this phone's Sensor Bio user. It may stop sending readings to your current account, the official app and the Fatigue Map live feed until you pair it again in the official app.")
        }
        .alert("Sign out and unlink?", isPresented: $confirmSignOut) {
            Button("Cancel", role: .cancel) {}
            Button("Sign out", role: .destructive) { Task { await band.signOut(); if model.source == .band { model.source = .feed } } }
        } message: {
            Text("Sensor Bio unlinks the band from this phone's user and the readings stored by the SDK on this phone are cleared.")
        }
        .sheet(isPresented: $showPairing, onDismiss: { band.endPairing() }) {
            PairingSheet(band: band) { showPairing = false }
        }
    }
}

private struct PairingSheet: View {
    @ObservedObject var band: BandController
    var close: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                switch band.pairing {
                case .scanning(let devices):
                    if devices.isEmpty {
                        ProgressView()
                        Text("Looking for bands nearby…").font(.headline)
                        Text("Keep the band close to the phone. Nothing changes until you press its button.")
                            .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    } else {
                        Text("Choose your band").font(.headline)
                        List(devices) { d in
                            Button { band.select(d.id) } label: {
                                Label(d.name, systemImage: "applewatch.radiowaves.left.and.right")
                            }
                        }
                        .listStyle(.insetGrouped)
                    }
                case .connecting(let name):
                    ProgressView()
                    Text("Connecting to \(name)…").font(.headline)
                case .pressButton(let name):
                    Image(systemName: "hand.tap.fill").font(.system(size: 48)).foregroundStyle(.tint)
                    Text("Press the button on the band").font(.title3.weight(.semibold))
                    Text("\(name) is blinking. Pressing its button links it to this app. To stop without changing anything, tap Cancel instead.")
                        .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                case .paired(let name):
                    Image(systemName: "checkmark.circle.fill").font(.system(size: 48)).foregroundStyle(.green)
                    Text("\(name) is paired").font(.title3.weight(.semibold))
                    Text("The first sync can take a few minutes. Keep the app open. Then choose Direct band as the data source.")
                        .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                case .failed(let why):
                    Image(systemName: "xmark.circle.fill").font(.system(size: 48)).foregroundStyle(.red)
                    Text("Could not pair").font(.title3.weight(.semibold))
                    Text(why).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button("Try again") { band.endPairing(); band.beginPairing() }.buttonStyle(.borderedProminent)
                case nil:
                    ProgressView()
                    Text("Starting…").font(.headline)
                }
                Spacer(minLength: 0)
            }
            .padding(24)
            .navigationTitle("Pair a band")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if case .paired = band.pairing { EmptyView() } else { Button("Cancel") { close() } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if case .paired = band.pairing { Button("Done") { close() } }
                }
            }
        }
        .interactiveDismissDisabled()
    }
}
