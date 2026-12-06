import Foundation
import Security

/// Small wrapper over the iOS Keychain. Keys and tokens are stored here and nowhere
/// else: not in UserDefaults, not in the app bundle, not in logs.
enum Keychain {
    enum Item: String, CaseIterable {
        case apiKey = "sensorbio.apiKey"
        case apiUserId = "sensorbio.userId"
        case oauthClientId = "sensorbio.oauth.clientId"
        case oauthClientSecret = "sensorbio.oauth.clientSecret"
        case accessToken = "sensorbio.oauth.accessToken"
        case refreshToken = "sensorbio.oauth.refreshToken"
        /// The code typed in Settings that the website asks for before it hands out an SDK token.
        case bandPairingCode = "sensorbio.band.pairingCode"
        /// The fixed id this phone registers with the Sensor Bio SDK, so re-pairing returns to the same SDK user.
        case bandUserId = "sensorbio.band.userId"
    }

    private static let service = "com.fatiguemap.app"

    static func get(_ item: Item) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: item.rawValue,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        let s = String(data: data, encoding: .utf8)
        return (s?.isEmpty ?? true) ? nil : s
    }

    @discardableResult
    static func set(_ item: Item, _ value: String?) -> Bool {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: item.rawValue,
        ]
        SecItemDelete(base as CFDictionary)
        guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return true }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    static func has(_ item: Item) -> Bool { get(item) != nil }
}
