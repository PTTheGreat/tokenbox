import Foundation

/// What a decrypted record holds, and how two edited copies are combined: src/core/items.ts.
///
/// A record stays a JSON object underneath. The typed properties read and write into it, so
/// fields this version of the app doesn't know about are kept as they were.
public struct Doc: Sendable, Hashable, Codable {
    public var json: JSONObject

    public init(json: JSONObject) { self.json = json }
    public init(from decoder: Decoder) throws { json = try decoder.singleValueContainer().decode(JSONObject.self) }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(json)
    }

    public enum Kind: String, Sendable { case item, deleted, settings }

    public var kind: Kind? { json["type"]?.string.flatMap(Kind.init(rawValue:)) }
    public var id: String { json["id"]?.string ?? "" }
    public var updatedAt: String { json["updatedAt"]?.string ?? "" }

    public var item: Item? { kind == .item ? Item(json: json) : nil }

    public static func tombstone(id: String, at: String = ISODate.now()) -> Doc {
        Doc(json: ["type": .string("deleted"), "id": .string(id), "updatedAt": .string(at)])
    }
}

public enum ISODate {
    nonisolated(unsafe) private static let formatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let lock = NSLock()

    /// Same shape as JavaScript's toISOString(): 2026-12-31T14:56:31.123Z. Records compare these as strings.
    public static func string(_ date: Date) -> String { lock.withLock { formatter.string(from: date) } }
    public static func now() -> String { string(Date()) }
    public static func date(_ s: String) -> Date? {
        lock.withLock { formatter.date(from: s) } ?? DayFormat.date(s)
    }
}

/// yyyy-MM-dd in the person's own time zone, for issued and expiry dates.
public enum DayFormat {
    public static func string(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    public static func date(_ s: String, calendar: Calendar = .current) -> Date? {
        let p = s.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
    }
}

public enum Environment: String, CaseIterable, Sendable {
    case none = "", dev, staging, prod
}

public struct ExtraField: Sendable, Hashable, Identifiable {
    public var id: String
    public var label: String
    public var value: String
    public var secret: Bool

    public init(id: String = UUID().uuidString.lowercased(), label: String = "", value: String = "", secret: Bool = false) {
        self.id = id; self.label = label; self.value = value; self.secret = secret
    }

    init(_ j: JSONValue) {
        let o = j.object ?? [:]
        self.init(id: o["id"]?.string ?? UUID().uuidString.lowercased(), label: o["label"]?.string ?? "", value: o["value"]?.string ?? "", secret: o["secret"]?.bool ?? false)
    }

    var json: JSONValue { .object(["id": .string(id), "label": .string(label), "value": .string(value), "secret": .bool(secret)]) }
}

public struct PastSecret: Sendable, Hashable {
    public var secret: String
    public var replacedAt: String
    public init(secret: String, replacedAt: String) { self.secret = secret; self.replacedAt = replacedAt }
    var json: JSONValue { .object(["secret": .string(secret), "replacedAt": .string(replacedAt)]) }
}

public struct Item: Sendable, Hashable, Identifiable {
    public var json: JSONObject

    public init(json: JSONObject) { self.json = json }

    private func str(_ k: String) -> String { json[k]?.string ?? "" }
    private mutating func set(_ k: String, _ v: String) { json[k] = .string(v) }
    private mutating func setOptional(_ k: String, _ v: String?) {
        if let v, !v.isEmpty { json[k] = .string(v) } else { json.removeValue(forKey: k) }
    }

