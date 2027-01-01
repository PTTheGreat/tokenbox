-- Computers whose programs may use some of an account's keys. See docs/agents.md.

CREATE TABLE computers (
  id           TEXT PRIMARY KEY,         -- random 128-bit id, made in the browser that connected it
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,     -- SHA-256 of what the computer signs in with. It opens this row and nothing else
  rev          INTEGER NOT NULL,         -- goes up with every change. Also authenticated inside the ciphertext
  keys         TEXT NOT NULL,            -- the keys it may use, encrypted under a key only the vault and the computer have
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER                   -- to the hour
);
CREATE INDEX computers_by_account ON computers(account_id);
