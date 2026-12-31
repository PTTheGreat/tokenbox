import Foundation

/// Name and domain come from Config/App.xcconfig through Info.plist, so renaming the product
/// or moving to the final domain is a config change, not a code change.
enum AppConfig {
    static let appName = Bundle.main.object(forInfoDictionaryKey: "TBAppName") as? String ?? "KeySquirrel"
    static let domain = Bundle.main.object(forInfoDictionaryKey: "TBDomain") as? String ?? "keysquirrel.tokendance.life"
    static var origin: URL { URL(string: "https://\(domain)")! }
    static var securityURL: URL { origin.appendingPathComponent("security") }
    static var privacyURL: URL { origin.appendingPathComponent("privacy") }
}
