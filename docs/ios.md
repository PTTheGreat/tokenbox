# TokenBox on iPhone

## Today: install the web app

The web app is a full PWA and works offline. In Safari, open the hosted TokenBox page, tap **Share → Add to Home Screen**. It opens full-screen like a native app, the vault stays in that app's own storage on the phone, and nothing is sent to a server.

Limits of the PWA on iOS: no Face ID unlock, no system-wide AutoFill, and Safari may clear site data for home-screen apps that go unused for a long time. **Export an encrypted backup** occasionally.

## Next: native app (planned)

A SwiftUI app that reads and writes the **same vault format**, so an encrypted backup moves between the extension, the web app and the phone.

| Concern | Plan |
| --- | --- |
| UI | SwiftUI, same information architecture as the web app (list → detail, health check, settings). |
| Crypto | CryptoKit `AES.GCM` + `HKDF<SHA256>`; Argon2id through a small audited C library (e.g. the reference `phc-winner-argon2`) with the same parameters. Shared test vectors with the TypeScript core. |
| Storage | Encrypted records in the app container with `NSFileProtectionComplete`. |
| Unlock | Master password, then optionally Face ID / Touch ID: the vault key is stored in the Keychain under `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` with a `.biometryCurrentSet` access control, so it never leaves the Secure Enclave-protected keychain and is invalidated if biometrics change. |
| Capture | Share extension: select a key in Safari or any app → Share → TokenBox, with the same local provider detection. |
| Clipboard | `UIPasteboard` with `expirationDate` and `localOnly` so copied keys don't sync through Universal Clipboard. |
| Sync | Optional, later: iCloud Drive file of the encrypted vault (still zero-knowledge), never a TokenBox server. |

Building it needs Xcode on a Mac and an Apple Developer account for TestFlight/App Store.
