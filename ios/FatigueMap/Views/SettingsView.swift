import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        NavigationStack {
            Form {
            Group {
                AccountSection(account: model.account)

                Section {
                    Picker(AppMode.question, selection: $model.mode) {
                        ForEach(AppMode.allCases) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                } header: { Text(AppMode.question) } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(model.mode.detail)
                        ModeFooter(account: model.account)
                    }
                }

                if model.mode.hasPersonal {
                    Section {
                        Picker("Source", selection: $model.source) {
                            ForEach(DataSourceKind.allCases) { Text($0.title).tag($0) }
                        }
                        if model.source == .feed {
                            Picker("Show", selection: $model.feedPerson) {
                                Text("Live band wearer").tag("live")
                                ForEach(model.team?.isSample == false ? model.team?.people ?? [] : []) { p in
                                    Text(p.label).tag(p.alias)
                                }
                                AccountPersonOption(account: model.account)
                            }
                        }
                        NavigationLink { SensorBioAccountView() } label: {
                            LabeledContent("My Sensor Bio account", value: accountStatus)
                        }
                        Toggle("Direct band (Bluetooth)", isOn: $model.bandEnabled)
                        if model.bandEnabled {
                            NavigationLink { BandView(band: model.band) } label: {
                                LabeledContent("Pair and status", value: model.band.status)
                            }
                        }
                    } header: { Text("Data") } footer: {
                        Text(model.source.detail + (model.bandEnabled ? " Pairing over Bluetooth may take the band off the account the live feed reads: the pairing screen explains this before anything changes. Not yet proven against a band." : ""))
                    }

                    Section {
                        NavigationLink { AgePage() } label: { LabeledContent("Age", value: "\(model.age)") }
                        NavigationLink { CalendarChoiceView() } label: { Text("Calendars") }
                        NavigationLink { SleepPage() } label: {
                            LabeledContent("Sleep", value: "\(String(format: "%.2f", model.sleepNeed)) h need")
                        }
                        Toggle("Alert before a high-risk event", isOn: Binding(get: { model.notifyBeforeFlagged }, set: { on in
                            model.notifyBeforeFlagged = on
                            if on { Task { await EventNotifier.requestPermission() } } else { EventNotifier.clear() }
                        }))
                    } header: { Text("You") } footer: {
                        Text("The alert comes 30 minutes before, and is scheduled when you open the Calendar tab.")
                    }

                } else {
                    Section {
                        Picker("Team data", selection: Binding(get: { model.source == .sample }, set: { sample in
                            if sample { model.source = .sample } else if model.source == .sample { model.source = .feed }
                        })) {
                            Text("Vigil website").tag(false)
                            Text("Sample data").tag(true)
                        }
                    } header: { Text("Data") } footer: {
                        Text("The website's public snapshot is real hackathon participants, shown under aliases. It is stored, not live. Sample data is invented.")
                    }
                }

                if model.mode.hasTeam {
                    Section {
                        NavigationLink { NamesView() } label: {
                            LabeledContent("Names", value: model.nicknames.isEmpty ? "Aliases only" : "Your own names")
                        }
                    } header: { Text("Team") }
                }

                Section {
                    NavigationLink("Sources and thresholds") { SourcesView() }
                    LabeledContent("Last refreshed", value: model.lastLoaded.map { Fmt.time($0) } ?? "Not yet")
                    Button("Refresh now") { Task { await model.refresh() } }
                } header: { Text("About") } footer: {
                    Text("Vigil is a hackathon project. The states are not a validated fatigue measure and nothing here is medical advice.")
                }
            }
            .listRowBackground(Theme.surface)
            }
            .themedForm()
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .modifier(SignInSheet(account: model.account))
        }
    }

    private var accountStatus: String {
        _ = model.credentialsVersion
        if SensorBioOAuth.isSignedIn { return "Signed in" }
        if Keychain.has(.apiKey) { return "API key saved" }
        return "Not configured"
    }
}

/// Settings > Age: the stepper and what age changes.
private struct AgePage: View {
    var body: some View {
        Form {
            Group {
                Section { AgeControl() }
                Section { AgeExplainer().padding(.vertical, 4) } header: { Text("What age changes, and what it does not") }
            }
            .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Age")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Settings > Sleep: sleep need and the usual bed and wake times.
private struct SleepPage: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Form {
            Group {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("Sleep need")
                            Spacer()
                            Text("\(String(format: "%.2f", model.sleepNeed)) h").monospacedDigit().foregroundStyle(.secondary)
                        }
                        Slider(value: $model.sleepNeed, in: 6...10, step: 0.01)
                        if abs(model.sleepNeed - Science.sleepNeedHours) > 0.005 {
                            Button("Back to 8.16 h") { model.sleepNeed = Science.sleepNeedHours }.font(.footnote)
                        }
                    }
                    hourPicker("Usual bedtime", $model.usualBedHour)
                    hourPicker("Usual wake time", $model.usualWakeHour)
                } footer: {
                    Text("8.16 h is the sleep need from Van Dongen et al. 2003. Sleep short of it is added to hours awake. The usual times are used only for nights with no recorded sleep, and for tomorrow.")
                }
            }
            .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Sleep")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func hourPicker(_ title: String, _ value: Binding<Double>) -> some View {
        DatePicker(title, selection: Binding(
            get: { Calendar.current.startOfDay(for: Date()).addingTimeInterval(value.wrappedValue * 3600) },
            set: { d in
                let c = Calendar.current.dateComponents([.hour, .minute], from: d)
                value.wrappedValue = Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60
            }), displayedComponents: .hourAndMinute)
    }
}

