import CryptoKit
import Foundation
import Security

/// Keys shared to the app from other apps (the share extension), waiting for the vault to open.
///
/// The extension can't open the vault: it has no vault key and may not ask for a passkey. So it
/// seals what was shared to a public key the app left in the shared container (HPKE, P-256), and
/// only the app, with the private key in its own keychain, can read it back. An entry is deleted as
/// soon as the app has shown it. Nothing here ever leaves the phone.
enum Inbox {
    static let group = Bundle.main.object(forInfoDictionaryKey: "TBAppGroup") as? String ?? "group.dev.keysquirrel.app"
    static let suite = HPKE.Ciphersuite.P256_SHA256_AES_GCM_256
    static let info = Data("keysquirrel/v1/inbox".utf8)

    struct Entry: Codable, Identifiable, Sendable {
        var id = UUID()
        var text: String
        var at = Date()
    }

    private struct Sealed: Codable {
        var encapsulated: Data
        var ciphertext: Data
    }

    static var folder: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("Inbox", isDirectory: true)
    }
    private static var publicKeyFile: URL? { folder?.appendingPathComponent("key.pub") }

    // MARK: the extension's side

    enum PutError: Error { case appNeverOpened, noContainer }

    static func put(_ text: String) throws {
        guard let folder, let pubFile = publicKeyFile else { throw PutError.noContainer }
        guard let raw = try? Data(contentsOf: pubFile), let pub = try? P256.KeyAgreement.PublicKey(rawRepresentation: raw) else {
            throw PutError.appNeverOpened
        }
        var sender = try HPKE.Sender(recipientKey: pub, ciphersuite: suite, info: info)
        let ct = try sender.seal(try JSONEncoder().encode(Entry(text: text)))
        let data = try JSONEncoder().encode(Sealed(encapsulated: sender.encapsulatedKey, ciphertext: ct))
        try data.write(to: folder.appendingPathComponent("\(UUID().uuidString).sealed"), options: [.atomic, .completeFileProtection])
    }

    // MARK: the app's side

    /// Make sure the extension has a key to seal to. Called at every launch; cheap.
    static func prepare() {
        guard let folder, let pubFile = publicKeyFile, let key = try? privateKey() else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let raw = key.publicKey.rawRepresentation
        if (try? Data(contentsOf: pubFile)) != raw { try? raw.write(to: pubFile, options: .atomic) }
    }

    /// Everything waiting, oldest first. Each file is removed once read, readable or not.
    static func takeAll() -> [Entry] {
        guard let folder, let key = try? privateKey(),
              let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return [] }
        var out: [Entry] = []
        for f in files where f.pathExtension == "sealed" {
            defer { try? FileManager.default.removeItem(at: f) }
            guard let data = try? Data(contentsOf: f), let s = try? JSONDecoder().decode(Sealed.self, from: data),
                  var r = try? HPKE.Recipient(privateKey: key, ciphersuite: suite, info: info, encapsulatedKey: s.encapsulated),
                  let plain = try? r.open(s.ciphertext), let e = try? JSONDecoder().decode(Entry.self, from: plain) else { continue }
            out.append(e)
        }
        return out.sorted { $0.at < $1.at }
    }

    private static let account = "inbox-key"

    /// The app's own keychain item (not shared with the extension), this device only.
    private static func privateKey() throws -> P256.KeyAgreement.PrivateKey {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: account, kSecReturnData as String: true]
        var out: CFTypeRef?
        if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data {
            return try P256.KeyAgreement.PrivateKey(rawRepresentation: data)
        }
        let key = P256.KeyAgreement.PrivateKey()
        let add: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: account,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: key.rawRepresentation,
        ]
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
        return key
    }
}
