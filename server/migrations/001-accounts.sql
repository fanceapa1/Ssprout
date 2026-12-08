-- Accounts and their signed-in devices (ADR 0406, docs/systems/accounts.md).
-- Secrets are never stored: passwords and garden keys as Argon2id PHC strings, tokens as SHA-256 hex.
CREATE TABLE accounts (
  id            uuid PRIMARY KEY,
  created_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL,
  claimed_at    timestamptz,
  username      text,
  password_hash text,
  key_hash      text,
  CONSTRAINT accounts_named_whole CHECK (
    (claimed_at IS NULL AND username IS NULL AND password_hash IS NULL AND key_hash IS NULL)
    OR (claimed_at IS NOT NULL AND username IS NOT NULL AND password_hash IS NOT NULL AND key_hash IS NOT NULL)
  ),
  CONSTRAINT accounts_username_canonical CHECK (username ~ '^[a-z0-9]([._-]?[a-z0-9])+$' AND length(username) BETWEEN 3 AND 32)
);
CREATE UNIQUE INDEX accounts_username ON accounts (username) WHERE username IS NOT NULL;
CREATE INDEX accounts_unclaimed_idle ON accounts (last_seen_at) WHERE claimed_at IS NULL;

CREATE TABLE devices (
  id           uuid PRIMARY KEY,
  account_id   uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  created_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  signed_in_at timestamptz
);
CREATE INDEX devices_account ON devices (account_id);
