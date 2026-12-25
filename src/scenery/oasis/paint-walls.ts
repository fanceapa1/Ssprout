/**
 * The oasis's pisé terrace walls (AO1): earth rammed in lifts between boards, each lift its own
 * batch, the level joints and rows of putlog holes the boards left, a coping worn by rain, a
 * rubble footing dark with damp, and the shade the wall casts below. Each wall dries as four
 * layers. docs/systems/scenery.md › Oasis › Land.
 */
import type { Rng } from '../../core/rng';
import { blob, bounds, createSimplex2D, jitter, lighten, mix, padRect, type Painter, type Pigment } from '../../paint';
import { holdParts } from '../../paint/cut';
import type { Pt } from '../../render/viewport';
import type { Strokes } from '../../scene/paint-land';
import { broken, DRY, fillUnder, LAND, layMarks, patch, rough, strip, tick, type Mark } from './paint-kit';
import { SEGUIA_FALLS, WALLS, type Wall } from './layout';
import { EARTH } from './paint-rocks';
import { copingLine } from './shapes';

const JOINT: Pigment = mix(LAND.piseDamp, EARTH.dark, 0.35);
/** Dry pisé is a rosy buff, greyer than the bluff it was dug from, so the walls sit behind the plots. */
const BUFF = { lit: '#e6be94', body: '#d09c76', deep: '#a97a60' } as const satisfies Record<string, Pigment>;
const RUBBLE: readonly Pigment[] = ['#c4ab90', '#b0988a', '#a09288', '#cdb594', '#b48c74'];

/** The worn face of a wall: its top line dipping where rain has cut the coping, and its height. */
function wornFace(w: Wall, i: number, rng: Rng): { top: Pt[]; h: (k: number) => number } {
  const noise = createSimplex2D(rng.fork('crumble'));
  const top = copingLine(w, i === 0 ? [44, 0] : [0, 18]).map((q) => ({ x: q.x, y: q.y + Math.max(0, noise(q.x / 34, i) * 2.2 + noise(q.x / 9, i + 7) * 0.9) }));
  // where a wall stops in the open its end has crumbled down: the upper one by the beds, the grove's by the bluff
  const n = top.length - 1;
  const drop = top.map((_, k) => (i === 1 && n - k < 5 ? (5 - n + k) ** 1.6 * 1.1 : i === 0 && k < 4 ? (4 - k) ** 1.7 * 1.5 : 0));
  drop.forEach((d, k) => (top[k]!.y += d));
  return { top, h: (k) => w.h * (1 + 0.05 * noise(top[k]!.x / 80, 5 + i)) - drop[k]! };
}

