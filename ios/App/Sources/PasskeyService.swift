import AuthenticationServices
import TokenBoxCore
import UIKit

/// Passkeys through AuthenticationServices. Because the app and the site share an associated
/// domain, these are the very passkeys made on the website (and synced by iCloud Keychain or a
/// passkey manager), and the PRF output is the same, so they unwrap the same vault key.
///
/// What goes to the server has the same shape as navigator.credentials gives the web app
/// (see toWire in src/core/passkey.ts). The client data's origin is https://<rpId>.
@MainActor
final class PasskeyService: NSObject, PasskeyAuthenticator {
    private var pending: CheckedContinuation<ASAuthorization, Error>?
    private var controller: ASAuthorizationController?

    nonisolated func create(rpId: String, challenge: Data, userId: Data, name: String, exclude: [String]) async throws -> PasskeyResult {
        try await MainActor.run { try self.checkSupport() }
        let auth = try await perform { [self] in
            let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
            let req = provider.createCredentialRegistrationRequest(challenge: challenge, name: name, userID: userId)
            req.userVerificationPreference = .required
            req.prf = .inputValues(.init(saltInput1: VaultCrypto.prfInput))
            req.excludedCredentials = exclude.compactMap { (try? Encoding.fromB64url($0)).map(ASAuthorizationPlatformPublicKeyCredentialDescriptor.init(credentialID:)) }
            return [req]
        }
        guard let reg = auth.credential as? ASAuthorizationPlatformPublicKeyCredentialRegistration, let attestation = reg.rawAttestationObject else {
            throw PasskeyError.failed("unexpected credential")
        }
        let id = Encoding.b64url(reg.credentialID)
        var secret = reg.prf?.first.map { $0.withUnsafeBytes { Data($0) } }
        if secret == nil, reg.prf?.isSupported != false {
            // Some passkey managers only answer PRF when signing in, so ask once more.
            secret = try? await use(rpId: rpId, challenge: nil, allow: [id]).prf
        }
        guard let secret, secret.count == 32 else { throw PasskeyError.noPRF }
        let response: JSONValue = .object([
            "id": .string(id),
            "rawId": .string(id),
            "type": .string("public-key"),
            "authenticatorAttachment": .string("platform"),
            "clientExtensionResults": .object([:]),
            "response": .object([
                "clientDataJSON": .string(Encoding.b64url(reg.rawClientDataJSON)),
                "attestationObject": .string(Encoding.b64url(attestation)),
                "transports": .array([.string("internal"), .string("hybrid")]),
            ]),
        ])
        return PasskeyResult(id: id, response: response, prf: secret)
    }

    nonisolated func use(rpId: String, challenge: Data?, allow: [String]) async throws -> PasskeyResult {
        try await MainActor.run { try self.checkSupport() }
        let auth = try await perform {
            let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
            let req = provider.createCredentialAssertionRequest(challenge: challenge ?? Encoding.random(32))
            req.userVerificationPreference = .required
            req.allowedCredentials = allow.compactMap { (try? Encoding.fromB64url($0)).map(ASAuthorizationPlatformPublicKeyCredentialDescriptor.init(credentialID:)) }
            req.prf = .inputValues(.init(saltInput1: VaultCrypto.prfInput), perCredentialInputValues: nil)
            return [req]
        }
        guard let a = auth.credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion else {
            throw PasskeyError.failed("unexpected credential")
        }
        guard let first = a.prf?.first else { throw PasskeyError.noPRF }
        let secret = first.withUnsafeBytes { Data($0) }
        let id = Encoding.b64url(a.credentialID)
        let response: JSONValue = .object([
            "id": .string(id),
            "rawId": .string(id),
            "type": .string("public-key"),
            "authenticatorAttachment": .string(a.attachment == .crossPlatform ? "cross-platform" : "platform"),
            "clientExtensionResults": .object([:]),
            "response": .object([
                "clientDataJSON": .string(Encoding.b64url(a.rawClientDataJSON)),
                "authenticatorData": .string(Encoding.b64url(a.rawAuthenticatorData)),
                "signature": .string(Encoding.b64url(a.signature)),
                "userHandle": .string(Encoding.b64url(a.userID)),
            ]),
        ])
        return PasskeyResult(id: id, response: response, prf: secret, elsewhere: a.attachment == .crossPlatform)
    }

    nonisolated func forget(rpId: String, credentialId: String) async {
        // iOS has no equivalent of PublicKeyCredential.signalUnknownCredential before iOS 26;
        // the passkey simply stops working with the server. Nothing to do.
    }

    // MARK: plumbing

    private func checkSupport() throws {
        if pending != nil { throw PasskeyError.failed("busy") }
    }

    private nonisolated func perform(_ makeRequests: @escaping @MainActor @Sendable () -> [ASAuthorizationRequest]) async throws -> ASAuthorization {
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<ASAuthorization, Error>) in
            Task { @MainActor in
                self.pending = c
                let controller = ASAuthorizationController(authorizationRequests: makeRequests())
                controller.delegate = self
                controller.presentationContextProvider = self
                self.controller = controller
                controller.performRequests()
            }
        }
    }

    private func finish(_ result: Result<ASAuthorization, Error>) {
        let c = pending
        pending = nil
        controller = nil
        c?.resume(with: result)
    }

    static func explain(_ error: Error) -> PasskeyError {
        if let e = error as? PasskeyError { return e }
        let ns = error as NSError
        // The system's own words and codes, so a screenshot says what really went wrong.
        let underlying = (ns.userInfo[NSUnderlyingErrorKey] as? NSError).map { " / \($0.domain) \($0.code)" } ?? ""
        let detail = "\(ns.domain) \(ns.code)\(underlying)：\(ns.localizedDescription)"
        guard let e = error as? ASAuthorizationError else { return .failed(detail) }
        switch e.code {
        case .canceled: return .cancelled
        case .matchedExcludedCredential: return .alreadyAdded
        case .notHandled, .notInteractive: return .unsupported
        default:
            // iOS says "not associated" when the app is not in the site's
            // apple-app-site-association (or hasn't fetched it yet).
            let said = "\(ns.localizedDescription) \(ns.userInfo)"
            return .failed(said.localizedCaseInsensitiveContains("not associated") ? "not-associated \(detail)" : detail)
        }
    }
}

extension PasskeyService: ASAuthorizationControllerDelegate {
    nonisolated func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        MainActor.assumeIsolated { finish(.success(authorization)) }
    }

    nonisolated func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        MainActor.assumeIsolated { finish(.failure(Self.explain(error))) }
    }
}

extension PasskeyService: ASAuthorizationControllerPresentationContextProviding {
    nonisolated func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
        }
    }
}
