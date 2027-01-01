/** Wire format shared by the server and every client. Nothing here ever carries plaintext. */

/** AES-256-GCM output, base64. */
export interface Sealed {
  iv: string;
  ct: string;
}

export interface WireRecord extends Sealed {
  id: string;
  /** Starts at 1 and goes up by one per edit. Also authenticated inside the ciphertext. */
  rev: number;
}

export interface SignupOptions {
  accountId: string;
  challenge: string;
  rpId: string;
}

export interface SignupRequest {
  accountId: string;
  response: unknown;
  keyWrap: Sealed;
  recoveryAuth: string;
  recoveryWrap: Sealed;
}

export interface SessionResponse {
  token: string;
  accountId: string;
  rpId: string;
  /** Vault key under the passkey that just signed in. Absent after a recovery-code sign-in. */
  keyWrap?: Sealed;
  recoveryWrap: Sealed;
}

const DAY = 86_400_000;

/** A device stays signed in this long after the server last checked its passkey. Nothing but a passkey extends it. */
export const SESSION_LIFE = 30 * DAY;

/** How long a challenge can wait for its touch. */
export const CHALLENGE_LIFE = 10 * 60_000;

export interface PasskeyInfo {
  id: string;
  provider: string;
  synced: boolean;
  createdAt: number;
  lastUsedAt: number;
}

/** What an account may hold. The apps keep to it: the server can't tell a key from any other record. */
export interface Plan {
  plan: "free" | "lifetime";
  /** How many keys can be kept before no more can be added. null is no limit. */
  limit: number | null;
}

/** A vault beyond the account's first. Its records sync like the first one's, with `vault=<id>` added to the address. */
export interface VaultInfo {
  id: string;
  role: "owner";
  /** Which of the vault's keys `keyWrap` holds. 1 until the key is first replaced. */
  epoch: number;
  /** The vault's key, encrypted under the key of the account's first vault. */
  keyWrap: Sealed;
  createdAt: number;
}

export interface NewVault {
  /** 16 random bytes, base64url, made on the device: the wrapped key is bound to it. */
  id: string;
  keyWrap: Sealed;
}

/** A computer whose programs may use some of the keys. What it's called and which keys those are is in the vault, see `Computer`. */
export interface ComputerInfo {
  id: string;
  rev: number;
  createdAt: number;
  /** When it last fetched its keys, to the hour. null before the first time. */
  lastUsedAt: number | null;
}

/** The keys a computer may use, encrypted under a key that only the vault and the computer have. */
export interface ComputerKeys {
  /** Starts at 1 and goes up with every change. Also authenticated inside the ciphertext. */
  rev: number;
  keys: Sealed;
}

export interface NewComputer extends ComputerKeys {
  /** 16 random bytes, base64url. */
  id: string;
  /** SHA-256 of the token the computer will sign in with, base64url. The token itself never comes here from the vault. */
  tokenHash: string;
}

export interface PullResponse {
  records: WireRecord[];
  /** Pass back as `since` next time. */
  seq: number;
  more: boolean;
}

export interface PushResponse {
  accepted: string[];
  /** The server's current version of each record that had moved on. */
  conflicts: WireRecord[];
}

export const LIMITS = {
  /** Records per vault, tombstones included. */
  records: 5000,
  /** Base64 characters per record. */
  recordSize: 64 * 1024,
  pushBatch: 40,
  pullPage: 200,
  passkeys: 10,
  /** Besides the first. */
  vaults: 5,
  computers: 10,
  /** Base64 characters for all the keys of one computer. */
  computerKeys: 512 * 1024,
} as const;
