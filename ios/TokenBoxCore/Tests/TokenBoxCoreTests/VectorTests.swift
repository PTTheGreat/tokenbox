import Foundation
import Testing
@testable import TokenBoxCore

/// Made by tests/ios-vectors.test.ts with the TypeScript core. If these pass, this app and the
/// web app / extension can open each other's vaults.
struct Vectors: Decodable {
    struct Record: Decodable { var id: String; var rev: Int; var iv: String; var ct: String; var doc: Doc }
    struct Merge: Decodable { var a: Doc; var b: Doc; var merged: Doc }
    struct Detect: Decodable { var secret: String; var providers: [String]; var prefix: String }
    struct Named: Decodable { var item: Doc; var platformName: String; var isUnnamed: Bool; var variables: [Variable]; var dotenv: String }
    struct Legacy: Decodable { var doc: Doc; var completed: Doc }
    struct FindQuery: Decodable { var q: String; var ids: [String] }
    struct FindSet: Decodable { var items: [Doc]; var queries: [FindQuery]; var used: [String: Double]; var recent: [String] }
    var accountId: String
    var prf: String
    var vaultKey: String
    var keyWrap: Sealed
    var recoveryCode: String
    var recoveryCodeTyped: String
    var recoveryAuth: String
    var recoveryWrap: Sealed
    var records: [Record]
    var merge: Merge
    var detect: [Detect]
    var names: [Named]
    var legacy: Legacy
    var find: FindSet

    static func load() throws -> Vectors {
        let url = Bundle.module.url(forResource: "vectors", withExtension: "json", subdirectory: "Resources")!
        return try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
    }
}

@Suite struct VectorTests {
    let v = try! Vectors.load()

    @Test func passkeyUnwrapsTheWebVaultKey() throws {
        let kek = VaultCrypto.passkeyWrappingKey(prf: try Encoding.fromB64(v.prf), accountId: v.accountId)
        let key = try VaultCrypto.unwrapVaultKey(kek, v.keyWrap, accountId: v.accountId, by: .passkey)
        #expect(Encoding.b64(key) == v.vaultKey)
    }

    @Test func recoveryCodeMatchesTheWeb() throws {
        #expect(try VaultCrypto.recoveryAuth(v.recoveryCode) == v.recoveryAuth)
        #expect(try VaultCrypto.recoveryAuth(v.recoveryCodeTyped) == v.recoveryAuth)
        let kek = try VaultCrypto.recoveryWrappingKey(v.recoveryCodeTyped, accountId: v.accountId)
        #expect(Encoding.b64(try VaultCrypto.unwrapVaultKey(kek, v.recoveryWrap, accountId: v.accountId, by: .recovery)) == v.vaultKey)
        #expect(throws: CoreError.badRecoveryCode) { try VaultCrypto.recoveryAuth("ABCD-EFGH") }
    }

    @Test func wrongPurposeOrAccountFails() throws {
        let kek = VaultCrypto.passkeyWrappingKey(prf: try Encoding.fromB64(v.prf), accountId: v.accountId)
        #expect(throws: CoreError.authenticationFailed) { try VaultCrypto.unwrapVaultKey(kek, v.keyWrap, accountId: v.accountId, by: .recovery) }
        let other = VaultCrypto.passkeyWrappingKey(prf: try Encoding.fromB64(v.prf), accountId: "someone-else")
        #expect(throws: CoreError.authenticationFailed) { try VaultCrypto.unwrapVaultKey(other, v.keyWrap, accountId: v.accountId, by: .passkey) }
    }

    @Test func opensWebRecordsAndKeepsUnknownFields() async throws {
        let cache = MemoryCache()
        await cache.put(v.records.map { CachedRecord(WireRecord(id: $0.id, rev: $0.rev, iv: $0.iv, ct: $0.ct), dirty: false) })
        let vault = try await Vault.open(cache: cache, accountId: v.accountId, rawKey: try Encoding.fromB64(v.vaultKey))
        let items = try await vault.items()
        #expect(Set(items.map(\.id)) == ["11111111-2222-4333-8444-555555555555", "future"])
        let item = try #require(items.first { $0.id == "11111111-2222-4333-8444-555555555555" })
        #expect(item.title == "博客机器人")
        #expect(item.fields.first?.label == "Org ID")
        #expect(item.history.first?.secret == "sk-old")
        #expect(await vault.settings == Settings(autoLockMinutes: 5, clipboardSeconds: 60))

        var future = try #require(items.first { $0.id == "future" })
        future.title = "edited on iPhone"
        try await vault.save(future)
        let saved = try #require(await cache.records().first { $0.id == "future" })
        #expect(saved.rev == 2 && saved.dirty)
        let doc: Doc = try VaultCrypto.openJSON(SymmetricKeyFor(v.vaultKey), saved.wire.sealed, aad: VaultCrypto.recordAAD(v.accountId, "future", 2))
        #expect(doc.json["futureField"] == .object(["nested": .array([.int(1), .int(2), .int(3)])]))
        #expect(doc.json["title"] == .string("edited on iPhone"))
    }

