#if DEBUG
import Foundation
import TokenBoxCore

/// Debug builds only: launch with `-demo unlocked` or `-demo locked` to see the app without a
/// passkey (the simulator has none for the real domain). Opens an in-memory vault of made-up
/// keys; nothing is written to disk or sent anywhere. Used for App Store screenshots.
enum Demo {
    enum Mode: String { case unlocked, locked, empty }

    static var mode: Mode? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-demo"), i + 1 < args.count else { return nil }
        return Mode(rawValue: args[i + 1])
    }

    /// `-screen detail|add|settings` opens that screen on top of the list.
    static var screen: String? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-screen"), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    /// Fake keys in each platform's real shape, so they're recognised and masked as real ones would be.
    static func items(now: Date = Date()) -> [Item] {
        func fake(_ prefix: String, _ length: Int, _ tail: String) -> String {
            let body = String((0..<length).map { _ in "abcdef0123456789".randomElement()! })
            return prefix + body + tail
        }
        let rows: [(String, String, [String], String, Int?)] = [
            ("博客的自动摘要", "openrouter", ["个人"], fake("sk-or-v1-", 60, "c41e"), nil),
            ("给助手联网搜索", "tavily", ["个人", "爬虫"], fake("tvly-dev-", 28, "p3Xd"), nil),
            ("每天抓竞品价格", "firecrawl", ["工作", "爬虫"], fake("fc-", 28, "41be"), 9),
            ("客服机器人", "anthropic", ["工作"], fake("sk-ant-api03-", 80, "x7Qa"), nil),
            ("注册验证邮件", "resend", ["工作"], fake("re_", 28, "aQ7n"), nil),
            ("自动发布版本", "github", ["个人"], fake("ghp_", 32, "mW2s"), nil),
            ("下载开源模型", "huggingface", ["个人"], fake("hf_", 30, "Lm5t"), nil),
            ("部署预览环境", "vercel", ["工作"], fake("vcp_", 40, "8Kp2"), nil),
        ]
        return rows.enumerated().map { i, r in
            var it = Item.blank(now: now.addingTimeInterval(Double(-i) * 3600 * 7))
            it.title = r.0
            it.provider = r.1
            it.tags = r.2
            it.secret = r.3
            if let days = r.4 { it.expiresAt = DayFormat.string(now.addingTimeInterval(Double(days) * 86400)) }
            if r.1 == "openrouter" { it.baseUrl = "https://openrouter.ai/api/v1" }
            return it
        }
    }
}
#endif
