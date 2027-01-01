#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// TokenBox cryptography, byte-for-byte the same as src/core/crypto.ts. SECURITY.md has the write-up.
///
///  - A random 256-bit vault key encrypts every record with AES-256-GCM.
///  - The vault key is stored only wrapped: once per passkey, under a key derived from that
///    passkey's PRF output, and once under the recovery code.
///  - Every ciphertext is bound to its account, record id and revision through additional
///    authenticated data, so a server can't swap, relabel or splice records.
public enum VaultCrypto {
    /// Input for the WebAuthn PRF extension. Constant: each passkey mixes in its own secret.
    public static let prfInput = Data("keysquirrel/v1/prf".utf8)

    static func hkdf(_ secret: Data, salt: String, info: String) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: secret), salt: Data(salt.utf8), info: Data(info.utf8), outputByteCount: 32)
    }

    public static func passkeyWrappingKey(prf: Data, accountId: String) -> SymmetricKey {
        hkdf(prf, salt: accountId, info: "keysquirrel/v1/passkey")
    }

    // MARK: recovery code

    /// 160 random bits as 8 groups of 4.
    public static func newRecoveryCode() -> String {
        let s = Array(Encoding.base32(Encoding.random(20)))
        return stride(from: 0, to: s.count, by: 4).map { String(s[$0..<min($0 + 4, s.count)]) }.joined(separator: "-")
    }

    static func recoveryBytes(_ code: String) throws -> Data {
        let normalized = code.uppercased().replacingOccurrences(of: "0", with: "O").replacingOccurrences(of: "1", with: "I").replacingOccurrences(of: "8", with: "B")
        let bytes = Encoding.fromBase32(normalized)
        guard bytes.count == 20 else { throw CoreError.badRecoveryCode }
        return bytes
    }

    /// What the server sees when someone signs in with a recovery code.
    public static func recoveryAuth(_ code: String) throws -> String {
        let key = hkdf(try recoveryBytes(code), salt: "", info: "keysquirrel/v1/recovery-auth")
        return key.withUnsafeBytes { Encoding.b64url(Data($0)) }
    }

    public static func recoveryWrappingKey(_ code: String, accountId: String) throws -> SymmetricKey {
        hkdf(try recoveryBytes(code), salt: accountId, info: "keysquirrel/v1/recovery-key")
    }

    // MARK: AES-256-GCM

    public static func seal(_ key: SymmetricKey, _ plaintext: Data, aad: String) throws -> Sealed {
        let box = try AES.GCM.seal(plaintext, using: key, nonce: AES.GCM.Nonce(), authenticating: Data(aad.utf8))
        return Sealed(iv: Encoding.b64(Data(box.nonce)), ct: Encoding.b64(box.ciphertext + box.tag))
    }

    public static func open(_ key: SymmetricKey, _ sealed: Sealed, aad: String) throws -> Data {
        let iv = try Encoding.fromB64(sealed.iv)
        let ct = try Encoding.fromB64(sealed.ct)
        guard iv.count == 12, ct.count >= 16 else { throw CoreError.authenticationFailed }
        do {
            let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: iv), ciphertext: ct.dropLast(16), tag: ct.suffix(16))
            return try AES.GCM.open(box, using: key, authenticating: Data(aad.utf8))
        } catch {
            throw CoreError.authenticationFailed
        }
    }

    static let pad = 512

    /// JSON padded with trailing spaces to a multiple of 512 bytes, so size says little about content.
    public static func sealJSON(_ key: SymmetricKey, _ value: some Encodable, aad: String) throws -> Sealed {
        var json = try JSON.encode(value)
        let size = (json.count + pad - 1) / pad * pad
        json.append(Data(repeating: 0x20, count: size - json.count))
        return try seal(key, json, aad: aad)
    }

    public static func openJSON<T: Decodable>(_ key: SymmetricKey, _ sealed: Sealed, aad: String, as: T.Type = T.self) throws -> T {
        try JSON.decode(T.self, from: try open(key, sealed, aad: aad))
    }

    // MARK: the stored session

    static func sessionAAD(_ accountId: String) -> String { "keysquirrel/v1/session/\(accountId)" }

    public static func sealSession(_ token: String, rawKey: Data, accountId: String) throws -> Sealed {
        try sealJSON(SymmetricKey(data: rawKey), token, aad: sessionAAD(accountId))
    }

    public static func openSession(_ sealed: Sealed, rawKey: Data, accountId: String) throws -> String {
        try openJSON(SymmetricKey(data: rawKey), sealed, aad: sessionAAD(accountId), as: String.self)
    }

    // MARK: wrapping the vault key

    public enum WrappedBy: String, Sendable { case passkey, recovery }

    // MARK: other vaults (docs/vaults.md)

    /// An extra vault's key under the first vault's key. Whatever opens the first vault opens these.
    static func otherVaultAAD(_ accountId: String, _ vaultId: String, _ epoch: Int) -> String {
        "keysquirrel/v1/vault-key/\(accountId)/vault/\(vaultId)/\(epoch)"
    }

    public static func wrapOtherVaultKey(_ vaultKey: Data, firstKey: Data, accountId: String, vaultId: String, epoch: Int) throws -> Sealed {
        try seal(SymmetricKey(data: firstKey), vaultKey, aad: otherVaultAAD(accountId, vaultId, epoch))
    }

    public static func unwrapOtherVaultKey(_ wrapped: Sealed, firstKey: Data, accountId: String, vaultId: String, epoch: Int) throws -> Data {
        try open(SymmetricKey(data: firstKey), wrapped, aad: otherVaultAAD(accountId, vaultId, epoch))
    }

    /// 16 random bytes, base64url: 22 characters.
    public static func newVaultId() -> String { Encoding.b64url(Encoding.random(16)) }

    static func wrapAAD(_ accountId: String, _ by: WrappedBy) -> String { "keysquirrel/v1/vault-key/\(accountId)/\(by.rawValue)" }

    public static func wrapVaultKey(_ kek: SymmetricKey, vaultKey: Data, accountId: String, by: WrappedBy) throws -> Sealed {
        try seal(kek, vaultKey, aad: wrapAAD(accountId, by))
    }

    public static func unwrapVaultKey(_ kek: SymmetricKey, _ wrapped: Sealed, accountId: String, by: WrappedBy) throws -> Data {
        try open(kek, wrapped, aad: wrapAAD(accountId, by))
    }

    static func recordAAD(_ accountId: String, _ id: String, _ rev: Int) -> String { "keysquirrel/v1/record/\(accountId)/\(id)/\(rev)" }
}
