# KeySquirrel on iPhone

## Today: add it to the Home Screen

The website works in Safari on iOS 18 and later, with Face ID or Touch ID through iCloud Keychain, and it syncs with your other devices. **Share → Add to Home Screen** makes it open full-screen like an app. It works offline.

It can't add KeySquirrel to the share sheet or fill keys into other apps. That takes a native app.

## Next: a native app (planned)

SwiftUI, opening the **same vault with the same passkey**.

| Concern | Plan |
| --- | --- |
| Signing in | `ASAuthorizationPlatformPublicKeyCredentialProvider` with the PRF extension (iOS 18). The site publishes `/.well-known/apple-app-site-association` with `webcredentials`, so the app can use the passkey made on the web. |
| Encryption | CryptoKit `HKDF<SHA256>` and `AES.GCM`, checked against test vectors from the TypeScript core. |
| Sync | The existing API. The server needs the app's origin added and nothing else. |
| Storage | The same ciphertext, in the app container with `NSFileProtectionComplete`. |
| Capture | Share extension: select a key in any app, Share, KeySquirrel. |
| Clipboard | `UIPasteboard` with `expirationDate` and `localOnly`, so a copied key expires and doesn't reach other devices. |

Building it needs a Mac with Xcode and an Apple Developer account. The domain has to be final first, because the passkey belongs to it.
