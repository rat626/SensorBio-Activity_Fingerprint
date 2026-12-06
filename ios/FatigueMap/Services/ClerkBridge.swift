import ClerkKit
import ClerkKitUI
import Observation
import SwiftUI

/// The only file that touches Clerk's iOS SDK. Everything else in the app goes through this,
/// so the app builds its screens and runs with Clerk never started.
///
/// Two rules of the SDK shape this file: `Clerk.shared` must not be read before
/// `Clerk.configure`, and `configure` must only be given a well-formed publishable key
/// (either mistake stops a debug build). So nothing here reads `Clerk.shared` unless
/// `started` is true, and `start` checks the key first (AppConfig.usableKey).
///
/// Clerk keeps the session in this phone's Keychain. This file never logs or stores a token.
@MainActor
enum ClerkBridge {
    private(set) static var started = false

    /// Starts Clerk with a publishable key. Returns false, and starts nothing, for anything else.
    @discardableResult
    static func start(publishableKey raw: String?) -> Bool {
        if started { return true }
        guard let key = AppConfig.usableKey(raw) else { return false }
        Clerk.configure(publishableKey: key)
        started = true
        return true
    }

    /// True once Clerk has reached its server and knows whether someone is signed in.
    static var isLoaded: Bool { started && Clerk.shared.isLoaded }
    static var userId: String? { started ? Clerk.shared.user?.id : nil }
    static var email: String? { started ? Clerk.shared.user?.primaryEmailAddress?.emailAddress : nil }

    /// The plain session token the website's routes accept as "Authorization: Bearer".
    static func token() async throws -> String {
        guard started, let token = try await Clerk.shared.auth.getToken(), !token.isEmpty else {
            throw AccountError.signedOut("You are not signed in.")
        }
        return token
    }

    static func signOut() async throws {
        guard started else { return }
        try await Clerk.shared.auth.signOut()
    }

    /// Calls `onChange` on the main actor each time the signed-in person or the loaded state changes.
    static func watch(_ onChange: @escaping @MainActor () -> Void) {
        guard started else { return }
        withObservationTracking {
            _ = Clerk.shared.user?.id
            _ = Clerk.shared.user?.primaryEmailAddress?.emailAddress
            _ = Clerk.shared.isLoaded
        } onChange: {
            Task { @MainActor in
                onChange()
                watch(onChange)
            }
        }
    }

    /// Clerk's own sign-in and create-account screen. What it offers (email and password,
    /// Google) follows the Clerk dashboard's settings.
    @ViewBuilder
    static func authView(onDone: @escaping @MainActor () -> Void) -> some View {
        if started {
            AuthView(onAuthComplete: onDone).environment(Clerk.shared)
        } else {
            Text("Sign-in is not set up.").padding()
        }
    }
}
