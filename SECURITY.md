# TokenBox security design

TokenBox stores API keys, the kind of secret a provider shows you once and never again.
This document says exactly what protects them, and what doesn't.

## Principles

1. **Local only.** The vault lives on your device (IndexedDB in the web app, `chrome.storage.local` in the extension). There is no TokenBox server, account or sync service.
2. **Zero knowledge.** Everything written to storage is ciphertext, including item names, providers, purposes, notes and settings. Only record ids and a revision counter are in the clear.
3. **No network.** The web app ships a Content-Security-Policy with `connect-src 'self'`, and the extension uses `connect-src 'none'` and requests **no host permissions**. A bug or a malicious dependency cannot quietly send your keys somewhere. Links to provider consoles open in a new tab; TokenBox never fetches them.
4. **Small and auditable.** Runtime dependencies are React and [`hash-wasm`](https://github.com/Daninet/hash-wasm) (Argon2id). All other crypto is the browser's built-in WebCrypto.

## Key hierarchy

```
master password ──Argon2id(m=64 MiB, t=3, p=1, 16-byte salt)──► password key (AES-256)
                                                                      │ unwraps
recovery key (160 random bits) ──HKDF-SHA256(salt)──► recovery key ───┤
                                                                      ▼
                                                    vault key (256 random bits)
                                                                      │ AES-256-GCM
                                                                      ▼
                                                 every item + vault settings
```

* The **vault key** is generated with `crypto.getRandomValues` and never stored in the clear. It is stored twice, wrapped (AES-256-GCM) by the password key and by the recovery key.
* Argon2id parameters exceed the [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) minimum (19 MiB, t=2). They are stored in the vault header so they can be raised later without breaking old vaults.
* Each ciphertext uses a fresh 96-bit IV and **additional authenticated data** that binds it to its purpose and record id (`tokenbox/item/<id>`, `tokenbox/settings`, `tokenbox/vault-key/password`, …). Swapping, replaying or editing records is detected; a record that fails authentication is skipped, never trusted.
* A wrong password is detected by AES-GCM authentication failure. There is no password hash or verifier to brute-force offline other than the wrapped key itself, which costs a full Argon2id evaluation per guess.

## Recovery key

Created once at setup and shown once, like the API keys it protects. It is 160 bits from the CSPRNG, written as `TBX-XXXX-…` in base32, and can be printed as an Emergency Kit. Using it unwraps the vault key and immediately sets a new master password. It can be regenerated from Settings (the old one stops working).

There is no other way back in. TokenBox can't reset your password because nobody but you can decrypt the vault.

## While unlocked

* The vault key is imported into WebCrypto as **non-extractable**; decrypted items live only in page memory.
* Auto-lock after inactivity (default 5 minutes), optionally on tab switch, and on ⌘/Ctrl+L. Locking drops the key and clears decrypted items.
* Secrets are masked by default; a revealed secret hides itself again after 20 seconds.
* Copying a secret clears the clipboard after 30 seconds (configurable). The web app clears it only if it still holds the copied value (when the browser won't let it check, it clears it anyway); the extension clears it from an offscreen document after the popup closes.
* Secret inputs opt out of password-manager autofill and spellcheck so keys aren't sent to spellcheck services.

### Extension session

So the popup doesn't ask for the master password every time it opens, the raw vault key is kept in `chrome.storage.session`: memory only, never written to disk, cleared when the browser quits, hidden from content scripts (`TRUSTED_CONTEXTS`), and wiped by an alarm when the auto-lock interval passes. Locking manually removes it at once. This is the same trade-off other browser password managers make.

## Backups

**Export encrypted backup** writes the vault exactly as stored (header + ciphertext). It is useless without the master password that was current when it was exported, so it is safe to keep on a cloud drive. Importing a backup into another vault decrypts it with *its* password and re-encrypts every item under the receiving vault's key; newer edits win.

## What TokenBox does not protect against

* Malware or a malicious browser extension running on your unlocked device with access to the page.
* Someone who knows your master password, or your recovery key.
* A weak master password chosen against advice. Argon2id slows guessing but cannot make `123456` safe.
* Clipboard managers that record history before TokenBox clears the clipboard.

## Reporting a vulnerability

Please open a private security advisory on GitHub rather than a public issue.
