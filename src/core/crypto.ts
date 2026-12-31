/**
 * TokenBox cryptography.
 *
 * Design (see SECURITY.md for the full write-up):
 *  - A random 256-bit Vault Key encrypts every item with AES-256-GCM.
 *  - The Vault Key is stored only in wrapped (encrypted) form, twice:
 *      1. under a key derived from the master password with Argon2id;
 *      2. under a key derived from a random 160-bit Recovery Key with HKDF-SHA256.
 *  - Every ciphertext is bound to its purpose and record id through AES-GCM
 *    additional authenticated data, so records cannot be swapped or replayed.
 *  - Nothing in plaintext (not even item names or providers) ever touches storage.
 */
import { argon2id } from "hash-wasm";
import { fromB64, fromBase32, randomBytes, toB64, toBase32, utf8, wipe } from "./encoding";

export interface KdfParams {
  alg: "argon2id";
  /** memory in KiB */
  m: number;
  /** iterations */
  t: number;
  /** parallelism */
  p: number;
  salt: string;
}

export interface Sealed {
  iv: string;
  ct: string;
}

/** OWASP 2025 recommends Argon2id with ≥19 MiB, t=2. We go well above that. */
export const DEFAULT_KDF = { m: 64 * 1024, t: 3, p: 1 } as const;

export async function derivePasswordKey(password: string, params: KdfParams): Promise<CryptoKey> {
  const raw = await argon2id({
    password: utf8.encode(password.normalize("NFKC")),
    salt: fromB64(params.salt),
    iterations: params.t,
    memorySize: params.m,
    parallelism: params.p,
    hashLength: 32,
    outputType: "binary",
  });
  const bytes = new Uint8Array(raw) as Uint8Array<ArrayBuffer>;
  try {
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    wipe(bytes);
    wipe(raw);
  }
}

export function newKdfParams(overrides: Partial<Omit<KdfParams, "alg" | "salt">> = {}): KdfParams {
  return { alg: "argon2id", ...DEFAULT_KDF, ...overrides, salt: toB64(randomBytes(16)) };
}

// ---------- Recovery key ----------

/** 20 random bytes → 32 base32 chars, shown as TBX-XXXX-XXXX-… */
export function generateRecoveryKey(): string {
  const body = toBase32(randomBytes(20));
  return "TBX-" + body.match(/.{1,4}/g)!.join("-");
}

export function normalizeRecoveryKey(input: string): string {
  return input.toUpperCase().replace(/^TBX/, "").replace(/[^A-Z2-7]/g, "");
}

export async function deriveRecoveryKey(recoveryKey: string, salt: string): Promise<CryptoKey> {
  const raw = fromBase32(normalizeRecoveryKey(recoveryKey));
  if (raw.length !== 20) throw new Error("bad-recovery-key");
  const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  wipe(raw);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: fromB64(salt), info: utf8.encode("tokenbox/recovery/v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// ---------- AES-GCM ----------

export async function seal(key: CryptoKey, plaintext: Uint8Array<ArrayBuffer>, aad: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(aad) },
    key,
    plaintext,
  );
  return { iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}

export async function open(key: CryptoKey, sealed: Sealed, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(sealed.iv), additionalData: utf8.encode(aad) },
    key,
    fromB64(sealed.ct),
  );
  return new Uint8Array(pt);
}

export async function sealJson(key: CryptoKey, value: unknown, aad: string): Promise<Sealed> {
  const bytes = utf8.encode(JSON.stringify(value));
  try {
    return await seal(key, bytes, aad);
  } finally {
    wipe(bytes);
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

// ---------- Vault key ----------

export function newVaultKeyBytes(): Uint8Array<ArrayBuffer> {
  return randomBytes(32);
}

export function importVaultKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** SHA-256 of a string, hex. Used in memory only (duplicate detection). */
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", utf8.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function uuid(): string {
  return crypto.randomUUID();
}
