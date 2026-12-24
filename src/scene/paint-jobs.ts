/**
 * The garden's big paintings as jobs that run on any thread (ADR 0426): plain data in, finished
 * canvases out. The paint worker runs them; each is the same call the main thread would make, so
 * the pixels are the same. docs/systems/paint.md › Paint workers.
 */
import { castPlate } from '../ambience/cast';
import type { DayPhase } from '../ambience/daylight';
import { paperTexture, type AnyCanvas, type PaperOptions, type Quality } from '../paint';
import { PaintFault } from '../paint/sound';
import type { SceneryId } from '../scenery/ids';
import { getScenery } from '../scenery/registry';
import { packSprites, paintScene, softenCutEdges, spriteAtlasLayout, type PaintResult, type PaintView } from './background';
import { packSkyPlate, skyPlate, skyPlateSizes } from './sky-light';

export type PaintJob =
  /** a landscape painting and its sprites; `soften`: fade the cut sides of a strip (an overview) */
  | { kind: 'scene'; scenery: SceneryId; view: PaintView; quality: Quality; soften: boolean }
  /** a daylight phase's sky plate and its water plate */
  | { kind: 'sky'; scenery: SceneryId; seed: number; phase: DayPhase }
  /** a daylight phase's light plate and the grade wash under its marks */
  | { kind: 'light'; scenery: SceneryId; seed: string; phase: DayPhase }
  /** a paper texture: the whole frame's, the page's tile */
  | { kind: 'paper'; w: number; h: number; seed: number; options: PaperOptions };

/** What a scene job says about its painting besides the pictures. */
export type SceneMeta = Omit<PaintResult, 'canvas' | 'sprites'> & { sprites: Array<Omit<PaintResult['sprites'][number], 'canvas'>> };

export interface PaintJobResult {
  /** scene: the painting, then its sprites; sky: sky, water; light: plate, grade wash; paper: the texture */
  images: AnyCanvas[];
  /** what the paint cache keeps of it, in the cache's own layouts. Scene: the painting, the sprite atlas (null when there is none) */
  store: Array<AnyCanvas | null>;
  scene?: SceneMeta;
}

export interface PaintJobControl {
  cancelled: () => boolean;
  /** awaited between slices, so a cancel can arrive */
  yieldTo: () => Promise<void>;
}

/** ms a job paints between looks at its mailbox: nothing else waits for a worker's thread */
const SLICE_MS = 60;

export async function runPaintJob(job: PaintJob, ctl: PaintJobControl): Promise<PaintJobResult> {
  if (job.kind === 'paper') {
    const texture = paperTexture(job.w, job.h, job.seed, job.options);
    return { images: [texture], store: [texture] };
  }
  const s = getScenery(job.scenery);
  await s.painters.load();
  if (job.kind === 'sky') {
    const sizes = skyPlateSizes(s.sky, s.geometry.pond);
    const plate = skyPlate(s.sky, sizes, job.seed, job.phase);
    if (plate.fault) throw new PaintFault(plate.fault);
    return { images: [plate.sky, plate.water], store: [packSkyPlate(plate, sizes)] };
  }
  if (job.kind === 'light') {
    const { plate, grade, fault } = castPlate(s.geometry, s.light, job.seed, job.phase);
    if (fault) throw new PaintFault(fault);
    return { images: [plate, grade], store: [plate] };
  }
  const res = await paintScene(s.art, job.view, { quality: job.quality, sliceMs: SLICE_MS, closeView: !job.soften, ...ctl });
  if (res.fault) throw new PaintFault(res.fault);
  if (job.soften) softenCutEdges(res);
  const { canvas, sprites, ...rest } = res;
  return {
    images: [canvas, ...sprites.map((x) => x.canvas)],
    store: [canvas, packSprites(sprites, spriteAtlasLayout(s.art, job.view.scale))],
    scene: { ...rest, sprites: sprites.map(({ canvas: _, ...x }) => x) },
  };
}
