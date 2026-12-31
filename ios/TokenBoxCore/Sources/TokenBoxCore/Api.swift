import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct ApiError: Error, Equatable, Sendable {
    public var status: Int
    public var code: String
    public init(status: Int, code: String) { self.status = status; self.code = code }
}

/// The request never got an answer: no network, or the server is unreachable.
public struct OfflineError: Error, Equatable, Sendable { public init() {} }

public enum HTTPMethod: String, Sendable { case GET, POST, PUT, DELETE }

/// The TokenBox server API, as the rest of the core sees it. Tests swap in a fake server.
public protocol ServerAPI: Sendable {
    func call<T: Decodable & Sendable>(_ method: HTTPMethod, _ path: String, body: (any Encodable & Sendable)?, as: T.Type) async throws -> T
    func setToken(_ token: String?) async
    func hasToken() async -> Bool
}

public extension ServerAPI {
    func call<T: Decodable & Sendable>(_ method: HTTPMethod, _ path: String, _ body: (any Encodable & Sendable)? = nil) async throws -> T {
        try await call(method, path, body: body, as: T.self)
    }
}

private struct ErrorBody: Decodable { var error: String? }

public struct Empty: Codable, Sendable { public init() {} }

/// Thin client for the TokenBox server. The only network code in the app.
public actor HTTPServerAPI: ServerAPI {
    private let base: URL
    private let session: URLSession
    private var token: String?

    /// `base` is the site's origin, such as https://keysquirrel.com.
    public init(base: URL) {
        self.base = base
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 20
        #if !canImport(FoundationNetworking)
        config.waitsForConnectivity = false
        #endif
        session = URLSession(configuration: config)
    }

    public func setToken(_ token: String?) { self.token = token }
    public func hasToken() -> Bool { token != nil }

    public func call<T: Decodable & Sendable>(_ method: HTTPMethod, _ path: String, body: (any Encodable & Sendable)?, as: T.Type) async throws -> T {
        var req = URLRequest(url: URL(string: "/api" + path, relativeTo: base)!)
        req.httpMethod = method.rawValue
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try JSON.encode(body)
        }
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization") }
        let data: Data, response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw OfflineError()
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let ok = (200..<300).contains(status)
        if ok, let value = try? JSON.decode(T.self, from: data) { return value }
        guard let err = try? JSON.decode(ErrorBody.self, from: data) else {
            // A gateway error page is as good as being offline; a JSON error is a real answer.
            if status >= 500 { throw OfflineError() }
            throw ApiError(status: status, code: "server-error")
        }
        throw ApiError(status: status, code: err.error ?? "server-error")
    }
}
