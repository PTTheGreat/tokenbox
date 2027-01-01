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

/** A device stays signed in for 30 days after it was last opened, and at most 90 after its passkey was last checked by the server. */
export const sessionEnds = (verifiedAt: number, usedAt: number) => Math.min(usedAt + 30 * DAY, verifiedAt + 90 * DAY);

/** How long a challenge can wait for its touch. */
export const CHALLENGE_LIFE = 10 * 60_000;

export interface PasskeyInfo {
  id: string;
  provider: string;
  synced: boolean;
  createdAt: number;
  lastUsedAt: number;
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
  /** Records per account, tombstones included. */
  records: 5000,
  /** Base64 characters per record. */
  recordSize: 64 * 1024,
  pushBatch: 40,
  pullPage: 200,
  passkeys: 10,
} as const;
