/**
 * KeySquirrel cryptography, all on WebCrypto. SECURITY.md has the full write-up.
 *
 *  - A random 256-bit vault key encrypts every record with AES-256-GCM.
 *  - The vault key is stored only encrypted ("wrapped"): once per passkey, under a key derived
 *    from that passkey's PRF output, and once under the recovery code.
 *  - Every ciphertext is bound to its account, record id and revision through additional
 *    authenticated data, so a server can't swap, relabel or splice records.
 */
import type { Sealed } from "../shared/protocol";
import { fromB64, fromBase32, randomBytes, toB64, toB64Url, toBase32, utf8, wipe } from "./encoding";

type Bytes = Uint8Array<ArrayBuffer>;

/** Input for the WebAuthn PRF extension. Constant: each passkey mixes in its own secret. */
export const PRF_INPUT = utf8.encode("keysquirrel/v1/prf");

async function hkdf(secret: Bytes, accountId: string, info: string): Promise<Bytes> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: utf8.encode(accountId), info: utf8.encode(info) }, base, 256),
  );
}

export function importKey(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function passkeyWrappingKey(prfOutput: Bytes, accountId: string): Promise<CryptoKey> {
  const raw = await hkdf(prfOutput, accountId, "keysquirrel/v1/passkey");
  try {
    return await importKey(raw);
  } finally {
    wipe(raw);
  }
}

// ---------- recovery code ----------

/** 160 random bits as 8 groups of 4. No O/0 or I/1 confusion: base32 has no 0, 1, 8 or 9. */
export function newRecoveryCode(): string {
  return toBase32(randomBytes(20)).match(/.{4}/g)!.join("-");
}

function recoveryBytes(code: string): Bytes {
  const bytes = fromBase32(code.toUpperCase().replace(/0/g, "O").replace(/1/g, "I").replace(/8/g, "B"));
  if (bytes.length !== 20) throw new Error("bad-recovery-code");
  return bytes;
}

/** What the server sees when someone signs in with a recovery code. Reveals nothing about the wrapping key. */
export async function recoveryAuth(code: string): Promise<string> {
  return toB64Url(await hkdf(recoveryBytes(code), "", "keysquirrel/v1/recovery-auth"));
}

export async function recoveryWrappingKey(code: string, accountId: string): Promise<CryptoKey> {
  return importKey(await hkdf(recoveryBytes(code), accountId, "keysquirrel/v1/recovery-key"));
}

// ---------- AES-256-GCM ----------

export async function seal(key: CryptoKey, plaintext: Bytes, aad: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8.encode(aad) }, key, plaintext);
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function open(key: CryptoKey, sealed: Sealed, aad: string): Promise<Bytes> {
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(sealed.iv), additionalData: utf8.encode(aad) }, key, fromB64(sealed.ct)),
  );
}

const PAD = 512;

/** JSON padded with trailing spaces to a multiple of 512 bytes, so size says little about content. */
export async function sealJson(key: CryptoKey, value: unknown, aad: string): Promise<Sealed> {
  const json = utf8.encode(JSON.stringify(value));
  const padded = new Uint8Array(Math.ceil(json.length / PAD) * PAD).fill(0x20);
  padded.set(json);
  try {
    return await seal(key, padded, aad);
  } finally {
    wipe(json);
    wipe(padded);
  }
}

export async function openJson<T>(key: CryptoKey, sealed: Sealed, aad: string): Promise<T> {
  const bytes = await open(key, sealed, aad);
  try {
    return JSON.parse(utf8.decode(bytes)) as T;
  } finally {
    wipe(bytes);
  }
}

// ---------- wrapping the vault key ----------

const wrapAad = (accountId: string, by: "passkey" | "recovery") => `keysquirrel/v1/vault-key/${accountId}/${by}`;

export const wrapVaultKey = (kek: CryptoKey, vaultKey: Bytes, accountId: string, by: "passkey" | "recovery") => seal(kek, vaultKey, wrapAad(accountId, by));

export const unwrapVaultKey = (kek: CryptoKey, wrapped: Sealed, accountId: string, by: "passkey" | "recovery") => open(kek, wrapped, wrapAad(accountId, by));

// ---------- more vaults ----------

const otherAad = (accountId: string, vaultId: string, epoch: number) => `keysquirrel/v1/vault-key/${accountId}/vault/${vaultId}/${epoch}`;

/**
 * Another vault's key, under the key of the account's first vault. Only the account's own devices can make one, so
 * the server can't slip in a vault whose key it knows.
 */
export const wrapOtherKey = (first: CryptoKey, vaultKey: Bytes, accountId: string, vaultId: string, epoch: number) => seal(first, vaultKey, otherAad(accountId, vaultId, epoch));

export const unwrapOtherKey = (first: CryptoKey, wrapped: Sealed, accountId: string, vaultId: string, epoch: number) => open(first, wrapped, otherAad(accountId, vaultId, epoch));

// ---------- a computer's keys ----------

const computerAad = (id: string, rev: number) => `keysquirrel/v1/computer/${id}/${rev}`;

/** Symmetric, so a bundle that opens was made by someone with the vault: the server can't make one up. */
export const sealForComputer = (key: CryptoKey, value: unknown, id: string, rev: number) => sealJson(key, value, computerAad(id, rev));

export const openForComputer = <T>(key: CryptoKey, sealed: Sealed, id: string, rev: number) => openJson<T>(key, sealed, computerAad(id, rev));

const P256 = { name: "ECDH", namedCurve: "P-256" };

export const newPair = () => crypto.subtle.generateKey(P256, false, ["deriveBits"]) as Promise<CryptoKeyPair>;

export const publicPart = async (pair: CryptoKeyPair) => new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));

/** The same key at both ends, from one's own pair and the other's public half. `context` is what the two are talking about. */
export async function agree(mine: CryptoKeyPair, theirs: Bytes, context: string): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey("raw", theirs, P256, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: other }, mine.privateKey, 256));
  const raw = await hkdf(shared, context, "keysquirrel/v1/connect");
  try {
    return await importKey(raw);
  } finally {
    wipe(shared);
    wipe(raw);
  }
}

/** SHA-256 of a string, hex. In memory only, for spotting duplicates. */
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", utf8.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
