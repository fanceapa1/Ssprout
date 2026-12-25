import type { MergeWorld } from '../core/merge';
import { slotLookup } from '../core/sceneries';
import { withFixtures } from '../dev/fixture-species';
import { allSpecies } from '../plants/registry';
import { getScenery, hasScenery } from './registry';

/** The species and spots a merge re-homes seedlings with: the same the reducer in `main.ts` uses. */
export function mergeWorld(fixtures = false): MergeWorld {
  const species = fixtures ? withFixtures(allSpecies()) : allSpecies();
  const byId = new Map(species.map((s) => [s.id, s]));
  const slots = slotLookup((id) => (hasScenery(id) ? getScenery(id).geometry.slots : []));
  return { getSpecies: (id) => byId.get(id), getSlot: slots.get, slotsOf: slots.of };
}
