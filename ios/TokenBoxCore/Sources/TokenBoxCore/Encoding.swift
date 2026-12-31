import Foundation

/// Base64, base64url and the RFC 4648 base32 used by recovery codes. Same rules as src/core/encoding.ts.
public enum Encoding {
    public static func b64(_ data: Data) -> String { data.base64EncodedString() }

    public static func fromB64(_ s: String) throws -> Data {
        guard let d = Data(base64Encoded: s) else { throw CoreError.badEncoding }
        return d
    }

    public static func b64url(_ data: Data) -> String {
        b64(data).replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    public static func fromB64url(_ s: String) throws -> Data {
        var t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while t.count % 4 != 0 { t += "=" }
        return try fromB64(t)
    }

    static let base32Alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")

    public static func base32(_ data: Data) -> String {
        var bits = 0, value = 0
        var out = ""
        for b in data {
            value = ((value << 8) | Int(b)) & 0xFFFF
            bits += 8
            while bits >= 5 {
                out.append(base32Alphabet[(value >> (bits - 5)) & 31])
                bits -= 5
            }
        }
        if bits > 0 { out.append(base32Alphabet[(value << (5 - bits)) & 31]) }
        return out
    }

    /// Ignores anything that isn't a base32 character, like the TypeScript version.
    public static func fromBase32(_ s: String) -> Data {
        var bits = 0, value = 0
        var out = Data()
        for ch in s.uppercased() {
            guard let idx = base32Alphabet.firstIndex(of: ch) else { continue }
            value = ((value << 5) | idx) & 0xFFFF
            bits += 5
            if bits >= 8 {
                out.append(UInt8((value >> (bits - 8)) & 255))
                bits -= 8
            }
        }
        return out
    }

    public static func random(_ n: Int) -> Data {
        var g = SystemRandomNumberGenerator()
        return Data((0..<n).map { _ in UInt8.random(in: .min ... .max, using: &g) })
    }
}

public enum CoreError: Error, Equatable, Sendable {
    case badEncoding
    case badRecoveryCode
    case locked
    case authenticationFailed
}
