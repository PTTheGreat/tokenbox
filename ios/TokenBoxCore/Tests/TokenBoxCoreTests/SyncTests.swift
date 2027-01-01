import Foundation
import Testing
@testable import TokenBoxCore

/// Same rules as worker/sync.ts and worker/auth.ts, minus the WebAuthn signature checks.
actor FakeServer: ServerAPI {
    var rows: [String: (record: WireRecord, seq: Int)] = [:]
    var seq = 0
    var token: String?
    var offline = false
    var dropNextReply = false
    // auth
    var keyWraps: [String: (account: String, wrap: Sealed)] = [:]
    var recovery: [String: (account: String, wrap: Sealed)] = [:]

    func setToken(_ t: String?) { token = t }
    func hasToken() -> Bool { token != nil }
    func removePasskey(_ id: String) { keyWraps[id] = nil }
    func goOffline(_ v: Bool) { offline = v }
    func dropNext() { dropNextReply = true }
    func rev(_ id: String) -> Int? { rows[id]?.record.rev }

    func call<T: Decodable & Sendable>(_ method: HTTPMethod, _ path: String, body: (any Encodable & Sendable)?, as: T.Type) async throws -> T {
        if offline { throw OfflineError() }
        let json = try body.map { try JSONDecoder().decode(JSONValue.self, from: JSON.encode($0)) }?.object ?? [:]
        let out: Any
        switch (method, path) {
        case (.GET, _) where path.hasPrefix("/sync"):
            let since = Int(path.split(separator: "=")[1])!
            let all = rows.values.filter { $0.seq > since }.sorted { $0.seq < $1.seq }
            let page = Array(all.prefix(3))
            out = PullResponse(records: page.map(\.record), seq: page.last?.seq ?? since, more: all.count > page.count)
        case (.POST, "/sync"):
            let records = try JSONDecoder().decode([WireRecord].self, from: JSON.encode(json["records"]!))
            var accepted: [String] = [], conflicts: [WireRecord] = []
            for r in records {
                let held = rows[r.id]
                if r.rev == (held?.record.rev ?? 0) + 1 {
                    seq += 1
                    rows[r.id] = (r, seq)
                    accepted.append(r.id)
                } else if let held { conflicts.append(held.record) }
            }
            if dropNextReply { dropNextReply = false; throw OfflineError() }
            out = PushResponse(accepted: accepted, conflicts: conflicts)
        case (.POST, "/signup/options"):
            out = SignupOptions(accountId: "acct", challenge: "AAAA", rpId: "example.com")
        case (.POST, "/signup"):
            let id = json["response"]!.object!["id"]!.string!
            let kw = try JSONDecoder().decode(Sealed.self, from: JSON.encode(json["keyWrap"]!))
            let rw = try JSONDecoder().decode(Sealed.self, from: JSON.encode(json["recoveryWrap"]!))
            keyWraps[id] = ("acct", kw)
            recovery[json["recoveryAuth"]!.string!] = ("acct", rw)
            out = SessionResponse(token: "t", accountId: "acct", rpId: "example.com", keyWrap: kw, recoveryWrap: rw)
        case (.POST, "/logout"):
            out = [String: String]()
        case (.POST, "/login/options"):
            out = ["challenge": "AAAA", "rpId": "example.com"]
        case (.POST, "/login"):
            let id = json["response"]!.object!["id"]!.string!
            guard let k = keyWraps[id] else { throw ApiError(status: 404, code: "unknown-passkey") }
            out = SessionResponse(token: "t2", accountId: k.account, rpId: "example.com", keyWrap: k.wrap, recoveryWrap: recovery.values.first!.wrap)
        case (.POST, "/recover"):
            guard let r = recovery[json["recoveryAuth"]!.string!] else { throw ApiError(status: 404, code: "unknown-recovery-code") }
            out = SessionResponse(token: "t3", accountId: r.account, rpId: "example.com", keyWrap: nil, recoveryWrap: r.wrap)
        case (.POST, "/passkeys/new"):
            out = ["challenge": "AAAA", "rpId": "example.com", "exclude": []] as [String: Any]
        case (.POST, "/passkeys"):
            let id = json["response"]!.object!["id"]!.string!
            keyWraps[id] = ("acct", try JSONDecoder().decode(Sealed.self, from: JSON.encode(json["keyWrap"]!)))
            out = ["passkeys": []] as [String: Any]
        default:
            throw ApiError(status: 404, code: "not-found")
        }
        let data = try (out as? Encodable).map { try JSON.encode($0) } ?? JSONSerialization.data(withJSONObject: out)
        return try JSONDecoder().decode(T.self, from: data)
    }
}

