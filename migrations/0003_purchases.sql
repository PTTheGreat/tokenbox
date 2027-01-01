-- Who has paid. A purchase opens one account at a time. See worker/purchases.ts.

CREATE TABLE purchases (
  id          TEXT PRIMARY KEY,   -- SHA-256 of the shop's own number for it, so this can't be looked up there
  account_id  TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  source      TEXT NOT NULL,      -- apple, or apple-sandbox for Apple's reviewers and testers, who don't pay
  created_at  INTEGER NOT NULL,
  refunded_at INTEGER             -- kept after the account is gone: a receipt from before the refund still looks fine
);
CREATE INDEX purchases_by_account ON purchases(account_id);
