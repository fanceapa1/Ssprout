/**
 * The rocky waterfall's painters, its own lazy chunk (ADR 0341): the landscape's steps (S6–S8),
 * its boulders, its sky plates and its own marks on the light plates (S10).
 */
import { createRng } from '../../core/rng';
import type { PaintStep, SceneArt } from '../../scene/background';
import { paintMargins } from '../../scene/paint-land';
import type { GardenPainters } from '../types';
import { WATERFALL_LIGHT } from './light';
import { paintDistance, paintThickets } from './paint-distance';
import { paintBankTufts, paintBanks, paintMoss, paintSprigs, paintTrail, paintTrailStones } from './paint-land';
import { paintButtress, paintCliff, paintGorge, paintLedges } from './paint-rocks';
import { paintPool, paintPoolShore } from './paint-pool';
import { paintStream, paintStreamShore } from './paint-stream';
import { paintFalls } from './paint-water';
import { paintCrownWoods, paintFerns, paintOverhang } from './paint-woods';
import { WATERFALL_SKY_PAINTERS } from './sky';
import { paintWaterfallRock } from './sprites';

/** The painting's elements, a filter for studio views (the sky is the daylight's plates). */
type Element = 'ridge' | 'banks' | 'gorge' | 'cliff' | 'ledges' | 'woods' | 'ferns' | 'water' | 'falls' | 'near' | 'path';

/** The paint steps, back to front, on white: the sky plates are multiplied over them. */
export function waterfallSteps(art: SceneArt, only?: readonly string[]): PaintStep[] {
  const root = createRng(art.seed);
  const r = (label: string) => root.fork(label);
  const steps: (PaintStep & { el: Element })[] = [
    // the land (S8): the far ridge, the banks and the meadow, under the cliff's reserved paper
    { el: 'ridge', name: 'far-ridge', run: (p) => paintDistance(p, r('far-ridge')) },
    { el: 'banks', name: 'banks', soft: true, run: (p) => paintBanks(p, r('banks')) },
    { el: 'banks', name: 'meadow', run: (p) => paintMoss(p, r('meadow')) },
    { el: 'banks', name: 'grass', run: (p) => paintSprigs(p, r('grass')) },
    { el: 'ridge', name: 'thickets', run: (p) => paintThickets(p, r('thickets')) },
    { el: 'path', name: 'trail', run: (p) => paintTrail(p, r('trail')) },
    // the rock (S6), back to front: the gorge behind the lip, the cliff, the buttress, the ledges
    { el: 'gorge', name: 'gorge', run: (p) => paintGorge(p, r('gorge')) },
    { el: 'cliff', name: 'cliff', run: (p) => paintCliff(p, r('cliff')) },
    { el: 'cliff', name: 'buttress', run: (p) => paintButtress(p, r('buttress')) },
    { el: 'ledges', name: 'ledges', run: (p) => paintLedges(p, r('ledges')) },
    // the vegetation on the rock (S8): the crown woods, the trees over the edge, moss and ferns
    { el: 'woods', name: 'crown-woods', run: (p) => paintCrownWoods(p, r('crown-woods')) },
    { el: 'woods', name: 'overhang', run: (p) => paintOverhang(p, r('overhang')) },
    { el: 'ferns', name: 'ferns', run: (p) => paintFerns(p, r('ferns')) },
    // the water (S7, PV2): the pool, the stream and their banks, then the falls over the cliff and the pool's back edge
    { el: 'water', name: 'pool', run: (p) => paintPool(p, r('pool')) },
    { el: 'water', name: 'stream', run: (p) => paintStream(p, r('stream')) },
    { el: 'water', name: 'shore', run: (p) => paintPoolShore(p, r('shore')) },
    { el: 'water', name: 'stream-shore', run: (p) => paintStreamShore(p, r('stream-shore')) },
    { el: 'falls', name: 'falls', run: (p) => paintFalls(p, r('falls')) },
    // the near foreground and the paper margins (S8), before the stones as in the garden
    { el: 'near', name: 'foreground', run: (p) => paintBankTufts(p, r('foreground')) },
    { el: 'near', name: 'margins', soft: true, run: (p) => paintMargins(p, r('margins')) },
    // the trail's stepping stones (S6), over the banks
    { el: 'path', name: 'stones', run: (p) => paintTrailStones(p, r('stones')) },
  ];
  return only ? steps.filter((s) => only.includes(s.el)) : steps;
}

export const WATERFALL_PAINTERS_LOADED: GardenPainters = { steps: waterfallSteps, rock: paintWaterfallRock, sky: WATERFALL_SKY_PAINTERS, light: WATERFALL_LIGHT };
