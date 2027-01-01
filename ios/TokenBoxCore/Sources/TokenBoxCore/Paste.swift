import Foundation

/// What was pasted or shared into the app: one new key, the lines of a .env, or nothing worth
/// keeping. A port of readPaste in src/core/capture.ts, with parseDotenv and
/// providerFromEnvName from src/core/providers.ts.
public enum Paste: Equatable, Sendable {
    public struct Line: Equatable, Sendable {
        public var name: String
        public var value: String
        public init(name: String, value: String) { self.name = name; self.value = value }
    }

    public struct Key: Equatable, Sendable {
        public var secret: String
        public var provider: String
        public var env: String
    }

    case key(Key)
    case env([Line])

    public static func read(_ text: String) -> Paste? {
        let s = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, s.count <= 200_000 else { return nil }
        if isFileKey(s) { return .key(Key(secret: s, provider: s.hasPrefix("{") ? "google" : "", env: "")) }
        let hasSpace = s.rangeOfCharacter(from: .whitespacesAndNewlines) != nil
        if !hasSpace && !s.matches(#"^[A-Za-z_]\w*="#) {
            let provider = Providers.detect(s).providers.first ?? ""
            return !provider.isEmpty || (s.count >= 20 && !s.matches(#"^https?:"#)) ? .key(Key(secret: s, provider: provider, env: "")) : nil
        }
        let env = parseDotenv(s).filter { $0.value.count >= 8 }
        if env.count == 1, !s.contains("\n") {
            let l = env[0]
            return .key(Key(secret: l.value, provider: Providers.detect(l.value).providers.first ?? providerFromEnvName(l.name) ?? "", env: l.name))
        }
        return env.isEmpty ? nil : .env(env)
    }

    /// Each line as a key, with its platform from the value's format or the variable's name.
    public var keys: [Key] {
        switch self {
        case .key(let k): [k]
        case .env(let lines): lines.map { Key(secret: $0.value, provider: Providers.detect($0.value).providers.first ?? Paste.providerFromEnvName($0.name) ?? "", env: $0.name) }
        }
    }

    static func isFileKey(_ s: String) -> Bool {
        s.matches(#"^-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]+-----END"#) || (s.matches(#"^\{[\s\S]*\}$"#) && s.matches(#""private_key"\s*:"#))
    }

    public static func parseDotenv(_ text: String) -> [Line] {
        var out: [Line] = []
        for line in text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            let line = String(line)
            guard let m = line.firstMatch(#"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*[=:]\s*(.*?)\s*$"#), m.count == 3 else { continue }
            var v = m[2]
            if v.count >= 2, (v.hasPrefix("\"") && v.hasSuffix("\"")) || (v.hasPrefix("'") && v.hasSuffix("'")) {
                v = String(v.dropFirst().dropLast())
            } else {
                v = v.replacingOccurrences(of: #"\s+#.*$"#, with: "", options: .regularExpression)
            }
            if !v.isEmpty { out.append(Line(name: m[1], value: v)) }
        }
        return out
    }

    static let envWords: [(String, String)] = [
        ("CLAUDE", "anthropic"), ("GOOGLE_(API|GENAI|GENERATIVE)", "google"), ("KIMI", "moonshot"), ("QWEN|BAILIAN", "dashscope"),
        ("ZHIPU|GLM|BIGMODEL", "zhipu"), ("^ARK_|DOUBAO|VOLC", "volcengine"), ("GROK", "xai"), ("PPLX", "perplexity"),
        ("^HF_|HUGGING", "huggingface"), ("^GH_", "github"), ("^AWS_", "aws"), ("^CF_", "cloudflare"), ("^CO_API", "cohere"),
        ("LANGCHAIN", "langsmith"), ("ALIBABA_CLOUD|ALIYUN", "aliyun"), ("TENCENT", "tencentcloud"),
    ]

    /// Guess the platform from a variable name such as OPENAI_API_KEY.
    public static func providerFromEnvName(_ name: String) -> String? {
        let n = name.uppercased()
        let words = n.split(whereSeparator: { !($0.isASCII && ($0.isLetter || $0.isNumber)) }).map(String.init)
        return Providers.all.first { $0.env == n }?.id
            ?? envWords.first { n.matches($0.0) }?.1
            ?? Providers.all.first { words.contains($0.id.uppercased()) }?.id
    }
}

extension String {
    func matches(_ pattern: String) -> Bool { range(of: pattern, options: .regularExpression) != nil }

    /// The whole match and its groups, or nil.
    func firstMatch(_ pattern: String) -> [String]? {
        guard let re = try? NSRegularExpression(pattern: pattern),
              let m = re.firstMatch(in: self, range: NSRange(startIndex..., in: self)) else { return nil }
        return (0..<m.numberOfRanges).map { i in Range(m.range(at: i), in: self).map { String(self[$0]) } ?? "" }
    }
}