/// Each passkey's PRF output is fixed per credential, like a real authenticator.
final class FakePasskeys: PasskeyAuthenticator, @unchecked Sendable {
    var made: [String: Data] = [:]
    var next = 0
    func create(rpId: String, challenge: Data, userId: Data, name: String, exclude: [String]) async throws -> PasskeyResult {
        next += 1
        let id = "cred\(next)"
        made[id] = Encoding.random(32)
        return PasskeyResult(id: id, response: .object(["id": .string(id)]), prf: made[id]!)
    }
    func use(rpId: String, challenge: Data?, allow: [String]) async throws -> PasskeyResult {
        let id = allow.first ?? made.keys.sorted().first!
        return PasskeyResult(id: id, response: .object(["id": .string(id)]), prf: made[id]!)
    }
    func forget(rpId: String, credentialId: String) async {}
}

struct Device {
    let cache = MemoryCache()
    let vault: Vault
    let server: FakeServer

    init(_ server: FakeServer, key: Data) async throws {
        self.server = server
        await cache.writeMeta(CacheMeta(accountId: "acct", rpId: "x", keyWraps: [:], recoveryWrap: Sealed(iv: "", ct: ""), seq: 0))
        vault = try await Vault.open(cache: cache, accountId: "acct", rawKey: key)
    }

    func sync() async throws { try await syncOnce(api: server, cache: cache, vault: vault) }
}

func item(_ title: String, secret: String) -> Item {
    var i = Item.blank()
    i.title = title
    i.secret = secret
    return i
}

@Suite struct SyncTests {
    @Test func writesNothingReadable() async throws {
        let server = FakeServer()
        let a = try await Device(server, key: Encoding.random(32))
        try await a.vault.save(item("博客机器人", secret: "sk-proj-SUPERSECRET"))
        try await a.sync()
        let rows = await server.rows
        let seen = String(decoding: try JSON.encode(await a.cache.records()), as: UTF8.self) + "\(rows)"
        #expect(!seen.contains("SUPERSECRET") && !seen.contains("博客"))
    }

    @Test func twoDevicesConverge() async throws {
        let server = FakeServer()
        let key = Encoding.random(32)
        let a = try await Device(server, key: key)
        let b = try await Device(server, key: key)
        var x = try await a.vault.save(item("x", secret: "s1"))
        for i in 0..<7 { try await a.vault.save(item("bulk\(i)", secret: "b\(i)")) }
        try await a.sync()
        try await b.sync()
        #expect(try await b.vault.items().count == 8)

        // Both edit the same key while apart. Newer wins, the other secret is kept in history.
        var y = try #require(await b.vault.get(x.id))
        x.secret = "from-a"
        try await a.vault.save(x)
        try await Task.sleep(for: .milliseconds(5))
        y.secret = "from-b"
        try await b.vault.save(y)
        try await a.sync()
        try await b.sync()
        try await a.sync()
        let onA = try #require(await a.vault.get(x.id))
        let onB = try #require(await b.vault.get(x.id))
        #expect(onA.secret == "from-b" && onB.secret == "from-b")
        #expect(onA.history.map(\.secret).contains("from-a"))
        let pa = await a.vault.pending, pb = await b.vault.pending
        #expect(pa == 0 && pb == 0)

        try await b.vault.remove(x.id)
        try await b.sync()
        try await a.sync()
        #expect(await a.vault.get(x.id) == nil)
    }

    @Test func survivesALostReply() async throws {
        let server = FakeServer()
        let a = try await Device(server, key: Encoding.random(32))
        let x = try await a.vault.save(item("x", secret: "s"))
        await server.dropNext()
        await #expect(throws: OfflineError.self) { try await a.sync() }
        try await a.sync()
        #expect(await a.vault.pending == 0)
        let rev = await server.rev(x.id)
        #expect(rev == 1)
    }
}

