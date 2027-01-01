import Foundation
import Testing
@testable import TokenBoxCore

struct PlanTests {
    @Test func limits() {
        let free = Plan(plan: "free", limit: 20)
        #expect(free.allows(19))
        #expect(!free.allows(20))
        #expect(!free.allows(15, adding: 6))
        #expect(Plan(plan: "lifetime", limit: 20).allows(500))
        #expect(Plan.unlimited.allows(10_000))
        #expect(!Plan.unlimited.offered)
        #expect(free.offered)
        #expect(Plan(plan: "free", limit: nil).offered)
        #expect(Plan(plan: "lifetime", limit: nil).offered)
    }

    /// Records of a kind this app doesn't know, such as the web's {"type": "computer"}, are kept
    /// as they are, not shown, and not counted towards the free limit.
    @Test func unknownKindsAreKeptAndNotCounted() async throws {
        let key = Encoding.random(32)
        let v = try await Vault.open(cache: MemoryCache(), accountId: "acct", rawKey: key)
        let doc = Doc(json: ["type": .string("computer"), "id": .string("c1"), "updatedAt": .string("2027-01-01T00:00:00.000Z"), "name": .string("MacBook"), "extra": .object(["a": .int(1)])])
        let sealed = try VaultCrypto.sealJSON(SymmetricKeyFor(Encoding.b64(key)), doc, aad: VaultCrypto.recordAAD("acct", "c1", 1))
        try await v.applyRemote([WireRecord(id: "c1", rev: 1, iv: sealed.iv, ct: sealed.ct)])
        var item = Item.blank()
        item.secret = "s"
        try await v.save(item)
        #expect(try await v.items().count == 1)
        let out = try await v.outbox()
        #expect(out.map(\.id) == [item.id])
    }
}
