import Foundation

/// A passkey made or used on this device: what goes to the server, and the PRF output that
/// stays here. The app implements this with AuthenticationServices; tests use a fake.
public struct PasskeyResult: Sendable {
    /// Credential id, base64url.
    public var id: String
    /// RegistrationResponseJSON or AuthenticationResponseJSON, without extension results.
    public var response: JSONValue
    /// 32 bytes from the PRF extension. Never sent anywhere.
    public var prf: Data
    /// Came from another device, such as a phone that scanned a QR code.
    public var elsewhere: Bool

    public init(id: String, response: JSONValue, prf: Data, elsewhere: Bool = false) {
        self.id = id; self.response = response; self.prf = prf; self.elsewhere = elsewhere
    }
}

public enum PasskeyError: Error, Equatable, Sendable, LocalizedError {
    case cancelled, noPRF, alreadyAdded, unsupported, failed(String)

    /// Never shows a type name: the app words these itself, this is only the fallback.
    public var errorDescription: String? {
        switch self {
        case .cancelled: "已取消"
        case .noPRF: "passkey 不支持加密"
        case .alreadyAdded: "passkey 已存在"
        case .unsupported: "不能使用 passkey"
        case .failed(let why): "passkey 出错（\(why)）"
        }
    }
}

public protocol PasskeyAuthenticator: Sendable {
    func create(rpId: String, challenge: Data, userId: Data, name: String, exclude: [String]) async throws -> PasskeyResult
    /// With no challenge the result is only good for unlocking on this device (offline unlock).
    func use(rpId: String, challenge: Data?, allow: [String]) async throws -> PasskeyResult
    /// Tell the passkey manager a credential is gone, so it stops offering it. Best effort.
    func forget(rpId: String, credentialId: String) async
}

public struct WrongVaultError: Error {}
/// This device still holds edits to another vault that never reached the server.
public struct UnsyncedError: Error {}

public struct Opened: Sendable {
    public var vault: Vault
    /// Needed to add a passkey or make a new recovery code. Keep it only as long as needed.
    public var rawKey: Data
    public var elsewhere: Bool = false
}

/// Everything between "I touched the sensor" and "here is my open vault". A port of
/// src/core/session.ts, talking to the same endpoints with the same payloads.
public struct Account: Sendable {
    public let api: any ServerAPI
    public let cache: any VaultCache
    public let passkeys: any PasskeyAuthenticator
    public let appName: String

    public init(api: any ServerAPI, cache: any VaultCache, passkeys: any PasskeyAuthenticator, appName: String) {
        self.api = api; self.cache = cache; self.passkeys = passkeys; self.appName = appName
    }

    private func label() -> String {
        "\(appName) · \(DateFormatter.localizedString(from: Date(), dateStyle: .medium, timeStyle: .none))"
    }

    /// Keep the local copy if it belongs to this account, otherwise start clean.
    private func remember(_ s: SessionResponse, keyWraps: [String: Sealed]) async throws {
        let old = try await cache.readMeta()
        let same = old?.accountId == s.accountId
        if old != nil && !same {
            if try await cache.records().contains(where: \.dirty) { throw UnsyncedError() }
            try await cache.clear()
        }
        try await cache.writeMeta(CacheMeta(
            accountId: s.accountId,
            rpId: s.rpId,
            keyWraps: (same ? old!.keyWraps : [:]).merging(keyWraps) { _, new in new },
            recoveryWrap: s.recoveryWrap,
            seq: same ? old!.seq : 0
        ))
    }

    private func open(_ accountId: String, _ rawKey: Data) async throws -> Opened {
        Opened(vault: try await Vault.open(cache: cache, accountId: accountId, rawKey: rawKey), rawKey: rawKey)
    }

    public func existingAccountId() async -> String? { try? await cache.readMeta()?.accountId }

    struct SignupBody: Encodable, Sendable {
        var accountId: String
        var response: JSONValue
        var keyWrap: Sealed
        var recoveryAuth: String
        var recoveryWrap: Sealed
    }

