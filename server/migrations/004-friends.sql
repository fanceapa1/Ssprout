-- Friends (ADRs 0415, 0416, docs/systems/friends.md). Only named accounts take part. The three
-- counters are kept by triggers, so the limits hold as CHECK constraints under any concurrency.
ALTER TABLE accounts
  ADD COLUMN display_name text CONSTRAINT accounts_display_name_length CHECK (char_length(display_name) BETWEEN 1 AND 24),
  ADD COLUMN friend_code text CONSTRAINT accounts_friend_code_shape CHECK (friend_code ~ '^[a-z]{3,7}-[a-z]{3,7}-[a-z]{3,7}-[0-9]{2}$'),
  ADD COLUMN visibility text NOT NULL DEFAULT 'friends' CONSTRAINT accounts_visibility CHECK (visibility IN ('friends', 'private')),
  ADD COLUMN friend_count int NOT NULL DEFAULT 0 CONSTRAINT accounts_friend_limit CHECK (friend_count BETWEEN 0 AND 50),
  ADD COLUMN outgoing_count int NOT NULL DEFAULT 0 CONSTRAINT accounts_outgoing_limit CHECK (outgoing_count BETWEEN 0 AND 20),
  ADD COLUMN invite_count int NOT NULL DEFAULT 0 CONSTRAINT accounts_invite_limit CHECK (invite_count BETWEEN 0 AND 10),
  ADD CONSTRAINT accounts_friends_named CHECK (claimed_at IS NOT NULL OR (display_name IS NULL AND friend_code IS NULL));
-- Serves: the code lookup of POST /friends/requests, and uniqueness.
CREATE UNIQUE INDEX accounts_friend_code ON accounts (friend_code) WHERE friend_code IS NOT NULL;

-- One row per pair, a_id < b_id.
CREATE TABLE friendships (
  a_id       uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  b_id       uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);
-- Serves: friends of an account where it is b (the key serves a), and the cascade on b.
CREATE INDEX friendships_b ON friendships (b_id);

-- `declined_at` hides a request from its receiver only: declined, or sent across a block.
CREATE TABLE friend_requests (
  id          uuid PRIMARY KEY,
  from_id     uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  to_id       uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  declined_at timestamptz,
  CONSTRAINT friend_requests_pair UNIQUE (from_id, to_id),
  CHECK (from_id <> to_id)
);
-- The pair key serves the outgoing list, pair checks and the cascade on from_id; this index
-- serves the incoming list, the reverse-pair check and the cascade on to_id.
CREATE INDEX friend_requests_to ON friend_requests (to_id);

-- Single use: a redeemed invite is deleted. Only the SHA-256 of the token is kept.
CREATE TABLE invites (
  id         uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
-- Serves: the inviter's list, purging its expired invites, revoking, and the cascade.
CREATE INDEX invites_account ON invites (account_id, expires_at);
-- Serves: the nightly removal of expired invites.
CREATE INDEX invites_expires ON invites (expires_at);

-- `blocked_name` is the name as the blocker last saw it, for their own list.
CREATE TABLE blocks (
  blocker_id   uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  blocked_id   uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  blocked_name text,
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
-- Serves: "has the other one blocked me" and the cascade on blocked_id.
CREATE INDEX blocks_blocked ON blocks (blocked_id);

-- The owner reads these with SQL (docs/systems/friends.md). A reporter's deletion keeps the report.
CREATE TABLE reports (
  id            uuid PRIMARY KEY,
  reporter_id   uuid REFERENCES accounts ON DELETE SET NULL,
  reported_id   uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind = 'name'),
  reported_name text,
  created_at    timestamptz NOT NULL,
  resolved_at   timestamptz
);
-- Serves: hiding a reported name from its reporter, and one open report per pair.
CREATE UNIQUE INDEX reports_open ON reports (reporter_id, reported_id) WHERE resolved_at IS NULL;
-- Serve: the cascade on reported_id, set null on reporter_id, and the owner's review queue.
CREATE INDEX reports_reported ON reports (reported_id);
CREATE INDEX reports_reporter ON reports (reporter_id);
CREATE INDEX reports_queue ON reports (created_at) WHERE resolved_at IS NULL;

CREATE FUNCTION friends_count() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  d int := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE -1 END;
  r record;
BEGIN
  IF TG_OP = 'INSERT' THEN r := NEW; ELSE r := OLD; END IF;
  IF TG_TABLE_NAME = 'friendships' THEN
    UPDATE accounts SET friend_count = friend_count + d WHERE id = r.a_id;
    UPDATE accounts SET friend_count = friend_count + d WHERE id = r.b_id;
  ELSIF TG_TABLE_NAME = 'friend_requests' THEN
    UPDATE accounts SET outgoing_count = outgoing_count + d WHERE id = r.from_id;
  ELSE
    UPDATE accounts SET invite_count = invite_count + d WHERE id = r.account_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER friendships_count AFTER INSERT OR DELETE ON friendships FOR EACH ROW EXECUTE FUNCTION friends_count();
CREATE TRIGGER friend_requests_count AFTER INSERT OR DELETE ON friend_requests FOR EACH ROW EXECUTE FUNCTION friends_count();
CREATE TRIGGER invites_count AFTER INSERT OR DELETE ON invites FOR EACH ROW EXECUTE FUNCTION friends_count();
