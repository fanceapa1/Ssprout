-- One garden document per account (ADR 0410, docs/systems/server.md). `revision` starts at 1 and
-- only moves through a compare-and-swap UPDATE. `snapshot` is the visit snapshot, filled later.
CREATE TABLE gardens (
  account_id     uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
  revision       bigint NOT NULL CHECK (revision >= 1),
  schema_version int NOT NULL CHECK (schema_version >= 1),
  doc            jsonb NOT NULL,
  snapshot       jsonb,
  size_bytes     int NOT NULL CHECK (size_bytes > 0),
  updated_at     timestamptz NOT NULL
);
