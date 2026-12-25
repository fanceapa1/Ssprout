import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { migrate, validateState } from '../../src/core/persistence.ts';
import { STATE_VERSION, type GardenState } from '../../src/core/state.ts';

/** "4 MB" is 4 MiB of raw JSON; the wire limit leaves room for gzip's own overhead. */
export const GARDEN_RAW_MAX = 4 * 1024 * 1024;
export const GARDEN_WIRE_MAX = GARDEN_RAW_MAX + 64 * 1024;
/** Gzipped: a garden of 4 MiB packs to about 700 KB; what packs worse is not one (ADR 0423). */
export const GARDEN_PACKED_MAX = 1024 * 1024;

const gzipAsync = promisify(gzip);

export type Checked =
  | { ok: true; state: GardenState; json: string }
  | { ok: false; kind: 'invalid'; path: string; message: string }
  | { ok: false; kind: 'too-new' };

/** Too large once gzipped. Only a document over the limit as it is needs to be packed to know. */
export async function packsTooLarge(json: string): Promise<boolean> {
  return json.length > GARDEN_PACKED_MAX && (await gzipAsync(json)).length > GARDEN_PACKED_MAX;
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * Brings `doc` (declared at `schemaVersion`) up to the server's version, validates it and returns the
 * normalised state and its JSON. The server stores that, not the bytes it was sent. Paths are the
 * core's own (`plants[3].seed`), or `$` for the whole document.
 */
export function checkGardenDoc(schemaVersion: number, doc: unknown, now: number): Checked {
  if (schemaVersion > STATE_VERSION) return { ok: false, kind: 'too-new' };
  const bad = (path: string, message: string): Checked => ({ ok: false, kind: 'invalid', path, message });
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return bad('$', 'expected an object');
  if ((doc as { version?: unknown }).version !== schemaVersion) return bad('version', 'does not match schemaVersion');
  const moved = migrate(doc, { now });
  if (!moved.ok) return bad(moved.error.path ?? 'version', clip(moved.error.message, 200));
  const valid = validateState(moved.value.doc, { now });
  if (!valid.ok) return bad(clip(valid.error.path ?? '$', 200), clip(valid.error.message, 200));
  const json = JSON.stringify(valid.value.state);
  if (json.includes('\\u0000')) return bad('$', 'contains a null character');
  return { ok: true, state: valid.value.state, json };
}