    @Test func rejectsSwappedRecords() async throws {
        let r = v.records[0]
        let cache = MemoryCache()
        // Same ciphertext under another id or revision must not open.
        await cache.put([CachedRecord(WireRecord(id: "other", rev: r.rev, iv: r.iv, ct: r.ct), dirty: false), CachedRecord(WireRecord(id: r.id, rev: r.rev + 1, iv: r.iv, ct: r.ct), dirty: false)])
        let vault = try await Vault.open(cache: cache, accountId: v.accountId, rawKey: try Encoding.fromB64(v.vaultKey))
        #expect(try await vault.items().isEmpty)
    }

    @Test func mergesLikeTheWeb() {
        #expect(merge(v.merge.a, v.merge.b) == v.merge.merged)
        #expect(merge(v.merge.b, v.merge.a) == v.merge.merged)
    }

    @Test func detectsKeysLikeTheWeb() {
        for d in v.detect {
            #expect(Providers.detect(d.secret).providers == d.providers, "\(d.secret)")
            #expect(Providers.detect(d.secret).prefix == d.prefix, "\(d.secret)")
        }
        #expect(Providers.get("anthropic")?.name == "Anthropic")
        #expect(Providers.get("nope") == nil)
        #expect(Providers.mask("sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123") == "sk-ant-api03-••••0123")
        #expect(Providers.mask("short") == "•••••")
    }

    @Test func namesAndVariablesLikeTheWeb() throws {
        for n in v.names {
            let item = try #require(n.item.item)
            #expect(item.platformName == n.platformName)
            #expect(item.isUnnamed == n.isUnnamed, "\(item.title)")
            #expect(item.variables == n.variables, "\(item.title)")
            #expect(toDotenv(item.variables) == n.dotenv)
        }
        #expect(complete(v.legacy.doc) == v.legacy.completed)
    }

    @Test func findsAndOrdersLikeTheWeb() throws {
        let items = v.find.items.compactMap(\.item)
        for q in v.find.queries {
            #expect(items.filter { Find.matches($0, q.q.lowercased()) }.map(\.id) == q.ids, "\(q.q)")
        }
        #expect(Find.byRecent(items, v.find.used).map(\.id) == v.find.recent)
    }

    @Test func padsToHideLength() throws {
        let key = SymmetricKeyFor(v.vaultKey)
        let a = try VaultCrypto.sealJSON(key, Item.blank().doc, aad: "x")
        var long = Item.blank()
        long.secret = String(repeating: "x", count: 40)
        let b = try VaultCrypto.sealJSON(key, long.doc, aad: "x")
        #expect(a.ct.count == b.ct.count)
        #expect(Encoding.fromBase32(Encoding.base32(Data([1, 2, 3, 250]))) == Data([1, 2, 3, 250]))
        #expect(VaultCrypto.newRecoveryCode().count == 39)
    }
}

#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

/// tests/vectors/vaults.json, copied here: an extra vault made by the TypeScript core.
struct VaultVectors: Decodable {
    struct V: Decodable { var id: String; var epoch: Int; var key: String; var keyWrap: Sealed }
    var accountId: String
    var firstKey: String
    var vault: V
    var records: [Vectors.Record]

    static func load() throws -> VaultVectors {
        let url = Bundle.module.url(forResource: "vaults", withExtension: "json", subdirectory: "Resources")!
        return try JSONDecoder().decode(VaultVectors.self, from: Data(contentsOf: url))
    }
}

@Suite struct OtherVaultTests {
    let v = try! VaultVectors.load()

    @Test func unwrapsTheWebVaultKeyAndRecords() async throws {
        let first = try Encoding.fromB64(v.firstKey)
        let key = try VaultCrypto.unwrapOtherVaultKey(v.vault.keyWrap, firstKey: first, accountId: v.accountId, vaultId: v.vault.id, epoch: v.vault.epoch)
        #expect(Encoding.b64(key) == v.vault.key)
        // Wrong epoch or vault: refused.
        #expect(throws: CoreError.authenticationFailed) { try VaultCrypto.unwrapOtherVaultKey(v.vault.keyWrap, firstKey: first, accountId: v.accountId, vaultId: v.vault.id, epoch: 2) }
        #expect(throws: CoreError.authenticationFailed) { try VaultCrypto.unwrapOtherVaultKey(v.vault.keyWrap, firstKey: first, accountId: v.accountId, vaultId: v.accountId, epoch: 1) }

        let cache = MemoryCache()
        let vault = try await Vault.open(cache: cache, accountId: v.vault.id, rawKey: key)
        try await vault.applyRemote(v.records.map { WireRecord(id: $0.id, rev: $0.rev, iv: $0.iv, ct: $0.ct) })
        #expect(await vault.name == "工作")
        let items = try await vault.items()
        for r in v.records where r.doc.kind == .item {
            #expect(items.first { $0.id == r.id }?.doc == complete(r.doc))
        }
        for r in v.records where r.doc.kind == .deleted {
            #expect(items.contains { $0.id == r.id } == false)
        }
    }
}

