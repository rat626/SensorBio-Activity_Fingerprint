import SwiftUI

/// Settings > Account. Sign-in is optional: signed out, nothing else in the app changes.
struct AccountSection: View {
    @ObservedObject var account: AccountStore
    @EnvironmentObject private var model: AppModel
    @State private var confirmLink = false
    @State private var confirmSignOut = false

    var body: some View {
        Section {
            switch account.setup {
            case .checking:
                HStack(spacing: 10) { ProgressView(); Text("Checking whether sign-in is available…").foregroundStyle(.secondary) }
            case .notSetUp:
                Label("Sign-in is not set up", systemImage: "person.crop.circle.badge.xmark").foregroundStyle(.secondary)
            case .ready:
                if account.signedIn { signedIn } else {
                    Button { account.showSignIn = true } label: { Label("Sign in or create account", systemImage: "person.crop.circle") }
                }
            }
            if let note = account.note {
                Text(note).font(.footnote).foregroundStyle(BodyState.fatigued.color).fixedSize(horizontal: false, vertical: true)
            }
        } header: { Text("Account") } footer: { Text(footer) }
    }

    @ViewBuilder
    private var signedIn: some View {
        LabeledContent("Signed in", value: account.email ?? "Yes")
        if let info = account.info {
            if let link = info.link {
                LabeledContent("Your band", value: "Linked" + (link.linkedAt.map { " on \(Fmt.day($0))" } ?? ""))
            } else {
                LabeledContent("Your band", value: "Not linked")
                Button("Link the band under my account's email") { confirmLink = true }
                    .disabled(account.busy)
                    .confirmationDialog("Link your band?", isPresented: $confirmLink, titleVisibility: .visible) {
                        Button("Link my band") { Task { await account.linkByEmail() } }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text("Vigil will look up the Sensor Bio band registered under the email you verified for this account, and link it to the account. You can remove the link on the website.")
                    }
            }
            LabeledContent("Teams", value: info.teams.isEmpty ? "None" : info.teams.map(\.name).joined(separator: ", "))
            if !info.invites.isEmpty {
                Text("\(info.invites.count == 1 ? "1 team invitation is" : "\(info.invites.count) team invitations are") waiting on the website.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        } else if account.busy {
            HStack(spacing: 10) { ProgressView(); Text("Reading your account…").foregroundStyle(.secondary) }
        }
        Button("Refresh account") { Task { await account.sync() } }.disabled(account.busy)
        Button("Sign out", role: .destructive) { confirmSignOut = true }
            .confirmationDialog("Sign out of Vigil on this phone?", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { Task { await account.signOut() } }
                Button("Cancel", role: .cancel) {}
            } message: { Text("Your mode and age stay on this phone. The app goes back to the live feed.") }
    }

    private var footer: String {
        switch account.setup {
        case .checking: return "Sign-in is optional. Everything works without it."
        case .notSetUp: return "Sign-in is optional and is not switched on for this copy of the app or the website it reads. Everything else works as it is."
        case .ready:
            if account.isSample { return "Invented account for screenshots. No real person." }
            if !account.signedIn { return "Optional. The same account as the Vigil website. Signed in, your mode and age follow you between the phone and the website, and you can see your own band and your teams. Signed out, everything works as it does now." }
            if account.info?.link == nil, account.info != nil { return "Your mode and age are kept in step with the website. To see your own band here, link it: with the button above, or on the website under Account." }
            return "Your mode and age are kept in step with the website. Your sign-in is held in this phone's Keychain."
        }
    }
}

/// Presents Clerk's sign-in screen over Settings.
struct SignInSheet: ViewModifier {
    @ObservedObject var account: AccountStore

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $account.showSignIn) {
                ClerkBridge.authView { account.showSignIn = false }.tint(Theme.accent)
            }
            .onChange(of: account.signedIn) { _, signedIn in if signedIn { account.showSignIn = false } }
            // Launch argument `-openSignIn YES` shows the sign-in screen (used to check it appears).
            .onAppear { openIfAsked() }
            .onChange(of: account.setup) { _, _ in openIfAsked() }
    }

    private func openIfAsked() {
        if UserDefaults.standard.bool(forKey: "openSignIn"), account.setup == .ready, !account.signedIn { account.showSignIn = true }
    }
}

/// The line under "How do you want to use Vigil?".
struct ModeFooter: View {
    @ObservedObject var account: AccountStore
    var body: some View {
        Text("\(AppMode.changeNote) " + (account.signedIn ? "The choice is saved on this phone and to your account." : "The choice stays on this phone."))
    }
}

/// The extra choice in "Vigil live feed > Show" for a signed-in person with a linked band.
struct AccountPersonOption: View {
    @ObservedObject var account: AccountStore
    @EnvironmentObject private var model: AppModel
    var body: some View {
        // Kept in the list while it is the current choice, so the picker never holds a value it cannot show.
        if account.hasLinkedBand || model.feedPerson == AccountStore.feedPersonTag {
            Text("My account's data").tag(AccountStore.feedPersonTag)
        }
    }
}

/// Team tab: which board to show, for a signed-in person who is in at least one team.
struct TeamChoice: View {
    @ObservedObject var account: AccountStore

    var body: some View {
        if !account.teams.isEmpty {
            Card {
                HStack {
                    Text("Showing").font(.subheadline).foregroundStyle(Theme.muted)
                    Spacer(minLength: 8)
                    Picker("Showing", selection: $account.teamKey) {
                        Text("Public snapshot").tag(String?.none)
                        ForEach(account.teams) { Text($0.name).tag(String?.some($0.key)) }
                    }
                    .pickerStyle(.menu).labelsHidden()
                }
                if account.boardLoading {
                    HStack(spacing: 10) { ProgressView(); Text("Reading your team's bands. This can take up to a minute.").font(.footnote).foregroundStyle(Theme.muted) }
                }
                if let note = account.boardNote {
                    Text(note).font(.footnote).foregroundStyle(BodyState.fatigued.color).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

/// Members of the chosen team who have no hours on the board, and why.
struct TeamMembersWithoutData: View {
    var members: [AccountBoard.Member]

    var body: some View {
        let missing = members.filter { $0.rows.isEmpty }
        if !missing.isEmpty {
            Card("Not on the board today") {
                ForEach(missing) { m in
                    HStack(alignment: .firstTextBaseline) {
                        Text(m.you ? "\(m.name) (you)" : m.name).font(.subheadline).foregroundStyle(Theme.ink)
                        Spacer(minLength: 8)
                        Text(!m.linked ? "No band linked" : (m.error ?? "No readings today"))
                            .font(.caption).foregroundStyle(Theme.muted).multilineTextAlignment(.trailing)
                    }
                }
            }
        }
    }
}
