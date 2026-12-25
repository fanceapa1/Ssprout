import { parseGarden } from '../core/persistence';
import type { GardenState } from '../core/state';
import { hasGarden } from './arrive';

/** What the old address does when it is opened (ADR 0421, docs/systems/move.md › Leaving). No DOM. */

/** Set here once the new address has said the garden is there: `{ at, stamp }`. */
export const MOVED_KEY = 'studysprout:moved';

/** Tells one stored text from another (FNV-1a and the length); not a secret. */
export function stampOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(16)}`;
}

export type Departure =
  /** no garden here, or all of it has moved: straight to the new address */
  | { kind: 'go' }
  /** asked for a garden that this browser does not have here */
  | { kind: 'none' }
  | {
      kind: 'offer';
      /** null: the stored garden does not read; it can still be saved as it is */
      garden: GardenState | null;
      /** a home-screen app on Apple's systems keeps storage of its own: its garden travels as a file */
      asFile: boolean;
    };

export function departure(raw: string | null, moved: string | null, opts: { now: number; again: boolean; asFile: boolean }): Departure {
  const { now, again, asFile } = opts;
  const read = raw === null ? null : parseGarden(raw, { now });
  if (raw === null || (read?.ok && !hasGarden(read.value.state))) return { kind: again ? 'none' : 'go' };
  if (!again && !asFile && movedStamp(moved) === stampOf(raw)) return { kind: 'go' };
  return { kind: 'offer', garden: read?.ok ? read.value.state : null, asFile };
}

export const movedNote = (raw: string, now: number): string => JSON.stringify({ at: now, stamp: stampOf(raw) });

function movedStamp(note: string | null): string | null {
  try {
    const stamp = (JSON.parse(note ?? 'null') as { stamp?: unknown } | null)?.stamp;
    return typeof stamp === 'string' ? stamp : null;
  } catch {
    return null;
  }
}