    public var id: String { str("id") }
    public var provider: String { get { str("provider") } set { set("provider", newValue) } }
    public var title: String { get { str("title") } set { set("title", newValue) } }
    public var secret: String { get { str("secret") } set { set("secret", newValue) } }
    /// What it's for: the first thing people forget about an API key.
    public var purpose: String { get { str("purpose") } set { set("purpose", newValue) } }
    public var project: String { get { str("project") } set { set("project", newValue) } }
    public var environment: Environment {
        get { Environment(rawValue: str("environment")) ?? .none }
        set { set("environment", newValue.rawValue) }
    }
    public var account: String { get { str("account") } set { set("account", newValue) } }
    public var baseUrl: String { get { str("baseUrl") } set { set("baseUrl", newValue) } }
    public var notes: String { get { str("notes") } set { set("notes", newValue) } }
    public var tags: [String] {
        get { json["tags"]?.array?.compactMap(\.string) ?? [] }
        set { json["tags"] = .array(newValue.map(JSONValue.string)) }
    }
    public var fields: [ExtraField] {
        get { json["fields"]?.array?.map(ExtraField.init) ?? [] }
        set { json["fields"] = .array(newValue.map(\.json)) }
    }
    public var favorite: Bool { get { json["favorite"]?.bool ?? false } set { json["favorite"] = .bool(newValue) } }
    public var archived: Bool { get { json["archived"]?.bool ?? false } set { json["archived"] = .bool(newValue) } }
    public var createdAt: String { str("createdAt") }
    public var updatedAt: String { get { str("updatedAt") } set { set("updatedAt", newValue) } }
    public var issuedAt: String? { get { json["issuedAt"]?.string } set { setOptional("issuedAt", newValue) } }
    public var expiresAt: String? { get { json["expiresAt"]?.string } set { setOptional("expiresAt", newValue) } }
    /// Earlier secrets, newest first, kept when a key is replaced.
    public var history: [PastSecret] {
        get {
            json["history"]?.array?.compactMap { h in
                guard let o = h.object, let s = o["secret"]?.string else { return nil }
                return PastSecret(secret: s, replacedAt: o["replacedAt"]?.string ?? "")
            } ?? []
        }
        set { json["history"] = .array(newValue.map(\.json)) }
    }

    public var doc: Doc { Doc(json: json) }

    public static func blank(now: Date = Date()) -> Item {
        let iso = ISODate.string(now)
        return Item(json: [
            "type": .string("item"), "id": .string(UUID().uuidString.lowercased()), "provider": .string("custom"),
            "title": .string(""), "secret": .string(""), "purpose": .string(""), "project": .string(""),
            "environment": .string(""), "account": .string(""), "baseUrl": .string(""), "tags": .array([]),
            "notes": .string(""), "fields": .array([]), "favorite": .bool(false), "archived": .bool(false),
            "createdAt": .string(iso), "updatedAt": .string(iso), "issuedAt": .string(DayFormat.string(now)),
            "history": .array([]),
        ])
    }

    /// Days until it expires; negative once it has.
    public func daysToExpiry(now: Date = Date(), calendar: Calendar = .current) -> Int? {
        guard let e = expiresAt, let d = DayFormat.date(e, calendar: calendar) else { return nil }
        return calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: d).day
    }
}

public struct Settings: Sendable, Hashable {
    public var autoLockMinutes: Int
    public var clipboardSeconds: Int
    public static let `default` = Settings(autoLockMinutes: 10, clipboardSeconds: 30)

    init(_ doc: Doc?) {
        let d = Settings.default
        autoLockMinutes = doc?.json["autoLockMinutes"]?.int ?? d.autoLockMinutes
        clipboardSeconds = doc?.json["clipboardSeconds"]?.int ?? d.clipboardSeconds
    }

    public init(autoLockMinutes: Int, clipboardSeconds: Int) {
        self.autoLockMinutes = autoLockMinutes; self.clipboardSeconds = clipboardSeconds
    }
}

let historyLimit = 20

/// Record the old secret when a save replaces it.
public func withHistory(_ prev: Item?, _ next: Item) -> Item {
    guard let prev, !prev.secret.isEmpty, prev.secret != next.secret else { return next }
    var out = next
    out.history = Array(([PastSecret(secret: prev.secret, replacedAt: next.updatedAt)] + prev.history).prefix(historyLimit))
    return out
}

/// Two devices edited the same record. The newer edit wins, with one promise on top:
/// no secret is ever lost. If the losing side held a different key, it goes into history.
public func merge(_ a: Doc, _ b: Doc) -> Doc {
    let (win, lose) = a.updatedAt >= b.updatedAt ? (a, b) : (b, a)
    guard var w = win.item, let l = lose.item else { return win }
    var history = w.history
    var known = Set([w.secret] + history.map(\.secret))
    for h in [PastSecret(secret: l.secret, replacedAt: w.updatedAt)] + l.history where !h.secret.isEmpty && !known.contains(h.secret) {
        known.insert(h.secret)
        history.append(h)
    }
    // Stable, like Array.prototype.sort.
    history = history.enumerated().sorted { x, y in
        x.element.replacedAt != y.element.replacedAt ? x.element.replacedAt > y.element.replacedAt : x.offset < y.offset
    }.map(\.element)
    w.history = Array(history.prefix(historyLimit))
    return w.doc
}
