-- An account's vaults beyond its first. The first one is the account itself: it has the account's id, and its
-- records stay where they are. So nothing that exists moves, and older apps notice nothing. See docs/vaults.md.

CREATE TABLE vaults (
  id         TEXT PRIMARY KEY,             -- random 128-bit id, made on the device
  created_at INTEGER NOT NULL,
  seq        INTEGER NOT NULL DEFAULT 0    -- change counter for incremental sync
);

CREATE TABLE members (
  vault_id   TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,                -- owner, the only one for now
  epoch      INTEGER NOT NULL,             -- which key of the vault this is: 1 until it's first replaced
  key_wrap   TEXT NOT NULL,                -- that key, encrypted under the account's first vault's key
  created_at INTEGER NOT NULL,
  PRIMARY KEY (vault_id, account_id)
) WITHOUT ROWID;
CREATE INDEX members_by_account ON members(account_id);

CREATE TABLE vault_records (
  vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  rev      INTEGER NOT NULL,
  seq      INTEGER NOT NULL,
  iv       TEXT NOT NULL,
  ct       TEXT NOT NULL,
  PRIMARY KEY (vault_id, id)
) WITHOUT ROWID;
CREATE INDEX vault_records_by_seq ON vault_records(vault_id, seq);