@Suite struct AccountTests {
    @Test func signUpSignInRecoverAddPasskey() async throws {
        let server = FakeServer()
        let pks = FakePasskeys()
        let phone = Account(api: server, cache: MemoryCache(), passkeys: pks, appName: "Test")
        let (opened, code) = try await phone.create()
        try await opened.vault.save(item("x", secret: "s"))
        try await syncOnce(api: server, cache: phone.cache, vault: opened.vault)

        // Same passkey (synced through iCloud Keychain) on another device.
        let ipad = Account(api: server, cache: MemoryCache(), passkeys: pks, appName: "Test")
        let o2 = try await ipad.signIn()
        try await syncOnce(api: server, cache: ipad.cache, vault: o2.vault)
        #expect(try await o2.vault.items().first?.secret == "s")

        // Offline: unlock the local copy with the passkey alone.
        await server.goOffline(true)
        let o3 = try await ipad.signIn()
        #expect(try await o3.vault.items().count == 1)
        await server.goOffline(false)

        // Lost everything: recovery code, then a new passkey.
        let fresh = Account(api: server, cache: MemoryCache(), passkeys: pks, appName: "Test")
        await #expect(throws: CoreError.badRecoveryCode) { try await fresh.recover(code: VaultCrypto.newRecoveryCode()) }
        let o4 = try await fresh.recover(code: code.lowercased())
        _ = try await fresh.addPasskey(accountId: o4.vault.accountId, rawKey: o4.rawKey)
        #expect(await server.keyWraps.count == 2)
        #expect(try await fresh.cache.readMeta()?.keyWraps.count == 1)
    }

    @Test func lockScreenOpensLocallyAndSignsInBehind() async throws {
        let server = FakeServer()
        let pks = FakePasskeys()
        let phone = Account(api: server, cache: MemoryCache(), passkeys: pks, appName: "Test")
        let (opened, _) = try await phone.create()
        try await opened.vault.save(item("x", secret: "s"))
        try await syncOnce(api: server, cache: phone.cache, vault: opened.vault)
        await opened.vault.lock()
        await server.setToken(nil)

        // Nothing on a new phone: the fast way has nothing to open.
        #expect(try await Account(api: server, cache: MemoryCache(), passkeys: pks, appName: "Test").unlockHere(challenge: nil) == nil)

        // Sign-up left a session on the phone, sealed with the vault key: a touch opens signed in,
        // and a fresh session wants no renewal, so the lock screen fetches nothing.
        #expect(await phone.wantsChallenge() == false)
        let again = try #require(try await phone.unlockHere(challenge: nil))
        #expect(again.proof == nil)
        #expect(await server.hasToken())
        try await syncOnce(api: server, cache: phone.cache, vault: again.opened.vault)

        // Signed out by the server: the touch still opens the copy here; with a challenge the
        // same touch renews the session.
        await phone.dropSession()
        #expect(try await phone.cache.readMeta()?.session == nil)
        #expect(await phone.wantsChallenge())
        let here = try #require(try await phone.unlockHere(challenge: try await phone.loginChallenge()))
        #expect(try await here.opened.vault.items().first?.secret == "s")
        #expect(await server.hasToken() == false)
        let proof = try #require(here.proof)
        #expect(await phone.prove(proof, rawKey: here.opened.rawKey) == .renewed)
        #expect(await server.hasToken())
        #expect(await phone.wantsChallenge() == false)
        try await syncOnce(api: server, cache: phone.cache, vault: here.opened.vault)

        // The passkey was removed elsewhere: this phone forgets it and can't open with it.
        await server.removePasskey(proof.id)
        let last = try #require(try await phone.unlockHere(challenge: try await phone.loginChallenge()))
        #expect(await phone.prove(try #require(last.proof), rawKey: last.opened.rawKey) == .passkeyRemoved)
        #expect(await phone.canOpenHere() == false)
        #expect(try await phone.cache.readMeta()?.session == nil)
    }

    @Test func refusesToDropUnsyncedEditsOfAnotherVault() async throws {
        let server = FakeServer()
        let cache = MemoryCache()
        await cache.writeMeta(CacheMeta(accountId: "other", rpId: "x", keyWraps: [:], recoveryWrap: Sealed(iv: "", ct: ""), seq: 0))
        let v = try await Vault.open(cache: cache, accountId: "other", rawKey: Encoding.random(32))
        try await v.save(item("x", secret: "s"))
        let acct = Account(api: server, cache: cache, passkeys: FakePasskeys(), appName: "Test")
        await #expect(throws: UnsyncedError.self) { _ = try await acct.create() }
    }
}
