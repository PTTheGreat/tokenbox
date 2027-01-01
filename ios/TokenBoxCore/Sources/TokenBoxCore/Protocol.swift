import Foundation

/// Wire format shared with the server and every other client: src/shared/protocol.ts.

/// AES-256-GCM output, base64.
public struct Sealed: Codable, Hashable, Sendable {
    public var iv: String
    public var ct: String
    public init(iv: String, ct: String) { self.iv = iv; self.ct = ct }
}

public struct WireRecord: Codable, Hashable, Sendable {
    public var id: String
    /// Starts at 1 and goes up by one per edit. Also authenticated inside the ciphertext.
    public var rev: Int
    public var iv: String
    public var ct: String
    public init(id: String, rev: Int, iv: String, ct: String) { self.id = id; self.rev = rev; self.iv = iv; self.ct = ct }
    public var sealed: Sealed { Sealed(iv: iv, ct: ct) }
}

public struct SignupOptions: Codable, Sendable {
    public var accountId: String
    public var challenge: String
    public var rpId: String
}

public struct SessionResponse: Codable, Sendable {
    public var token: String
    public var accountId: String
    public var rpId: String
    /// Vault key under the passkey that just signed in. Absent after a recovery-code sign-in.
    public var keyWrap: Sealed?
    public var recoveryWrap: Sealed
}

public struct PasskeyInfo: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var provider: String
    public var synced: Bool
    public var createdAt: Double
    public var lastUsedAt: Double
}

public struct PullResponse: Codable, Sendable {
    public var records: [WireRecord]
    public var seq: Int
    public var more: Bool
}

public struct PushResponse: Codable, Sendable {
    public var accepted: [String]
    public var conflicts: [WireRecord]
}

public enum Limits {
    public static let records = 5000
    public static let recordSize = 64 * 1024
    public static let pushBatch = 40
    public static let pullPage = 200
    public static let passkeys = 10
}

/// An extra vault, as GET /vaults lists it (docs/vaults.md). The first vault isn't listed.
public struct VaultInfo: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var role: String
    public var epoch: Int
    public var keyWrap: Sealed
    public var createdAt: Double?
}

public struct VaultList: Codable, Sendable { public var vaults: [VaultInfo] }

/// GET /api/plan. While the server doesn't know it yet (404), there's no limit.
public struct Plan: Codable, Sendable, Equatable {
    /// "free" or "lifetime". "none" only here, for a server from before plans (404).
    public var plan: String
    /// How many item records the free plan keeps, archived ones included. nil: no limit, which is
    /// also what everyone gets before plans are on sale.
    public var limit: Int?

    public init(plan: String, limit: Int?) { self.plan = plan; self.limit = limit }
    public static let unlimited = Plan(plan: "none", limit: nil)
    public var isPaid: Bool { plan == "lifetime" }
    /// The server knows plans: the lifetime unlock can be bought, even before the limit is on.
    public var offered: Bool { plan != "none" }
    /// Whether a vault with `count` keys may take `adding` more.
    public func allows(_ count: Int, adding: Int = 1) -> Bool { isPaid || limit.map { count + adding <= $0 } ?? true }
}
