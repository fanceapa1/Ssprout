/**
 * The waterfall's boulders (PV2): dark river stones cut like the garden's (`scene/paint-boulder.ts`),
 * wet where they stand in the water and thick with moss on the banks. Lit from the upper right, so
 * each is painted turned over and flipped. docs/systems/scenery.md › Waterfall › Painting › Boulders.
 */
import { PAINTED_ON, context2d, makeCanvas, pointInPolygon, type Pigment, type Quality } from '../../paint';
import type { Pt } from '../../render/viewport';
import type { BoulderForm } from '../../scene/boulder-forms';
import type { Rock } from '../../scene/geometry';
import { paintBoulder, type BoulderLook } from '../../scene/paint-boulder';
import { rockBox, type RockSprites, type Sprite } from '../../scene/sprites';
import { POOL, STREAM } from './geometry';

/** The cliff's volcanic stone, worn by the river: warm grey on the banks, near slate in the spray. */
const STONE: Record<'bank' | 'river', BoulderLook['stone']> = {
  bank: { paper: '#ebe6d8', body: '#b3ae9f', shade: '#767872', deep: '#3f4341', stain: '#a08a64', speck: '#f5f2e4' },
  river: { paper: '#dfe3da', body: '#929b96', shade: '#5c6866', deep: '#2f3a3a', stain: '#7f8260', speck: '#edf3ea' },
};
const MOSS: readonly Pigment[] = ['#3f543f', '#546b48', '#6e8550', '#8c9e5a', '#adb870'];

/** As seen: the light on the right, so faces darken toward the left. */
const FORMS: Readonly<Record<string, BoulderForm>> = {
  'rock-foot': {
    stone: 'schist',
    crown: [[-1, 0.92], [-0.7, 0.9], [-0.1, 0.99], [0.4, 0.87], [0.74, 0.96], [1, 0.8]],
    lip: [[-1, 0.3], [-0.42, 0.24], [0.1, 0.4], [0.6, 0.3], [1, 0.4]],
    arris: [[-0.4, -0.5], [0.3, 0.42]],
    tones: [0.95, 0.62, 0.3],
    splits: [[0.12, 0.02]],
    dip: 0.1,
    creep: [0.1, 0.1],
    cap: [-0.7, -0.2, 0.5],
    wet: [-1, 1],
  },
  'rock-foot-left': {
    stone: 'granite',
    crown: [[-1, 0.8], [-0.5, 0.96], [0.3, 0.92], [0.7, 1], [1, 0.9]],
    lip: [[-1, 0.4], [0, 0.42], [0.5, 0.24], [1, 0.34]],
    arris: [[-0.1, -0.24]],
    tones: [0.95, 0.5],
    splits: [],
    dip: 0,
    creep: [0.2, 0.05],
    wet: [-1, 1],
  },
  'rock-pool-left': {
    stone: 'schist',
    crown: [[-1, 0.86], [-0.74, 0.96], [-0.1, 0.92], [0.14, 0.98], [0.6, 0.84], [1, 0.84]],
    lip: [[-1, 0.3], [-0.5, 0.26], [0, 0.4], [0.56, 0.28], [1, 0.4]],
    arris: [[-0.46, -0.6], [0.16, 0.24], [0.66, 0.76]],
    tones: [0.92, 0.66, 0.44, 0.2],
    splits: [[-0.12, -0.02]],
    dip: -0.1,
    creep: [0.9, 0.2],
    cap: [-0.8, 0.02, 1],
    wet: [0.02, 1],
  },
  'rock-outflow': {
    stone: 'granite',
    crown: [[-1, 0.74], [-0.5, 1], [0.2, 0.92], [0.7, 0.98], [1, 0.7]],
    lip: [[-1, 0.26], [-0.4, 0.4], [0.24, 0.3], [0.7, 0.2], [1, 0.36]],
    arris: [[-0.3, -0.42], [0.46, 0.56]],
    tones: [0.9, 0.56, 0.24],
    splits: [[0.08, 0.2]],
    dip: 0.05,
    creep: [0.2, 0.7],
    cap: [0.1, 0.78, 0.6],
    wet: [-1, 0.42],
  },
  'rock-stream': {
    stone: 'schist',
    crown: [[-1, 0.84], [-0.5, 0.99], [0.1, 0.99], [0.62, 0.97], [1, 0.8]],
    lip: [[-1, 0.4], [-0.2, 0.26], [0.4, 0.42], [1, 0.36]],
    arris: [[-0.24, -0.34], [0.5, 0.62]],
    tones: [0.92, 0.55, 0.26],
    splits: [],
    dip: 0.14,
    creep: [0.05, 0.05],
    wet: [-1, 1],
  },
  'rock-stream-bank': {
    stone: 'granite',
    crown: [[-1, 0.8], [-0.62, 0.86], [-0.2, 0.97], [0.42, 0.9], [0.8, 0.97], [1, 0.84]],
    lip: [[-1, 0.34], [-0.3, 0.3], [0.2, 0.42], [0.7, 0.26], [1, 0.36]],
    arris: [[-0.36, -0.48], [0.4, 0.5]],
    tones: [0.94, 0.6, 0.28],
    splits: [[0.5, 0.4]],
    dip: 0,
    creep: [0.1, 0.85],
    cap: [-0.1, 0.74, 0.9],
    wet: [-1, -0.2],
  },
  'rock-trail': {
    stone: 'schist',
    crown: [[-1, 0.66], [-0.4, 1], [0.46, 0.9], [1, 0.7]],
    lip: [[-1, 0.36], [-0.1, 0.3], [0.5, 0.44], [1, 0.36]],
    arris: [[-0.06, -0.16]],
    tones: [0.84, 0.34],
    splits: [],
    dip: -0.12,
    creep: [0.9, 0.4],
    cap: [-0.7, 0.3, 1],
  },
  'rock-right': {
    stone: 'granite',
    crown: [[-1, 0.86], [-0.78, 0.78], [-0.44, 0.98], [-0.1, 0.9], [0.24, 0.93], [0.5, 0.76], [0.8, 0.88], [1, 0.8]],
    lip: [[-1, 0.3], [-0.5, 0.2], [-0.06, 0.34], [0.3, 0.2], [0.56, 0.3], [0.8, 0.22], [1, 0.4]],
    arris: [[-0.5, -0.62], [0.06, 0.16], [0.52, 0.6]],
    tones: [0.98, 0.7, 0.44, 0.16],
    splits: [[-0.12, -0.26], [0.5, 0.54]],
    dip: 0.05,
    creep: [0.95, 0.5],
    cap: [-0.86, 0.1, 1.1],
  },
  'rock-cliff-foot': {
    stone: 'schist',
    crown: [[-1, 0.72], [-0.5, 1], [0.16, 0.94], [0.6, 0.8], [1, 0.5]],
    lip: [[-1, 0.24], [-0.3, 0.36], [0.3, 0.26], [1, 0.4]],
    arris: [[-0.3, -0.4], [0.44, 0.58]],
    tones: [0.9, 0.6, 0.3],
    splits: [],
    dip: 0.08,
    creep: [0.8, 0.8],
    cap: [-0.5, 0.5, 1],
  },
};

