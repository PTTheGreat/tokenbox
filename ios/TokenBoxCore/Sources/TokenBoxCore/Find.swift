import Foundation

/// Finding a key again, as src/core/find.ts: same matching and the same "recently used first" order.
public enum Find {
    /// `q` is already lower-cased. Every word must match.
    public static func matches(_ it: Item, _ q: String) -> Bool {
        let hay = ([it.title, it.platformName, it.account, it.notes, it.url] + it.tags + it.variables.map(\.name)
            + it.fields.filter { !$0.secret }.map { "\($0.label) \($0.value)" }).joined(separator: "\n").lowercased()
        // Keys match by what a platform's own page still shows of them: the start and the end.
        let key = it.secret.lowercased()
        let words = q.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        return (words.isEmpty ? [""] : words).allSatisfy { w in
            w.isEmpty || hay.contains(w) || (w.utf16.count >= 2 && (key.hasSuffix(w) || key.hasPrefix(w)))
        }
    }

    /// When each key was last copied, by id, in milliseconds. Kept on this device only.
    public typealias Used = [String: Double]

    static func recent(_ it: Item, _ used: Used) -> Double {
        max(used[it.id] ?? 0, (ISODate.date(it.updatedAt)?.timeIntervalSince1970 ?? 0) * 1000)
    }

    public static func byRecent(_ items: [Item], _ used: Used) -> [Item] {
        items.enumerated().sorted { a, b in
            let (x, y) = (recent(a.element, used), recent(b.element, used))
            return x != y ? x > y : a.offset < b.offset
        }.map(\.element)
    }
}
