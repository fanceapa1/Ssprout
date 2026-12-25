-- Seeds of older plants tell when the page was opened: a visit gets seeds mixed with this salt (ADR 0422).
-- The salt never leaves the server. Stored snapshots hold the old seeds, so they are derived again on read.
ALTER TABLE gardens ADD COLUMN visit_salt uuid NOT NULL DEFAULT gen_random_uuid();
UPDATE gardens SET snapshot = NULL;