    public func create() async throws -> (opened: Opened, recoveryCode: String) {
        let o: SignupOptions = try await api.call(.POST, "/signup/options")
        let pk = try await passkeys.create(rpId: o.rpId, challenge: try Encoding.fromB64url(o.challenge), userId: Data(o.accountId.utf8), name: label(), exclude: [])
        let rawKey = Encoding.random(32)
        let code = VaultCrypto.newRecoveryCode()
        let body = SignupBody(
            accountId: o.accountId,
            response: pk.response,
            keyWrap: try VaultCrypto.wrapVaultKey(VaultCrypto.passkeyWrappingKey(prf: pk.prf, accountId: o.accountId), vaultKey: rawKey, accountId: o.accountId, by: .passkey),
            recoveryAuth: try VaultCrypto.recoveryAuth(code),
            recoveryWrap: try VaultCrypto.wrapVaultKey(VaultCrypto.recoveryWrappingKey(code, accountId: o.accountId), vaultKey: rawKey, accountId: o.accountId, by: .recovery)
        )
        let s: SessionResponse = try await api.call(.POST, "/signup", body)
        await api.setToken(s.token)
        try await remember(s, keyWraps: [pk.id: s.keyWrap!])
        try await keepSession(s.token, rawKey: rawKey, accountId: o.accountId)
        return (try await open(o.accountId, rawKey), code)
    }

    struct Challenge: Decodable, Sendable { var challenge: String; var rpId: String }
    struct LoginBody: Encodable, Sendable { var response: JSONValue }

    /// Sign in and unlock with one touch. Falls back to the local copy when there's no network.
    public func signIn() async throws -> Opened {
        let o: Challenge
        do {
            o = try await api.call(.POST, "/login/options")
        } catch is OfflineError {
            return try await unlockOffline()
        }
        let pk = try await passkeys.use(rpId: o.rpId, challenge: try Encoding.fromB64url(o.challenge), allow: [])
        do {
            let s: SessionResponse = try await api.call(.POST, "/login", LoginBody(response: pk.response))
            let rawKey = try VaultCrypto.unwrapVaultKey(VaultCrypto.passkeyWrappingKey(prf: pk.prf, accountId: s.accountId), s.keyWrap!, accountId: s.accountId, by: .passkey)
            await api.setToken(s.token)
            try await remember(s, keyWraps: [pk.id: s.keyWrap!])
            try await keepSession(s.token, rawKey: rawKey, accountId: s.accountId)
            var opened = try await open(s.accountId, rawKey)
            opened.elsewhere = pk.elsewhere
            return opened
        } catch is OfflineError {
            return try await unlockWith(pk.id, pk.prf)
        } catch let e as ApiError where e.code == "unknown-passkey" {
            await passkeys.forget(rpId: o.rpId, credentialId: pk.id)
            throw e
        }
    }

    /// A one-use sign-in challenge to hold ready on the lock screen, so a touch there can sign in
    /// without waiting on the network first. Good for a few minutes (CHALLENGE_TTL on the server).
    public func loginChallenge() async throws -> Data {
        let o: Challenge = try await api.call(.POST, "/login/options")
        return try Encoding.fromB64url(o.challenge)
    }

    /// The fast way in when this phone already holds the vault: one touch, the key is unwrapped
    /// here and the vault opens at once, signed in with the session kept on this phone. Without
    /// one, a challenge from `loginChallenge` makes the same touch a sign-in: hand `pk` to
    /// `finishSignIn` in the background. Nil when there is nothing on this phone to open.
    public func unlockHere(challenge: Data?) async throws -> (opened: Opened, pk: PasskeyResult, signedIn: Bool)? {
        guard let meta = try await cache.readMeta(), !meta.keyWraps.isEmpty else { return nil }
        let pk = try await passkeys.use(rpId: meta.rpId, challenge: challenge, allow: Array(meta.keyWraps.keys))
        let opened = try await unlockWith(pk.id, pk.prf)
        if let token = try await storedSession(rawKey: opened.rawKey) {
            await api.setToken(token)
            try await usedSession()
            let id = pk.id
            Task { _ = try? await api.call(.POST, "/session", KeepBody(passkey: id)) as Empty }
            return (opened, pk, true)
        }
        return (opened, pk, false)
    }

    struct KeepBody: Encodable, Sendable { var passkey: String }

