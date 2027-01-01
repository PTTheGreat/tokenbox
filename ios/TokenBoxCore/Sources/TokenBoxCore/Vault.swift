#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
import Foundation

/// An open vault: the vault key, and the decrypted records. Every write is encrypted, saved on
/// the device and marked for sync before it returns. A port of src/core/vault.ts.
public actor Vault {
    public nonisolated let accountId: String
    private let cache: any VaultCache
    private var key: SymmetricKey?
    private var docs: [String: Doc] = [:]
    /// id → the revision we hold, and whether the server has it yet.
    private var revs: [String: (rev: Int, dirty: Bool)] = [:]
    private var tail: Task<Void, Never>?
    private var continuations: [UUID: AsyncStream<Void>.Continuation] = [:]

    private init(cache: any VaultCache, accountId: String, key: SymmetricKey) {
        self.cache = cache
        self.accountId = accountId
        self.key = key
    }

    public static func open(cache: any VaultCache, accountId: String, rawKey: Data) async throws -> Vault {
        let v = Vault(cache: cache, accountId: accountId, key: SymmetricKey(data: rawKey))
        try await v.load()
        return v
    }

    private func load() async throws {
        for r in try await cache.records() {
            guard let doc = try decrypt(r.wire) else { continue }
            docs[r.id] = doc
            revs[r.id] = (r.rev, r.dirty)
        }
    }

    /// Fires after every change. Ends when the vault locks.
    public func changes() -> AsyncStream<Void> {
        let (stream, c) = AsyncStream<Void>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let id = UUID()
        continuations[id] = c
        c.onTermination = { [weak self] _ in Task { await self?.forget(id) } }
        return stream
    }

    private func forget(_ id: UUID) { continuations[id] = nil }

    private func changed() { for c in continuations.values { c.yield() } }

    public func lock() {
        key = nil
        docs = [:]
        revs = [:]
        for c in continuations.values { c.finish() }
        continuations = [:]
    }

    public var locked: Bool { key == nil }

    private func requireKey() throws -> SymmetricKey {
        guard let key else { throw CoreError.locked }
        return key
    }

    /// nil when a record fails authentication: tampered with or damaged, so it is never shown.
    private func decrypt(_ r: WireRecord) throws -> Doc? {
        let k = try requireKey()
        return (try? VaultCrypto.openJSON(k, r.sealed, aad: VaultCrypto.recordAAD(accountId, r.id, r.rev), as: Doc.self)).map(complete)
    }

    private func encrypt(_ doc: Doc, rev: Int) throws -> CachedRecord {
        let s = try VaultCrypto.sealJSON(try requireKey(), doc, aad: VaultCrypto.recordAAD(accountId, doc.id, rev))
        return CachedRecord(WireRecord(id: doc.id, rev: rev, iv: s.iv, ct: s.ct), dirty: true)
    }

    private func store(_ records: [CachedRecord], _ newDocs: [Doc]) async throws {
        try await cache.put(records)
        for (r, d) in zip(records, newDocs) {
            docs[r.id] = d
            revs[r.id] = (r.rev, r.dirty)
        }
        changed()
    }

    /// Writes run one at a time so revisions can't interleave (actor methods can, across awaits).
    private func serial<T: Sendable>(_ op: @escaping @Sendable (isolated Vault) async throws -> T) async throws -> T {
        let prev = tail
        let task = Task<T, Error> {
            await prev?.value
            return try await op(self)
        }
        tail = Task { _ = await task.result }
        return try await task.value
    }

    private func write(_ newDocs: [Doc]) async throws {
        try await serial { v in
            var records: [CachedRecord] = []
            for doc in newDocs {
                let held = v.revs[doc.id]
                // Several edits before a sync are still one step ahead of the server.
                let rev = held.map { $0.dirty ? $0.rev : $0.rev + 1 } ?? 1
                records.append(try v.encrypt(doc, rev: rev))
            }
            try await v.store(records, newDocs)
        }
    }

    // MARK: items

    public func items() throws -> [Item] {
        _ = try requireKey()
        return docs.values.compactMap(\.item).sorted { $0.updatedAt > $1.updatedAt }
    }

    public func get(_ id: String) -> Item? { docs[id]?.item }

    @discardableResult
    public func save(_ item: Item) async throws -> Item {
        var next = item
        next.updatedAt = ISODate.now()
        next = withHistory(get(item.id), next)
        try await write([next.doc])
        return next
    }

    public func saveMany(_ items: [Item]) async throws { try await write(items.map(\.doc)) }

    public func remove(_ id: String) async throws { try await write([Doc.tombstone(id: id)]) }

    /// An extra vault's own name, kept in it as {"type": "vault", "id": "vault", "name"}.
    public var name: String? { docs["vault"].flatMap { $0.kind == .vault ? $0.json["name"]?.string : nil } }

    public func rename(_ name: String) async throws {
        try await write([Doc(json: ["type": .string("vault"), "id": .string("vault"), "updatedAt": .string(ISODate.now()), "name": .string(name)])])
    }

    public var settings: Settings { Settings(docs["settings"].flatMap { $0.kind == .settings ? $0 : nil }) }

    public func saveSettings(_ s: Settings) async throws {
        var json = docs["settings"]?.json ?? [:]
        json["type"] = .string("settings")
        json["id"] = .string("settings")
        json["updatedAt"] = .string(ISODate.now())
        json["autoLockMinutes"] = .int(s.autoLockMinutes)
        json["clipboardSeconds"] = .int(s.clipboardSeconds)
        try await write([Doc(json: json)])
    }

    // MARK: sync

    public var pending: Int { revs.values.filter(\.dirty).count }

    /// Records waiting to be sent.
    public func outbox() async throws -> [CachedRecord] {
        try await cache.records().filter { $0.dirty && revs[$0.id]?.rev == $0.rev }
    }

    /// The server took these. An edit made while the request was in flight stays queued, one step further on.
    public func markSynced(_ sent: [CachedRecord]) async throws {
        try await serial { v in
            let now = Dictionary(try await v.cache.records().map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            var out: [CachedRecord] = []
            var outDocs: [Doc] = []
            for s in sent {
                guard var cur = now[s.id], let doc = v.docs[s.id] else { continue }
                outDocs.append(doc)
                if cur.ct == s.ct {
                    cur.dirty = false
                    out.append(cur)
                } else {
                    out.append(try v.encrypt(doc, rev: s.rev + 1))
                }
            }
            try await v.store(out, outDocs)
        }
    }

    /// Take in records from the server, merging any that were also edited here.
    public func applyRemote(_ records: [WireRecord]) async throws {
        try await serial { v in
            var out: [CachedRecord] = []
            var outDocs: [Doc] = []
            for r in records {
                let held = v.revs[r.id]
                // Never go backwards: an older revision than one we've seen is stale, or a replay.
                if let held, r.rev < (held.dirty ? held.rev : held.rev + 1) { continue }
                guard let theirs = try v.decrypt(r) else { continue }
                let mine = v.docs[r.id]
                let merged = (held?.dirty ?? false) && mine != nil ? merge(mine!, theirs) : theirs
                outDocs.append(merged)
                out.append(merged == theirs ? CachedRecord(r, dirty: false) : try v.encrypt(merged, rev: r.rev + 1))
            }
            if !out.isEmpty { try await v.store(out, outDocs) }
        }
    }
}
