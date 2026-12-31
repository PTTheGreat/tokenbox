import Foundation

/// Known API-key providers and formats. Resources/providers.json is exported from
/// src/core/providers.ts by tests/ios-vectors.test.ts, so the lists can't drift apart.
public struct Provider: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var color: String
    public var env: String
    public var console: String?
    public var baseUrl: String?
    public var category: String
}

public struct Detection: Sendable, Equatable {
    /// Candidate provider ids, best first; empty when unknown.
    public var providers: [String]
    public var label: String?
    /// The visible, non-secret prefix, such as "sk-ant-api03-".
    public var prefix: String
}

public enum Providers {
    struct Rule: Decodable {
        var re: String
        var flags: String
        var providers: [String]
        var prefix: String?
        var label: String?
    }

    struct File: Decodable {
        var providers: [Provider]
        var rules: [Rule]
    }

    private struct Compiled: @unchecked Sendable {
        var re: NSRegularExpression
        var prefix: NSRegularExpression?
        var rule: Rule
    }

    private static let file: File = {
        let url = Bundle.module.url(forResource: "providers", withExtension: "json")!
        return try! JSON.decode(File.self, from: Data(contentsOf: url))
    }()

    private static let rules: [Compiled] = file.rules.map { r in
        let opts: NSRegularExpression.Options = r.flags.contains("i") ? [.caseInsensitive] : []
        return Compiled(
            re: try! NSRegularExpression(pattern: r.re, options: opts),
            prefix: r.prefix.map { try! NSRegularExpression(pattern: $0, options: opts) },
            rule: r
        )
    }

    public static let all: [Provider] = file.providers
    private static let byId = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })

    public static func get(_ id: String?) -> Provider { byId[id ?? ""] ?? byId["custom"]! }

    public static func detect(_ raw: String) -> Detection {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let range = NSRange(key.startIndex..., in: key)
        for c in rules where c.re.firstMatch(in: key, range: range) != nil {
            var prefix = ""
            if let p = c.prefix, let m = p.firstMatch(in: key, range: range), let r = Range(m.range, in: key) { prefix = String(key[r]) }
            return Detection(providers: c.rule.providers, label: c.rule.label, prefix: prefix)
        }
        return Detection(providers: [], label: nil, prefix: "")
    }

    /// What provider dashboards show, e.g. "sk-ant-api03-…x7Qa".
    public static func fingerprint(_ secret: String, prefix: String? = nil) -> String {
        let s = secret.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.isEmpty { return "" }
        // JavaScript counts UTF-16 units; keys are ASCII, so characters are the same thing.
        if s.utf16.count <= 8 { return String(repeating: "•", count: s.utf16.count) }
        return "\(prefix ?? detect(s).prefix)…\(s.suffix(4))"
    }
}
