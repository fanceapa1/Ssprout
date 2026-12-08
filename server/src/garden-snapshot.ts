import type { GardenState } from '../../src/core/state.ts';

/** The visit snapshot stored with each write. U14 fills it; until then the column stays empty. */
export function deriveVisitSnapshot(_state: GardenState): unknown {
  return null;
}
