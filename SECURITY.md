# KeySquirrel security design

KeySquirrel stores API keys: the kind of secret a provider shows once and never again.
This document says what protects them, and what doesn't.

## In short

- Keys are encrypted on your device before they're uploaded. The server stores ciphertext it can't open.
- One passkey touch both signs you in and unlocks the vault. There is no master password.
- A recovery code, shown once, is the only other way in. We have no copy and can't reset it.

## What opens a vault

```
passkey ── WebAuthn PRF ──► 32 secret bytes ── HKDF-SHA-256 ──► wrapping key ─┐
                                                                              ├─► vault key (256 random bits)
recovery code (160 random bits) ───────────── HKDF-SHA-256 ──► wrapping key ─┘            │ AES-256-GCM
                                                                                          ▼
                                                                          every key, note and setting
```

- The **vault key** is random and made on your device. It is stored only encrypted ("wrapped"), once per passkey and once under the recovery code.
- **PRF** is a WebAuthn extension: the authenticator computes a secret that only this passkey can produce, after checking your fingerprint, face or PIN. The browser gives it to the page. KeySquirrel never sends it. `src/core/passkey.ts` builds what goes to the server field by field, and `tests/e2e.mjs` checks that no PRF output appears in any request or in the database.
- The **recovery code** is turned into two unrelated values: a proof the server can check (it stores only a SHA-256 of it) and a wrapping key it never sees. At 160 random bits it can't be guessed.
- Passkeys are tied to the site's domain, so a lookalike site can't ask for them.

## What each record looks like

Every record is JSON, padded to a multiple of 512 bytes, then encrypted with AES-256-GCM under a fresh random IV. The account id, record id and revision are authenticated with it, so records can't be swapped, relabelled or passed off as another revision. One that fails authentication is ignored.

Names, providers, purposes, notes and settings are encrypted exactly like the keys themselves. A deletion is an encrypted record too.

## What the server knows

A random account id; how many records you have, their approximate size and when they change; each passkey's public key, provider name (such as "Apple Passwords"), and when it was added and last used; when you sync; and, as any website does, your network address. When you open the vault from a card on a web page, the browser puts that page's site (such as `https://openrouter.ai`, never the full address) into the signed sign-in message, so the server sees it once. It checks the signature and doesn't store it. No email, name or phone number. Request logs are switched off in the Worker's configuration, and only errors are logged, without contents.

## Syncing

Each edit must directly follow the revision the server holds. If two devices change the same key, the second gets the first one's version, merges on the device and sends the result. The newer edit wins, and if the losing side held a different key it goes into that record's history, so **no key is lost to a conflict**. A device never accepts a revision older than one it has already seen.

## On your device

- An encrypted copy is kept so the vault opens at once, with a slow network or none: IndexedDB on the web, `chrome.storage.local` in the extension. It holds the same ciphertext as the server, plus the wrapped keys.
- While open, the vault key is a non-extractable WebCrypto key and decrypted items are only in memory. The vault locks after 10 idle minutes by default, in every tab at once.
- A device stays signed in for 30 days after the server last checked its passkey, and nothing but a passkey extends that. The touch that opens the vault also renews the session when the server can be reached, and the old session ends. A session renewed this way can sync and nothing else. Its token is stored encrypted under the vault key, so it takes the same touch to read, and is in memory only while the vault is open. The server stores its hash. Removing any passkey ends the sessions of all other devices.
- Adding or removing a passkey, replacing the recovery code and deleting the vault each need a passkey check from the last five minutes.
- The page's Content Security Policy allows scripts and connections from its own origin only, with Trusted Types enforced.

### The browser extension

**Where it runs.** On no web page at all until you've read what it does there and agreed. Chrome then asks you once more. After that, on the sites of the platforms it knows (`SITES` in `src/core/providers.ts`; about 85 addresses) and on any site you add yourself. Everywhere else it does nothing until you use its right-click menu, which gives it that one page for that one visit. You can switch it off again in Settings, and then nothing runs.

**What it reads there.** Two scripts run in the page, `src/extension/page.ts` and `src/extension/hook.ts`:

- Text at the moment you copy it, the words next to the button or in the dialog, and the page's title and address, to tell whether it's a key, whose it is and what it's called. Text that isn't a key is forgotten right away.
- The label of an input you click, to tell whether it wants a key. While you name a key on the platform's own form, that name is remembered to fill in the card.

Neither script can use the network, and neither has the vault. What they find goes to the extension's own memory and nowhere else: a key you've copied but not saved waits there for about ten minutes, is never written to disk, and is gone when the browser quits.

**The card is not part of the page.** It's a frame of the extension's own origin, inside a closed shadow root, so the site around it can't read or script it. `tests/e2e-extension.mjs` checks this. Your passkey is asked for in that frame, and the server accepts a passkey used inside someone else's page only when the frame is the extension itself.

