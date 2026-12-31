-- KeySquirrel server schema. Everything a person types is ciphertext by the time it gets here.

CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,          -- random 128-bit id, no email or name
  created_at    INTEGER NOT NULL,
  seq           INTEGER NOT NULL DEFAULT 0, -- change counter for incremental sync
  recovery_hash TEXT NOT NULL UNIQUE,      -- SHA-256 of a token derived from the recovery code
  recovery_wrap TEXT NOT NULL              -- vault key, encrypted under the recovery code
);

CREATE TABLE passkeys (
  id           TEXT PRIMARY KEY,           -- WebAuthn credential id (base64url)
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  public_key   TEXT NOT NULL,              -- COSE public key (base64url)
  counter      INTEGER NOT NULL,
  transports   TEXT NOT NULL,
  provider     TEXT NOT NULL,              -- e.g. "Apple Passwords", for the device list
  synced       INTEGER NOT NULL,           -- whether the passkey itself is backed up by its provider
  key_wrap     TEXT NOT NULL,              -- vault key, encrypted under this passkey's PRF output
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX passkeys_by_account ON passkeys(account_id);

CREATE TABLE records (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,
  rev        INTEGER NOT NULL,             -- per-record revision, also authenticated inside the ciphertext
  seq        INTEGER NOT NULL,             -- account change counter when this revision was written
  iv         TEXT NOT NULL,
  ct         TEXT NOT NULL,
  PRIMARY KEY (account_id, id)
) WITHOUT ROWID;
CREATE INDEX records_by_seq ON records(account_id, seq);

CREATE TABLE challenges (
  challenge  TEXT PRIMARY KEY,
  purpose    TEXT NOT NULL,                -- signup | login | add
  account_id TEXT NOT NULL,                -- '' for login
  expires_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  verified_at INTEGER NOT NULL,            -- last passkey or recovery-code check
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_by_account ON sessions(account_id);
