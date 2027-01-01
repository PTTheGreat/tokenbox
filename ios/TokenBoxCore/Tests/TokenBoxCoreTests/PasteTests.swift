import Testing
@testable import TokenBoxCore

/// Same cases as readPaste in src/core/capture.ts.
struct PasteTests {
    @Test func oneKey() {
        let k = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789"
        #expect(Paste.read("  \(k)\n") == .key(.init(secret: k, provider: "openai", env: "")))
        #expect(Paste.read("OPENAI_API_KEY=\(k)") == .key(.init(secret: k, provider: "openai", env: "OPENAI_API_KEY")))
        #expect(Paste.read("KIMI_KEY=\"abcdefghijklmnop1234\"") == .key(.init(secret: "abcdefghijklmnop1234", provider: "moonshot", env: "KIMI_KEY")))
    }

    @Test func notAKey() {
        #expect(Paste.read("hello") == nil)
        #expect(Paste.read("https://example.com/a/very/long/path/here") == nil)
        #expect(Paste.read("just some words that are not a key") == nil)
    }

    @Test func dotenv() {
        // Built at run time, so secret scanners don't take the made-up key for a real one.
        let fake = "sk-" + String(repeating: "0123456789abcdef", count: 2)
        let text = """
        # comment
        export ANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz
        DEEPSEEK_API_KEY = '\(fake)'
        DEBUG=1
        """
        guard case .env(let lines) = Paste.read(text) else { Issue.record("not env"); return }
        #expect(lines.map(\.name) == ["ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY"])
        #expect(lines[1].value == fake)
        #expect(Paste.read(text)?.keys.first?.provider == "anthropic")
    }

    @Test func privateKeyFile() {
        let pem = "-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----"
        #expect(Paste.read(pem)?.keys.first?.secret == pem)
    }
}