    /// Whether a touch will open this phone's copy signed in, with no server in between.
    public func hasStoredSession() async -> Bool {
        guard let s = try? await cache.readMeta()?.session else { return false }
        return Date().timeIntervalSince1970 * 1000 < s.ends
    }

    /// Turn the touch from `unlockHere` into a session, without another touch.
    public func finishSignIn(_ pk: PasskeyResult, rawKey: Data) async throws {
        let meta = try await cache.readMeta()
        let s: SessionResponse = try await api.call(.POST, "/login", LoginBody(response: pk.response))
        guard s.accountId == meta?.accountId else { throw WrongVaultError() }
        await api.setToken(s.token)
        try await remember(s, keyWraps: [pk.id: s.keyWrap!])
        try await keepSession(s.token, rawKey: rawKey, accountId: s.accountId)
    }

    /// The server said this phone is signed out (401): forget the stored session, so the next
    /// touch signs in again, and a phone whose passkey was removed can't get back in.
    public func dropSession() async {
        await api.setToken(nil)
        if var meta = try? await cache.readMeta(), meta.session != nil {
            meta.session = nil
            try? await cache.writeMeta(meta)
        }
    }

    private func keepSession(_ token: String, rawKey: Data, accountId: String) async throws {
        guard var meta = try await cache.readMeta(), meta.accountId == accountId else { return }
        let now = Date().timeIntervalSince1970 * 1000
        meta.session = StoredSession(sealed: try VaultCrypto.sealSession(token, rawKey: rawKey, accountId: accountId), since: now, used: now)
        try await cache.writeMeta(meta)
    }

    private func storedSession(rawKey: Data) async throws -> String? {
        guard let meta = try await cache.readMeta(), let s = meta.session, Date().timeIntervalSince1970 * 1000 < s.ends else { return nil }
        return try? VaultCrypto.openSession(s.sealed, rawKey: rawKey, accountId: meta.accountId)
    }

    private func usedSession() async throws {
        guard var meta = try await cache.readMeta(), meta.session != nil else { return }
        meta.session!.used = Date().timeIntervalSince1970 * 1000
        try await cache.writeMeta(meta)
    }

    /// Unlock the copy on this phone without the server. Sync needs a full sign-in later.
    public func unlockOffline() async throws -> Opened {
        guard let meta = try await cache.readMeta() else { throw OfflineError() }
        let pk = try await passkeys.use(rpId: meta.rpId, challenge: nil, allow: Array(meta.keyWraps.keys))
        return try await unlockWith(pk.id, pk.prf)
    }

    private func unlockWith(_ credentialId: String, _ prf: Data) async throws -> Opened {
        guard let meta = try await cache.readMeta(), let wrap = meta.keyWraps[credentialId] else { throw OfflineError() }
        let key = VaultCrypto.passkeyWrappingKey(prf: prf, accountId: meta.accountId)
        return try await open(meta.accountId, try VaultCrypto.unwrapVaultKey(key, wrap, accountId: meta.accountId, by: .passkey))
    }

    struct RecoverBody: Encodable, Sendable { var recoveryAuth: String }

    /// Open with the recovery code. The next step for the person is `addPasskey` on this phone.
    public func recover(code: String) async throws -> Opened {
        let auth: String
        do { auth = try VaultCrypto.recoveryAuth(code) } catch { throw CoreError.badRecoveryCode }
        let s: SessionResponse
        do {
            s = try await api.call(.POST, "/recover", RecoverBody(recoveryAuth: auth))
        } catch let e as ApiError where e.status == 404 {
            throw CoreError.badRecoveryCode
        }
        let rawKey = try VaultCrypto.unwrapVaultKey(try VaultCrypto.recoveryWrappingKey(code, accountId: s.accountId), s.recoveryWrap, accountId: s.accountId, by: .recovery)
        await api.setToken(s.token)
        try await remember(s, keyWraps: [:])
        try await keepSession(s.token, rawKey: rawKey, accountId: s.accountId)
        return try await open(s.accountId, rawKey)
    }

    public func signOut() async {
        if await api.hasToken() { _ = try? await api.call(.POST, "/logout", Empty()) as Empty }
        await dropSession()
    }