const turned = (line: BoulderForm['crown']): BoulderForm['crown'] => line.map(([u, v]) => [-u, v] as const).reverse();

/** A stone's form turned over left to right: `paintBoulder` lights from the upper left. */
export function turnedForm(f: BoulderForm): BoulderForm {
  return {
    ...f,
    crown: turned(f.crown),
    lip: turned(f.lip),
    arris: f.arris.map(([a, b]) => [-a, -b] as const).reverse(),
    tones: f.tones.slice().reverse(),
    splits: f.splits.map(([a, b]) => [-a, -b] as const),
    dip: -f.dip,
    cap: f.cap && [-f.cap[1], -f.cap[0], f.cap[2]],
    creep: [f.creep[1], f.creep[0]],
    wet: f.wet && [-f.wet[1], -f.wet[0]],
  };
}

export const waterfallForm = (r: Rock): BoulderForm => FORMS[r.id]!;

function near(q: Pt, poly: readonly Pt[], d: number): boolean {
  return [0, d, -d].some((dx) => [0, d, -d].some((dy) => pointInPolygon({ x: q.x + dx, y: q.y + dy }, poly)));
}

/** Is this boulder in or at the edge of the pool or the stream (wet), or on a bank (mossy)? */
export function isWetRock(r: Rock): boolean {
  return near(r, POOL, 24) || near(r, STREAM, 24);
}

/** One waterfall boulder, a generator that pauses after each batch of marks (ADR 0226). */
export function* paintWaterfallRock(r: Rock, seed: number, scale: number, quality: Quality = 'normal'): Generator<void, Sprite, undefined> {
  const look: BoulderLook = { form: turnedForm(waterfallForm(r)), stone: STONE[isWetRock(r) ? 'river' : 'bank'], moss: MOSS, key: 'waterfall' };
  const s = yield* paintBoulder(r, seed, scale, quality, look);
  // its box is even about r.x, so the flipped picture fills the same box
  const canvas = makeCanvas(s.canvas.width, s.canvas.height);
  const ctx = context2d(canvas, PAINTED_ON);
  ctx.setTransform(-1, 0, 0, 1, canvas.width, 0);
  ctx.drawImage(s.canvas as CanvasImageSource, 0, 0);
  return { ...s, canvas };
}

export const WATERFALL_ROCKS: RockSprites = { box: rockBox, paint: paintWaterfallRock };
