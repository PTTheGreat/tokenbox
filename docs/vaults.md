# More than one vault

An account can hold several vaults. This is the groundwork for shared (team) vaults: the data format, the server and `src/core/vaults.ts` are in place, and no screen uses them yet.

## The first vault

Everyone has one, and it's exactly what it was before: its id is the account id, its key is wrapped by the passkeys and the recovery code, and `/sync` without a `vault` is about it. Apps that know nothing of other vaults keep working and never hear of them.

## Other vaults

| | |
|---|---|
| Id | 16 random bytes from the device, base64url (22 characters) |
| Key | 32 random bytes, one per vault |
| `keyWrap` | That key under the **first vault's key**: AES-256-GCM, 12-byte random IV, `{iv, ct}` in base64, tag at the end of `ct`. Additional data: `keysquirrel/v1/vault-key/{accountId}/vault/{vaultId}/{epoch}` |
| `epoch` | Which of the vault's keys this is. 1 until the key is first replaced |
| Records | As in the first vault: JSON padded to 512 bytes, AES-256-GCM. Additional data: `keysquirrel/v1/record/{vaultId}/{id}/{rev}` |
| Name | A record in the vault: `{"type": "vault", "id": "vault", "updatedAt", "name"}` |

So whatever opens the first vault, a passkey or the recovery code, opens the rest. Only the account's own devices can make a `keyWrap`, so a server can't slip in a vault whose key it knows.

`tests/vectors/vaults.json` has examples for other apps to check against. `from-swift-vaults.json` next to it was made by the iPhone app, and the tests here open it.

## The server

| | |
|---|---|
| `GET /vaults` | `{vaults: [{id, role: "owner", epoch, keyWrap, createdAt}]}`. The first vault isn't in it |
| `POST /vaults` | `{id, keyWrap}`, always epoch 1. Returns the list. Sending the same id again changes nothing, so a lost reply is safe to retry. `409 taken`, `409 too-many-vaults` (5 for now) |
| `DELETE /vaults/{id}` | For good, records included. Needs a passkey check from the last five minutes. Returns the list |
| `GET`, `POST /sync?vault={id}` | As `/sync`, with a change counter of its own. `404 unknown-vault` if it's gone or never was this account's: the two look the same |

Deleting the account deletes the vaults it owns.

It knows how many vaults an account has and which records are in which, besides what [SECURITY.md](../SECURITY.md) lists. Not their names.

## On the device

Each vault has its own encrypted copy: the IndexedDB database `keysquirrel:{vaultId}`, or `ks:v:{vaultId}:` in the extension's storage. The list of vaults, with their wrapped keys, is kept with the first vault's copy, so all of them open offline. Once a vault is off the server's list, its copy is removed.

## Before a screen uses this

- The backup file covers the first vault only.
- So do the health check, search and the extension's card.
- The privacy policy and the security pages need the line above about what the server knows.

## Sharing, not built

Decided with the iPhone app, so both sides build the same thing later. All of it can be added without touching what's above.

- **Identity.** Each account gets a random P-256 key pair. The private key is encrypted under the first vault's key, the public key is on the server.
- **Handing over a vault's key.** HPKE in Auth mode, DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM. Info: `keysquirrel/v1/vault-share/{vaultId}/{epoch}`. Additional data: `{from accountId}/{to accountId}`. Auth mode proves which key pair sent it. Anyone can encrypt to a public key, so without that the server could invent a vault and have you save keys in it.
- **Whose key pair it is** still comes from the server, so people need a way to compare them, such as a short code read to each other.
- **Accepting** wraps the vault's key again under one's own first vault, in the format above. From then on a shared vault opens like any other.
- **Removing someone** replaces the vault's key: a new random one, `epoch` + 1, wrapped for everyone who stays, and every record encrypted again. Records will then say which epoch they're from, and those that say nothing are from 1. A device never accepts a lower epoch than it has seen. What the person could already read, they may have kept, so the API keys themselves need replacing at their platforms too.
- **To decide:** roles besides owner, and what happens to a shared vault when its owner leaves.