    // MARK: changing how the vault opens

    /// Touch again before anything that changes access. Gives a fresh session and the raw vault key.
    public func confirm(accountId: String) async throws -> Data {
        let o: Challenge = try await api.call(.POST, "/login/options")
        let pk = try await passkeys.use(rpId: o.rpId, challenge: try Encoding.fromB64url(o.challenge), allow: [])
        let s: SessionResponse = try await api.call(.POST, "/login", LoginBody(response: pk.response))
        guard s.accountId == accountId else { throw WrongVaultError() }
        await signOut()
        await api.setToken(s.token)
        let rawKey = try VaultCrypto.unwrapVaultKey(VaultCrypto.passkeyWrappingKey(prf: pk.prf, accountId: accountId), s.keyWrap!, accountId: accountId, by: .passkey)
        try await keepSession(s.token, rawKey: rawKey, accountId: accountId)
        return rawKey
    }

    struct PasskeyList: Decodable, Sendable { var passkeys: [PasskeyInfo] }

    public func listPasskeys() async throws -> [PasskeyInfo] {
        let r: PasskeyList = try await api.call(.GET, "/passkeys")
        return r.passkeys
    }

    struct NewPasskeyOptions: Decodable, Sendable { var challenge: String; var rpId: String; var exclude: [String] }
    struct AddPasskeyBody: Encodable, Sendable { var response: JSONValue; var keyWrap: Sealed }

    /// Needs a session verified in the last few minutes: right after `recover`, or after `confirm`.
    public func addPasskey(accountId: String, rawKey: Data) async throws -> [PasskeyInfo] {
        let o: NewPasskeyOptions = try await api.call(.POST, "/passkeys/new", Empty())
        let pk = try await passkeys.create(rpId: o.rpId, challenge: try Encoding.fromB64url(o.challenge), userId: Data(accountId.utf8), name: label(), exclude: o.exclude)
        let keyWrap = try VaultCrypto.wrapVaultKey(VaultCrypto.passkeyWrappingKey(prf: pk.prf, accountId: accountId), vaultKey: rawKey, accountId: accountId, by: .passkey)
        let r: PasskeyList = try await api.call(.POST, "/passkeys", AddPasskeyBody(response: pk.response, keyWrap: keyWrap))
        if var meta = try await cache.readMeta() {
            meta.keyWraps[pk.id] = keyWrap
            try await cache.writeMeta(meta)
        }
        return r.passkeys
    }

    public func removePasskey(_ id: String) async throws -> [PasskeyInfo] {
        let r: PasskeyList = try await api.call(.DELETE, "/passkeys/\(id)")
        if var meta = try await cache.readMeta() {
            meta.keyWraps[id] = nil
            try await cache.writeMeta(meta)
            await passkeys.forget(rpId: meta.rpId, credentialId: id)
        }
        return r.passkeys
    }

    struct RecoveryBody: Encodable, Sendable { var recoveryAuth: String; var recoveryWrap: Sealed }

    public func newRecoveryCode(accountId: String, rawKey: Data) async throws -> String {
        let code = VaultCrypto.newRecoveryCode()
        let wrap = try VaultCrypto.wrapVaultKey(VaultCrypto.recoveryWrappingKey(code, accountId: accountId), vaultKey: rawKey, accountId: accountId, by: .recovery)
        let _: Empty = try await api.call(.PUT, "/recovery", RecoveryBody(recoveryAuth: try VaultCrypto.recoveryAuth(code), recoveryWrap: wrap))
        if var meta = try await cache.readMeta() {
            meta.recoveryWrap = wrap
            try await cache.writeMeta(meta)
        }
        return code
    }

    /// Deletes the account and every record on the server, then this phone's copy. Needs `confirm` first.
    public func deleteEverything() async throws {
        let _: Empty = try await api.call(.DELETE, "/account")
        await api.setToken(nil)
        try await cache.clear()
    }

    /// Forget this phone's copy. Only when nothing is waiting to sync, unless forced.
    public func forgetDevice(force: Bool = false) async throws {
        if !force, try await cache.records().contains(where: \.dirty) { throw UnsyncedError() }
        await signOut()
        try await cache.clear()
    }
}
