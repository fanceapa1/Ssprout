-- Rate-limit windows shared by every copy of the server (ADR 0422). `key` is an HMAC: no address, name or id.
CREATE TABLE rate_windows (
  key      text PRIMARY KEY CHECK (key ~ '^[0-9a-f]{64}$'),
  count    bigint NOT NULL CHECK (count > 0),
  reset_at timestamptz NOT NULL
);
-- Serves: the nightly removal of ended windows.
CREATE INDEX rate_windows_reset ON rate_windows (reset_at);
