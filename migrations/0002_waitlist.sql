-- People who asked to hear when the team plan opens. Kept apart from vaults: nothing here links
-- an email to an account, and a vault never needs one.

CREATE TABLE waitlist (
  email      TEXT PRIMARY KEY,             -- lower-cased
  team_size  TEXT NOT NULL,                -- '2-5' | '6-20' | '21-100' | '100+'
  today      TEXT NOT NULL,                -- free text: how the team shares keys now (may be '')
  lang       TEXT NOT NULL,                -- 'zh' | 'en', for the one email we send
  created_at INTEGER NOT NULL
);
