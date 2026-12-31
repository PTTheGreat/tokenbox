# The KeySquirrel iOS app

A native SwiftUI app in [`ios/`](../ios). It opens **the same vault with the same passkey** as the
website and the browser extension. There is no second account system and the server needs no new
endpoints.

## How the account is shared

There are no usernames. An account is a random id on the server, and what proves you own it is a
passkey whose relying party is the site's domain.

1. The site serves `/.well-known/apple-app-site-association` with
   `{"webcredentials":{"apps":["<TEAMID>.<bundle id>"]}}`, and the app's entitlements list
   `webcredentials:<domain>`. iOS checks both, then lets the app use that domain's passkeys.
2. So a passkey made on the website (saved in iCloud Keychain, 1Password, …) shows up in the app,
   and one made in the app works on the website. The app calls
   `ASAuthorizationPlatformPublicKeyCredentialProvider` with the same relying party id, and the
   client data's origin is `https://<domain>`, which the server already accepts.
3. The same passkey gives the same **PRF output** (iOS 18+), so it unwraps the same vault key.
   The server returns the wrapped key on `/api/login` exactly as it does for the browser.
4. Lost every device: the recovery code works in the app too (`/api/recover`), and the app then
   offers to add a passkey on the phone.

## How data syncs

Unchanged from the web: every record is encrypted on the device with the vault key
(AES-256-GCM, bound to account, record id and revision), padded to 512 bytes, and sent to
`/api/sync`. The server keeps ciphertext and a revision per record and only accepts the revision
that directly follows its own; on a conflict the device gets the server's copy back, merges
locally (newer edit wins, the other secret goes into history) and pushes again.

The app keeps the same ciphertext in one file in its container (`FileCache`, written with
`NSFileProtectionComplete`), so it opens offline. Edits made offline sync when the network returns.
It syncs on open, every 30 seconds while open, right after each edit, and on pull-to-refresh.

Records stay JSON underneath on iOS, so fields that a newer web app adds survive an edit made on
the phone.

## Keeping the two implementations in step

`ios/TokenBoxCore` ports `src/core` (crypto, items/merge, vault, sync, session) to Swift.
`tests/ios-vectors.test.ts` generates vectors with the TypeScript core
(`ios/TokenBoxCore/Tests/TokenBoxCoreTests/Resources/vectors.json`), checks that the TypeScript core
still opens them, and opens a fixture made by the Swift core (`from-swift.json`). The Swift tests
open the TypeScript vectors. **Any change to the crypto, record format or sync protocol has to
update both sides, or one of these tests fails.**

The vectors also pin the display and export helpers (`platformName`, `isUnnamed`, `variables`, `toDotenv`), `complete()` for older records, and search and ordering from `src/core/find.ts`. The provider list and key-detection rules are exported from `src/core/providers.ts` to
`ios/TokenBoxCore/Sources/TokenBoxCore/Resources/providers.json` by the same test.

```sh
npx vitest run tests/ios-vectors.test.ts          # TypeScript side, refreshes providers.json
cd ios/TokenBoxCore && swift test                  # Swift side (macOS, or Linux with swift-crypto)
```

## Building

Needs a Mac with Xcode 16+ and a paid Apple Developer account.

```sh
brew install xcodegen
cd ios
cp Config/Config.local.xcconfig.example Config/Config.local.xcconfig   # team id, domain
xcodegen
open TokenBox.xcodeproj
```

Name, bundle id and domain live in `ios/Config/App.xcconfig`. The website's
`public/.well-known/apple-app-site-association` must list `<TEAMID>.<bundle id>`.

Passkeys only work against a real HTTPS domain that serves the association file, so testing needs
the site deployed somewhere (a staging domain is fine for development, but passkeys made there
won't work on the production domain).

## Releasing

1. Pick the team in `ios/Config/App.xcconfig` (`DEVELOPMENT_TEAM`, 10 letters and digits from
   developer.apple.com → Membership) and put the same `<TEAMID>.dev.keysquirrel.app` in
   `public/.well-known/apple-app-site-association`, then deploy the site. Check it with
   `curl https://<domain>/.well-known/apple-app-site-association`.
2. Run the checks below on a real iPhone.
3. Fill in App Store Connect from [ios/AppStore/listing.md](../ios/AppStore/listing.md), which also
   has the screenshot recipe and the pre-submission checklist.
4. In Xcode: Product → Archive with the Release configuration, then Distribute → App Store Connect.

## Things to verify on a real device

- **PRF salt.** WebAuthn hashes the PRF input (`SHA-256("WebAuthn PRF" || 0x00 || input)`) before
  it reaches the authenticator. The app assumes AuthenticationServices does the same with
  `saltInput1`, so a web-made passkey yields the same secret in the app. Test: sign up on the
  website, open in the app. If it fails with a wrong key, pre-hash in `PasskeyService`.
- Third-party passkey managers (1Password, …) answer PRF in the app as they do in Safari.
- Cross-device sign-in (QR code from another phone) returns PRF.

## App Store notes

- Account deletion is in Settings (guideline 5.1.1(v)). No third-party login, so Sign in with Apple
  isn't required.
- Encryption is standard (CryptoKit) and only protects the user's own data:
  `ITSAppUsesNonExemptEncryption = NO`.
- Privacy manifest: no tracking, no collected data types linked to the user.
- Needs a privacy policy URL and a support URL on the site.

## Later

- Share extension: select a key in any app, Share, save it.
- English localization (the UI is Chinese first, like the website's default).
- Home Screen widget for keys that are about to expire.