func SymmetricKeyFor(_ b64: String) -> SymmetricKey { SymmetricKey(data: try! Encoding.fromB64(b64)) }

/// The other direction: records, wraps and recovery data made here, which tests/ios-vectors.test.ts
/// opens with the TypeScript core. Rewritten with WRITE_SWIFT_FIXTURE=<path> swift test.
@Suite struct FixtureForTheWeb {
    @Test func write() async throws {
        guard let path = ProcessInfo.processInfo.environment["WRITE_SWIFT_FIXTURE"] else { return }
        let v = try Vectors.load()
        let key = SymmetricKeyFor(v.vaultKey)
        var item = Item.blank()
        item.title = "从 iPhone 保存"
        item.provider = "anthropic"
        item.url = "https://platform.claude.com/settings/keys"
        item.secret = "sk-ant-api03-fromswiftfromswiftfromswift"
        item.tags = ["personal"]
        item.fields = [ExtraField(id: "f", label: "Region", value: "us-east-1")]
        let rec = try VaultCrypto.sealJSON(key, item.doc, aad: VaultCrypto.recordAAD(v.accountId, item.id, 1))
        let prf = Encoding.random(32)
        let code = VaultCrypto.newRecoveryCode()
        let raw = try Encoding.fromB64(v.vaultKey)
        let out: JSONObject = [
            "accountId": .string(v.accountId),
            "record": .object(["id": .string(item.id), "rev": .int(1), "iv": .string(rec.iv), "ct": .string(rec.ct), "doc": .object(item.json)]),
            "prf": .string(Encoding.b64(prf)),
            "keyWrap": .object(try VaultCrypto.wrapVaultKey(VaultCrypto.passkeyWrappingKey(prf: prf, accountId: v.accountId), vaultKey: raw, accountId: v.accountId, by: .passkey).json),
            "recoveryCode": .string(code),
            "recoveryAuth": .string(try VaultCrypto.recoveryAuth(code)),
            "recoveryWrap": .object(try VaultCrypto.wrapVaultKey(VaultCrypto.recoveryWrappingKey(code, accountId: v.accountId), vaultKey: raw, accountId: v.accountId, by: .recovery).json),
        ]
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try e.encode(out).write(to: URL(fileURLWithPath: path))

        // An extra vault made here, for tests/vaults.test.ts: from-swift-vaults.json next to it.
        let vv = try VaultVectors.load()
        let first = try Encoding.fromB64(vv.firstKey)
        let vid = VaultCrypto.newVaultId()
        let vkey = Encoding.random(32)
        let k = SymmetricKey(data: vkey)
        var it = Item.blank()
        it.title = "团队的 CI"
        it.provider = "github"
        it.secret = "example-token-from-the-iphone"
        let name: Doc = Doc(json: ["type": .string("vault"), "id": .string("vault"), "updatedAt": .string(ISODate.now()), "name": .string("从 iPhone 建的")])
        let recs: [JSONValue] = try [(name, 1), (it.doc, 1)].map { doc, rev in
            let id = doc.json["id"]!.string!
            let sealed = try VaultCrypto.sealJSON(k, doc, aad: VaultCrypto.recordAAD(vid, id, rev))
            return .object(["id": .string(id), "rev": .int(rev), "iv": .string(sealed.iv), "ct": .string(sealed.ct), "doc": .object(doc.json)])
        }
        let vaults: JSONObject = [
            "accountId": .string(vv.accountId),
            "firstKey": .string(vv.firstKey),
            "vault": .object([
                "id": .string(vid), "epoch": .int(1), "key": .string(Encoding.b64(vkey)),
                "keyWrap": .object(try VaultCrypto.wrapOtherVaultKey(vkey, firstKey: first, accountId: vv.accountId, vaultId: vid, epoch: 1).json),
            ]),
            "records": .array(recs),
        ]
        let vpath = URL(fileURLWithPath: path).deletingLastPathComponent().appendingPathComponent("from-swift-vaults.json")
        try e.encode(vaults).write(to: vpath)
    }
}

extension Sealed {
    var json: JSONObject { ["iv": .string(iv), "ct": .string(ct)] }
}
