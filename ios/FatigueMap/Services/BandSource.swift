import Foundation

/// A source of live readings straight from the band over Bluetooth.
///
/// What the investigation found (details and links in ios/README.md):
///  - Sensor Bio publishes a native iOS SDK, "SensorBioSDK", as a binary Swift package:
///    https://github.com/GetSensr-io/mobile_sensorbio_sdk_ios_binary (v7.0.0), iOS 18 or later.
///  - The package downloads without credentials, but using it needs an organization SDK key
///    (sbsk_...). That key must stay on a server: the server swaps it for a short-lived,
///    single-use token (POST https://api.sensorbio.com/sdk/v1/token) which the app passes
///    to the SDK. This repository has no such server, and a key must never be in the app.
///  - The SDK signs in its own password-less user inside the organization; the docs do
///    not describe signing an existing Sensor Bio account in.
///
/// So this build ships the protocol and a stub that compiles everywhere. The switch in
/// Settings shows "SDK not installed" until the package is added, and "needs an SDK token"
/// after that. Nothing here has been run against a band: Bluetooth does not work in the
/// iOS Simulator.
protocol BandSource {
    /// Whether the SDK is in this build, and what is still missing.
    var availability: BandAvailability { get }
    /// Starts scanning and pairing. Throws when the SDK or its token is missing.
    func connect() async throws
    func disconnect()
    /// The newest reading, when connected.
    func latestReading() async throws -> LiveReading
}

enum BandAvailability: Equatable {
    case sdkNotInstalled
    case needsSDKToken
    case ready

    var title: String {
        switch self {
        case .sdkNotInstalled: return "SDK not installed"
        case .needsSDKToken: return "SDK installed, needs an SDK token"
        case .ready: return "Ready"
        }
    }

    var detail: String {
        switch self {
        case .sdkNotInstalled:
            return "This build does not include the Sensor Bio iOS SDK. The README lists the steps to add it. Until then, use the live feed or your Sensor Bio account."
        case .needsSDKToken:
            return "The SDK is in this build, but it needs a short-lived token from a server that holds your organization's SDK key. See the README."
        case .ready:
            return "The band can be paired."
        }
    }
}

#if canImport(SensorBioSDK)
import SensorBioSDK

/// The SDK is present. Pairing still needs a token minted by a server, so this reports
/// `.needsSDKToken` and leaves the calls to be filled in against SDK_INTERFACE.md:
///   SB_SDK.environment = .production
///   await sensorBio.hydrateSession()
///   SB_SDK.sdkCredentials = SB_SDKCredentials(organizationId:sdkToken:)
///   try await sensorBio.registerUser(userId: ...)
///   sensorBio.beginPairing(); sensorBio.selectDevice(id); sensorBio.endPairing()
///   sensorBio.hr / sensorBio.hrv  (Combine subjects of (timestamp, value))
///   sensorBio.fetchSteps(date:granularity:forceRemote:)
/// These names are quoted from the SDK's documentation and have not been compiled here.
final class SensorBioBand: BandSource {
    var availability: BandAvailability { .needsSDKToken }
    func connect() async throws { throw SourceError.notConfigured(BandAvailability.needsSDKToken.detail) }
    func disconnect() {}
    func latestReading() async throws -> LiveReading { throw SourceError.notConfigured(BandAvailability.needsSDKToken.detail) }
}
#else
final class SensorBioBand: BandSource {
    var availability: BandAvailability { .sdkNotInstalled }
    func connect() async throws { throw SourceError.notConfigured(BandAvailability.sdkNotInstalled.detail) }
    func disconnect() {}
    func latestReading() async throws -> LiveReading { throw SourceError.notConfigured(BandAvailability.sdkNotInstalled.detail) }
}
#endif