/** The pisé walls, back to front. */
export function* paintWalls(p: Painter, rng: Rng): Strokes {
  for (const [i, w] of WALLS.entries()) {
    const r = rng.fork(`wall-${i}`);
    const { top, h } = wornFace(w, i, r);
    const n = top.length - 1;
    /** the point `t` of the way down the face under sample `k` */
    const at = (k: number, t: number): Pt => ({ x: top[k]!.x, y: top[k]!.y + h(k) * t });
    const row = (t0: (k: number) => number, t1: (k: number) => number, a = 0, b = n): Pt[] => {
      const out: Pt[] = [];
      for (let k = a; k <= b; k++) out.push(at(k, t0(k)));
      for (let k = b; k >= a; k--) out.push(at(k, t1(k)));
      return out;
    };
    const face = row(() => 0, () => 1);
    const area = padRect(bounds(face), 10);

    // the shade on the ground below, deepest at the foot and slipping left, away from the light
    const under = top.map((_, k) => at(k, 0.94));
    yield* p.parts.glaze([...under, ...under.slice().reverse().map((q) => ({ x: q.x - 5, y: q.y + 8 + w.h * 0.3 }))], mix(EARTH.shade, LAND.soilDamp, 0.5), { rng: r, opacity: 0.4, deform: 0.12, spread: 0.2, edge: 0.03, granulation: 0.25, fade: { angle: Math.PI / 2, start: 0.2, amount: 1, ragged: 0.5 } });

    // the earth itself: lifts rammed at different times, in panels a board long
    fillUnder(p, face, '#f3e0c6');
    const joints = w.h > 30 ? [0.42, 0.8] : [0.55, 0.82];
    const wave = createSimplex2D(r.fork('joints'));
    const joint = (j: number) => (k: number) => joints[j]! + wave(top[k]!.x / 60, j * 5) * 0.014;
    const body: Mark[] = [{ poly: face, pigment: mix(BUFF.body, BUFF.lit, 0.3), alpha: 0.6 }];
    const levels = [() => 0, joint(0), joint(1)];
    const boards: { k: number; l: number }[] = [];
    for (let l = 0; l < 2; l++) {
      for (let k = r.int(-8, 0); k < n; ) {
        const len = r.int(11, 19);
        const [a, b] = [Math.max(0, k), Math.min(n, k + len)];
        const tone = l === 0 ? mix(BUFF.body, BUFF.lit, r.range(0.1, 0.8)) : mix(BUFF.body, BUFF.deep, r.range(0.25, 0.9));
        if (b > a) body.push({ poly: row(levels[l]!, levels[l + 1]!, a, b), pigment: jitter(tone, r, 0.03), alpha: r.range(0.3, 0.55) });
        if (b < n) boards.push({ k: b, l });
        k += len;
      }
    }
    for (let c = Math.round(n / 9); c > 0; c--) {
      const q = at(r.int(1, n - 1), r.range(0.15, 0.7));
      body.push(...patch(q.x, q.y, r.range(16, 44), r.range(4, 9), r.chance(0.5) ? BUFF.deep : mix(BUFF.lit, LAND.rose, 0.4), r.range(0.3, 0.6), r));
    }
    // rain has run down from the coping and washed darker earth out of it; damp climbs from the foot
    for (let c = Math.round(n / 5); c > 0; c--) {
      const k = r.int(2, n - 2);
      const len = r.range(0.25, 0.75);
      body.push({ poly: strip([at(k, 0.03), at(k, len * 0.5), { x: at(k, len).x + r.range(-1.5, 1.5), y: at(k, len).y }], (q) => r.range(3, 7) * (1 - q * 0.3), r), pigment: mix(BUFF.deep, LAND.piseDamp, r.range(0, 0.5)), alpha: r.range(0.14, 0.34) });
    }
    body.push({ poly: rough(row((k) => 0.7 + wave(top[k]!.x / 26, 31) * 0.1, () => 1), r, 1), pigment: LAND.piseDamp, alpha: 0.28 });
    body.push({ poly: rough(row((k) => 0.5 + wave(top[k]!.x / 40, 51) * 0.12, () => 1), r, 1.6), pigment: BUFF.deep, alpha: 0.24 });
    // the footing: river stones set in the damp earth, uneven, some lost under it
    const stones: Pt[][] = [];
    for (let x = top[0]!.x + r.range(0, 8); x < top[n]!.x; ) {
      const sw = r.chance(0.2) ? r.range(15, 22) : r.range(5, 13);
      const k = Math.min(n, Math.max(0, Math.round((x + sw / 2 - top[0]!.x) / 6)));
      const sh = r.range(0.12, 0.26) * w.h;
      const q = at(k, 1);
      if (!r.chance(0.13)) stones.push(blob(x + sw / 2, q.y - sh * 0.5 + r.range(-0.6, 1.2), sw * 0.5, sh * 0.62, r, { points: 14, irregularity: 0.16 }));
      x += sw + r.range(0.2, 1.4);
    }
    for (const st of stones) body.push({ poly: st, pigment: JOINT, alpha: 0.85, lift: true }, { poly: st, pigment: jitter(r.pick(RUBBLE), r, 0.04), alpha: r.range(0.42, 0.66) });
    const lay = yield* holdParts(p.ctx, [rough(row(() => -0.02, () => 1.06), r, 0.8, 6)]);
    yield* layMarks(p, area, body, DRY.body);
    yield* lay();

    // what is cut into it: joints, putlog holes, board ends, cracks, the dark between the stones
    const dark: Mark[] = [];
    const lit: Mark[] = [];
    for (let j = 0; j < 2; j++) {
      const l = top.map((_, k) => at(k, joint(j)(k)));
      for (const seg of broken(l, 3, 14, 3, r)) dark.push({ poly: strip(seg, () => (j ? 1.3 : 1.8), r), pigment: JOINT, alpha: r.range(0.35, 0.7) });
      for (const seg of broken(l.map((q) => ({ x: q.x, y: q.y + 1.7 })), 2, 7, 4, r)) lit.push({ poly: strip(seg, () => 1.2, r), pigment: lighten(BUFF.lit, 0.2), alpha: r.range(0.3, 0.6) });
    }
    const falls = SEGUIA_FALLS.map((f) => f.top.x);
    for (let l = 0; l < 2; l++) {
      for (let x = top[0]!.x + r.range(8, 24); x < top[n]!.x - 6; x += r.range(27, 40)) {
        const k = Math.round((x - top[0]!.x) / 6);
        if (k >= n || r.chance(l ? 0.5 : 0.2) || falls.some((f) => Math.abs(f - x) < 16)) continue;
        const q = at(k, levels[l + 1]!(k) - 0.1);
        const [hw, hh] = [r.range(1.2, 1.8), r.range(1.3, 1.9)];
        const blocked = r.chance(0.25);
        dark.push({ poly: rough([{ x: q.x - hw, y: q.y - hh }, { x: q.x + hw, y: q.y - hh }, { x: q.x + hw, y: q.y + hh }, { x: q.x - hw, y: q.y + hh }], r, 0.4, 1.5), pigment: EARTH.dark, alpha: blocked ? 0.4 : r.range(0.8, 1) });
        if (!blocked) lit.push({ poly: strip([{ x: q.x - hw, y: q.y + hh + 0.5 }, { x: q.x, y: q.y + hh + 0.7 }, { x: q.x + hw, y: q.y + hh + 0.4 }], () => 1, r), pigment: BUFF.lit, alpha: 0.7 });
        // a hole weeps when it rains
        if (r.chance(0.35)) dark.push({ poly: tick({ x: q.x, y: q.y + hh }, { x: q.x + r.range(-1, 1), y: q.y + hh + r.range(4, 9) }, 1.8), pigment: LAND.piseDamp, alpha: 0.35 });
      }
    }
    for (const b of boards) if (r.chance(0.4)) dark.push({ poly: strip([at(b.k, levels[b.l]!(b.k) + 0.04), at(b.k, (levels[b.l]!(b.k) + levels[b.l + 1]!(b.k)) / 2), at(b.k, levels[b.l + 1]!(b.k))], () => 0.8, r), pigment: JOINT, alpha: r.range(0.15, 0.35) });
    for (let c = Math.round(n / 38); c > 0; c--) {
      const k = r.int(4, n - 4);
      const crack = [0, 0.16, 0.3, r.range(0.45, 0.7)].map((t) => ({ x: at(k, t).x + r.range(-3, 3), y: at(k, t).y }));
      dark.push({ poly: strip(crack, (q) => 1.4 - q * 0.3, r), pigment: JOINT, alpha: 0.45 });
    }
    for (const st of stones) {
      const b = bounds(st);
      dark.push({ poly: [{ x: b.x - 0.6, y: b.y + b.h * 0.55 }, { x: b.x + b.w * 0.4, y: b.y + b.h * 0.92 }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x + b.w * 0.4, y: b.y + b.h + 1.2 }, { x: b.x - 0.8, y: b.y + b.h }], pigment: JOINT, alpha: 0.6 });
      lit.push({ poly: blob(b.x + b.w * 0.58, b.y + b.h * 0.26, b.w * 0.28, b.h * 0.13, r, { points: 7, irregularity: 0.3 }), pigment: LAND.sandLight, alpha: r.range(0.4, 0.7) });
    }
    for (const seg of broken(top.map((_, k) => at(k, 1.01)), 3, 10, 1, r)) dark.push({ poly: strip(seg, () => 2, r), pigment: mix(EARTH.dark, LAND.soilDark, 0.5), alpha: 0.5 });

    // the coping: a rounded lip in full light over its own shade, gone where the rain has cut it
    for (const seg of broken(top.map((q) => ({ x: q.x, y: q.y + 5.6 })), 3, 10, 1, r)) dark.push({ poly: strip(seg, () => r.range(2, 3.4), r), pigment: BUFF.deep, alpha: r.range(0.3, 0.6) });
    for (const seg of broken(top.map((q) => ({ x: q.x, y: q.y + 1.5 })), 3, 12, 1, r)) lit.push({ poly: strip(seg, () => r.range(3.4, 5), r), pigment: jitter(mix(lighten(LAND.piseLit, 0.35), LAND.sandLight, 0.4), r, 0.02), alpha: r.range(0.6, 0.92) });
    for (let c = Math.round(n / 9); c > 0; c--) {
      const q = at(r.int(2, n - 2), 1);
      const s = r.range(1.4, 3.4);
      dark.push({ poly: blob(q.x - s * 0.4, q.y + 3 + s * 0.3, s * 1.2, s * 0.6, r, { points: 7, irregularity: 0.4 }), pigment: JOINT, alpha: 0.5 });
      lit.push({ poly: blob(q.x, q.y + 2.6, s, s * 0.55, r, { points: 7, irregularity: 0.35 }), pigment: jitter(BUFF.body, r, 0.03), alpha: 0.9 });
    }
    yield* layMarks(p, area, dark, DRY.dark);
    yield* layMarks(p, area, lit, DRY.lit);
  }
}
