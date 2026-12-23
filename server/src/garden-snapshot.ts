import { VISIT_VERSION, visitSnapshot, type VisitSnapshot } from '../../src/core/visit.ts';
import type { Db } from './db.ts';
import { checkGardenDoc } from './garden.ts';

const EMPTY: VisitSnapshot = { v: VISIT_VERSION, gardens: [] };

/** For a query with `LEFT JOIN gardens g`: null means "derive it", which an account without a garden does not need. */
export const SNAPSHOT_COLUMN = `CASE WHEN g.account_id IS NULL THEN '${JSON.stringify(EMPTY)}'::jsonb ELSE g.snapshot END AS snapshot`;

const isCurrent = (stored: unknown): stored is VisitSnapshot => (stored as { v?: unknown } | null)?.v === VISIT_VERSION;

/**
 * The account's stored snapshot, or one derived from its document and stored when the row has none
 * (saved before snapshots, or an older version of them). A document that no longer validates shows no plants.
 */
export async function storedOrDerived(db: Db, accountId: string, stored: unknown, now: number): Promise<VisitSnapshot> {
  if (isCurrent(stored)) return stored;
  const { rows } = await db.query<{ revision: number | bigint; schema_version: number; doc: unknown }>('SELECT revision, schema_version, doc FROM gardens WHERE account_id = $1', [accountId]);
  const row = rows[0];
  const checked = row && checkGardenDoc(row.schema_version, row.doc, now);
  if (!row || !checked?.ok) return EMPTY;
  const snapshot = visitSnapshot(checked.state);
  // only over the document it was derived from: a write in between stored its own
  await db.query('UPDATE gardens SET snapshot = $2::jsonb WHERE account_id = $1 AND revision = $3', [accountId, JSON.stringify(snapshot), row.revision]);
  return snapshot;
}
