import Foundation

/// The on-device copy of the vault, so it opens instantly and works offline. It holds exactly
/// what the server holds: ciphertext. Same shape as src/core/cache.ts.
public struct CacheMeta: Codable, Sendable, Equatable {
    public var accountId: String
    public var rpId: String
    /// Vault key under each passkey used on this device, by credential id.
    public var keyWraps: [String: Sealed]
    public var recoveryWrap: Sealed
    /// Server change counter up to which this copy is complete.
    public var seq: Int
    /// This phone's session with the server, sealed with the vault key, so it's worth nothing
    /// while the vault is locked. Lets a touch open the vault without a trip to the server.
    public var session: StoredSession?

    public init(accountId: String, rpId: String, keyWraps: [String: Sealed], recoveryWrap: Sealed, seq: Int, session: StoredSession? = nil) {
        self.accountId = accountId; self.rpId = rpId; self.keyWraps = keyWraps; self.recoveryWrap = recoveryWrap; self.seq = seq; self.session = session
    }
}

public struct StoredSession: Codable, Sendable, Equatable {
    public var sealed: Sealed
    /// When the server last checked a passkey or the recovery code (ms).
    public var since: Double

    /// SESSION_LIFE in src/shared/protocol.ts: 30 days after the server last checked a passkey.
    public var ends: Double { since + 30 * Self.day }
    /// RENEW_AFTER in src/core/session.ts: a session this fresh isn't renewed on every touch.
    public var wantsRenewal: Bool { Date().timeIntervalSince1970 * 1000 - since > 12 * 3_600_000 }
    static let day: Double = 86_400_000
}

public struct CachedRecord: Codable, Sendable, Hashable {
    public var id: String
    public var rev: Int
    public var iv: String
    public var ct: String
    /// True while an edit made here hasn't reached the server yet.
    public var dirty: Bool

    public init(_ r: WireRecord, dirty: Bool) { id = r.id; rev = r.rev; iv = r.iv; ct = r.ct; self.dirty = dirty }
    public var wire: WireRecord { WireRecord(id: id, rev: rev, iv: iv, ct: ct) }
}

public protocol VaultCache: Sendable {
    func readMeta() async throws -> CacheMeta?
    func writeMeta(_ m: CacheMeta) async throws
    func records() async throws -> [CachedRecord]
    func put(_ records: [CachedRecord]) async throws
    func clear() async throws
}

public actor MemoryCache: VaultCache {
    public var meta: CacheMeta?
    public var map: [String: CachedRecord] = [:]
    public init() {}
    public func readMeta() -> CacheMeta? { meta }
    public func writeMeta(_ m: CacheMeta) { meta = m }
    public func records() -> [CachedRecord] { Array(map.values) }
    public func put(_ records: [CachedRecord]) { for r in records { map[r.id] = r } }
    public func clear() { meta = nil; map = [:] }
}

/// One JSON file in the app's container. Written atomically, and on iOS with complete file
/// protection, so it can't be read while the phone is locked even by something with the disk.
/// It is ciphertext anyway; this is a second layer.
public actor FileCache: VaultCache {
    struct Snapshot: Codable {
        var meta: CacheMeta?
        var records: [String: CachedRecord]
    }

    private let url: URL
    private var loaded: Snapshot?

    public init(url: URL) { self.url = url }

    public static func standard() throws -> FileCache {
        let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return FileCache(url: dir.appendingPathComponent("vault.json"))
    }

    private func snapshot() throws -> Snapshot {
        if let loaded { return loaded }
        let s: Snapshot
        if FileManager.default.fileExists(atPath: url.path) {
            s = try JSON.decode(Snapshot.self, from: Data(contentsOf: url))
        } else {
            s = Snapshot(meta: nil, records: [:])
        }
        loaded = s
        return s
    }

    private func save(_ s: Snapshot) throws {
        var options: Data.WritingOptions = [.atomic]
        #if os(iOS)
        options.insert(.completeFileProtection)
        #endif
        try JSON.encode(s).write(to: url, options: options)
        loaded = s
    }

    public func readMeta() throws -> CacheMeta? { try snapshot().meta }

    public func writeMeta(_ m: CacheMeta) throws {
        var s = try snapshot()
        s.meta = m
        try save(s)
    }

    public func records() throws -> [CachedRecord] { Array(try snapshot().records.values) }

    public func put(_ records: [CachedRecord]) throws {
        guard !records.isEmpty else { return }
        var s = try snapshot()
        for r in records { s.records[r.id] = r }
        try save(s)
    }

    public func clear() throws {
        try? FileManager.default.removeItem(at: url)
        loaded = Snapshot(meta: nil, records: [:])
    }
}