**Filling.** A key goes into a page only when you pick it. The list names the site it will fill, and ignores clicks until it has been fully visible for a third of a second, so a page can't trick you into clicking it. Once filled, the key belongs to that page, as if you'd pasted it.

**While it's open.** A popup closes whenever it loses focus, so the vault key is kept in `chrome.storage.session` to avoid a touch every time: in memory only, hidden from web pages, gone when the browser quits, and removed when the auto-lock time passes. Other browser password managers make the same trade.

The extension clears the clipboard after 30 seconds by default. The website can't: browsers don't let a page touch the clipboard once you've switched away from it.

### Keys for agents and the terminal

- **Connecting.** `keysquirrel connect` makes a key pair for one use, waits on a random port of `127.0.0.1`, and opens the website with the public key after the `#`, which isn't sent to the server. Once you've unlocked with your passkey and chosen keys, the page encrypts them under a new random key, uploads that, and sends the key and a credential straight back to the tool on the same computer, encrypted to its public key. A link from someone else gains them nothing: the answer only goes to your own computer, and only the program that started it can open it.
- **On the server** there's only ciphertext and the credential's SHA-256. The credential fetches that one bundle and can't reach the vault. Id and revision are authenticated, so the server can't forge a bundle, swap two, or go back to an older one.
- **On the computer** there's one file, readable by your account only, with the ciphertext and what opens it. So any program running as you can read it, which is what you agree to. The encryption only keeps keys out of a search through the disk.
- **When an agent asks for a key**, the page shows its name and what it says the key is for. Both are its own words, for you to judge. Each time takes your passkey.
- **Kept out of the conversation where possible.** None of the three MCP tools returns a key's value. `run` puts keys into the environment of that one command, and hides them when its output goes to another program. That helps against accidents, not against a program that means to leak one.
- **A `.env` file has them in plain text**, because that's what programs that read one need. The tool first makes sure Git ignores the file, doesn't touch one that Git already tracks, and doesn't overwrite a value it didn't write. It updates the file when a key is replaced, and clears it when the computer is disconnected.

[docs/agents.md](docs/agents.md) has the whole story.

## What it doesn't protect against

- **Malware on an unlocked device**, or another browser extension allowed to read the page you're on. Besides what's on screen, it could take the session. That can't decrypt anything, but until you next renew it, or for 30 days at most, it could overwrite the encrypted records on the server with garbage. An encrypted backup protects against that.
- **The page a key comes from or goes to.** A platform sees the key it made, and a site you fill a key into has it from then on. An agent or program you give a key to can do everything the key allows.
- **A server that turns malicious.** It can't read what it stores, but it delivers the web app, and could deliver a version that leaks keys after you unlock. This is true of every web-based vault. The code of the extension and the terminal tool is fixed when it's installed, so they're less exposed.
- **Withheld changes.** A server could refuse to pass on edits, or show a brand-new device an old copy. It can't forge or alter one.
- **A lost, unlocked device.** Disconnect it in Settings if it was connected for agents. Removing its passkey stops it signing in and ends its session, and when it next tries to sign in, it deletes its wrapped key and can't open the copy it has, online or offline. Until then, someone who can use that passkey on that device could still open that copy, and the vault key stays the same. If you lose a device, replace the keys that matter with their providers.
- **Losing every passkey and the recovery code.** Nobody can open the vault then, including us.
- **Someone else holding your recovery code.** It opens everything.

## Which passkeys work

The passkey has to support PRF. As of late 2026 that means iCloud Keychain (iOS 18 / macOS 15 and later), Google Password Manager, 1Password, and Windows 11 with current updates. Windows Hello on Windows 10 doesn't. If yours doesn't, KeySquirrel says so and creates nothing.

## How it's checked

- `tests/capture.test.ts`: what counts as a key and which fields want one, including ordinary text that must be left alone.
- `tests/vault.test.ts`: encryption, tampering, merging, lost replies, rollback.
- `tests/server.test.ts`: replayed and foreign challenges, wrong origins, other accounts, stale sessions, last-passkey rules.
- `tests/vaults.test.ts`: several vaults in one account, the groundwork for sharing. No screen uses it yet. The format is in [docs/vaults.md](docs/vaults.md).
- `tests/e2e.mjs` and `tests/e2e-extension.mjs`: two devices, and the extension on stand-ins for real platform pages, in real Chrome. Then a search of everything sent and stored for readable text.
- `tests/computers.test.ts`, `tests/computers-server.test.ts`, `tests/cli.test.ts` and `tests/e2e-agents.mjs`: keys for agents, with forged answers, other accounts, access taken back, `.env` files and Git, and a simulated agent from asking for a key to using it.

It hasn't had an independent security audit.

## Reporting a vulnerability

Please [report it privately on GitHub](https://github.com/PTTheGreat/tokenbox/security/advisories/new) rather than in a public issue.