/// Sign-in and API key for the "My Sensor Bio account" source.
struct SensorBioAccountView: View {
    @EnvironmentObject private var model: AppModel
    @State private var clientId = ""
    @State private var clientSecret = ""
    @State private var redirect = SensorBioOAuth.redirectURI
    @State private var pasted = ""
    @State private var apiKey = ""
    @State private var userId = ""
    @State private var message: String?
    @State private var busy = false
    @State private var oauth = OAuthSession()

    var body: some View {
        Form {
        Group {
            Section {
                LabeledContent("Status", value: status)
                if model.source != .sensorBio {
                    Button("Use this as the data source") { model.source = .sensorBio }
                }
            }

            Section {
                SecureField(Keychain.has(.apiKey) ? "A key is saved. Paste to replace." : "Paste your API key", text: $apiKey)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField(Keychain.has(.apiUserId) ? "A user id is saved. Paste to replace." : "User id (optional)", text: $userId)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Save key") {
                    if !apiKey.isEmpty { Keychain.set(.apiKey, apiKey) }
                    if !userId.isEmpty { Keychain.set(.apiUserId, userId) }
                    apiKey = ""; userId = ""
                    message = "Saved to the Keychain."
                    model.credentialsChanged()
                }
                .disabled(apiKey.isEmpty && userId.isEmpty)
                if Keychain.has(.apiKey) {
                    Button("Remove key", role: .destructive) {
                        Keychain.set(.apiKey, nil); Keychain.set(.apiUserId, nil)
                        message = "Key removed."
                        model.credentialsChanged()
                    }
                }
            } header: { Text("Simplest: paste an API key") } footer: {
                Text("Sent as \"Authorization: APIKey …\". An organization key reads one member at a time, so add that member's user id. The key never leaves the Keychain except in requests to api.sensorbio.com.")
            }

            Section {
                if SensorBioOAuth.config == nil {
                    Text("Not configured: enter the client id and secret of an OAuth application from platform.sensorbio.com > Developers.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                TextField(Keychain.has(.oauthClientId) ? "Client id saved. Paste to replace." : "Client id", text: $clientId)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField(Keychain.has(.oauthClientSecret) ? "Client secret saved. Paste to replace." : "Client secret", text: $clientSecret)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Redirect address", text: $redirect)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                Button("Save sign-in settings") {
                    if !clientId.isEmpty { Keychain.set(.oauthClientId, clientId) }
                    if !clientSecret.isEmpty { Keychain.set(.oauthClientSecret, clientSecret) }
                    UserDefaults.standard.set(redirect, forKey: SensorBioOAuth.redirectDefaultsKey)
                    clientId = ""; clientSecret = ""
                    message = "Saved."
                    model.credentialsChanged()
                }
                if SensorBioOAuth.isSignedIn {
                    Button("Sign out", role: .destructive) {
                        SensorBioOAuth.signOut()
                        message = "Signed out."
                        model.credentialsChanged()
                    }
                } else {
                    Button(busy ? "Signing in…" : "Sign in with Sensor Bio") { run { try await oauth.signIn() } }
                        .disabled(busy || SensorBioOAuth.config == nil)
                }
            } header: { Text("Sign in (OAuth)") } footer: {
                Text("The redirect address must match the one registered for your OAuth application exactly. The app can catch \(SensorBioOAuth.defaultRedirect). Sensor Bio's documentation asks for an https address in production and says a client secret belongs on a server, so entering yours here is a shortcut for a demo on your own phone. This sign-in has not been tested: no client id was available when the app was built.")
            }

            if let config = SensorBioOAuth.config, !SensorBioOAuth.isSignedIn {
                Section {
                    Link("Open the sign-in page in Safari", destination: SensorBioOAuth.authorizeURL(config, state: "manual"))
                    TextField("Paste the address you were sent to", text: $pasted)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    Button("Finish sign-in") {
                        run {
                            guard let url = URL(string: pasted.trimmingCharacters(in: .whitespacesAndNewlines)) else {
                                throw SourceError.badResponse("That is not an address.")
                            }
                            try await SensorBioOAuth.exchange(code: SensorBioOAuth.code(fromRedirect: url, expectedState: "manual"), config: config)
                        }
                    }
                    .disabled(pasted.isEmpty || busy)
                } header: { Text("If your redirect is a web address") } footer: {
                    Text("After you approve, the browser goes to your redirect address with ?code=… on the end. Copy that whole address and paste it here.")
                }
            }

            if let message {
                Section { Text(message).font(.footnote) }
            }
        }
        .listRowBackground(Theme.surface)
        }
        .themedForm()
        .navigationTitle("Sensor Bio account")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var status: String {
        _ = model.credentialsVersion
        if SensorBioOAuth.isSignedIn { return "Signed in" }
        if Keychain.has(.apiKey) { return "API key saved" }
        return "Not configured"
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        message = nil
        Task {
            do {
                try await work()
                message = "Signed in."
            } catch {
                message = (error as? LocalizedError)?.errorDescription ?? "Sign-in failed."
            }
            busy = false
            model.credentialsChanged()
        }
    }
}
