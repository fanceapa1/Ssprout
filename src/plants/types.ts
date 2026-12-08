import type { Rng } from '../core/rng';
import type { Painter } from '../paint';
import type { SpeciesData } from './species-data';

export * from './species-data';

export interface SpeciesDrawOptions {
  w: number;
  h: number;
  /** 0 = seedling … 1 = full bloom */
  growth: number;
}

export interface SpeciesDef extends SpeciesData {
  /** paint the plant into p's canvas (w×h px); base at anchor; growth 0..1 */
  draw(p: Painter, rng: Rng, opts: SpeciesDrawOptions): void;
}
