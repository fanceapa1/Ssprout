import { createRng, type Rng } from '../core/rng';

/**
 * The paper and the marks on it (docs/systems/ui.md › Paper, ADR 0447): seeded shapes as SVG.
 * `scripts/paper.ts` writes PAPER_ART to theme/paper/, where the theme's stylesheets use it, so the
 * page itself draws nothing. Only the painting's edge is made at run time: it follows the window.
 */
const f = (n: number): string => String(Math.round(n * 100) / 100);
const g = (n: number): string => String(Math.round(n * 10) / 10);
const svg = (box: string, body: string, attrs = ''): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box}"${attrs}>${body}</svg>\n`;
const STRETCH = ' preserveAspectRatio="none"';

/** A wandering line that ends where it starts, so its tile repeats without a seam. */
function wander(rng: Rng, period: number, amp: number, waves: readonly number[]): (t: number) => number {
  const parts = waves.map((k) => ({ k: Math.max(1, Math.round(k + rng.range(-k / 5, k / 5))), p: rng.range(0, 6.283), a: rng.range(0.6, 1) }));
  const sum = parts.reduce((s, x) => s + x.a, 0);
  return (t) => (amp / sum) * parts.reduce((s, x) => s + x.a * Math.sin((t / period) * 6.28318 * x.k + x.p), 0);
}

export const FIBRE_TILE = 512;
export type PaperTone = 'day' | 'night';
/** Colour and the strongest opacity of each kind of fibre; ink.test.ts reads text against them. */
export const FIBRES: Record<PaperTone, Record<'pale' | 'dark' | 'fleck', readonly [colour: string, opacity: number]>> = {
  day: { pale: ['#fffaf0', 0.4], dark: ['#7a5f3a', 0.15], fleck: ['#6b4a2a', 0.26] },
  night: { pale: ['#6f7f9c', 0.13], dark: ['#0c111c', 0.12], fleck: ['#93a0b8', 0.15] },
};

/** The long fibres of the sheet, on nothing: the paper's colour lies under them and may cross-fade. */
function fibres(tone: PaperTone): string {
  const rng = createRng('washi-fibres');
  const T = FIBRE_TILE;
  const strokes = (count: number, long: readonly [number, number], bend: number): string => {
    let d = '';
    for (let i = 0; i < count; i++) {
      const [x, y, a, b, l] = [rng.range(0, T), rng.range(0, T), rng.range(0, 6.28), rng.range(-bend, bend), rng.range(long[0], long[1])];
      const q = [Math.cos(a + b) * l * 0.5, Math.sin(a + b) * l * 0.5, Math.cos(a) * l, Math.sin(a) * l];
      for (const dx of [-T, 0, T]) {
        for (const dy of [-T, 0, T]) {
          const [cx, cy] = [x + dx, y + dy];
          if (Math.max(cx, cx + q[2]!) < -l / 2 || Math.min(cx, cx + q[2]!) > T + l / 2 || Math.max(cy, cy + q[3]!) < -l / 2 || Math.min(cy, cy + q[3]!) > T + l / 2) continue;
          d += `M${g(cx)} ${g(cy)}q${q.map(g).join(' ')}`;
        }
      }
    }
    return d;
  };
  const lay = (kind: 'pale' | 'dark' | 'fleck', count: number, long: readonly [number, number], bend: number, widths: readonly number[]): string =>
    widths.map((w, i) => `<path d="${strokes(Math.round(count / widths.length), long, bend)}" stroke="${FIBRES[tone][kind][0]}" stroke-width="${w}" opacity="${f(FIBRES[tone][kind][1] * (1 - 0.28 * i))}"/>`).join('');
  const body = lay('pale', 170, [24, 104], 0.5, [0.6, 0.9, 1.3]) + lay('dark', 72, [14, 56], 0.5, [0.4, 0.6]) + lay('fleck', 14, [2, 6], 0.4, [0.9]);
  return svg(`${T} ${T}`, `<g fill="none" stroke-linecap="round">${body}</g>`, ` width="${T}" height="${T}"`);
}

const DECKLE = 480;
/** A torn edge: the sheet, and a thinner feather of fibres past it. Along the top or down the left; `turned`: the opposite side. */
function deckle(up: boolean, turned = false): string {
  const deep = 14;
  const rng = createRng(up ? 'deckle-up' : 'deckle-side');
  const edge = (at: number, amp: number, waves: number[], step: number): string => {
    const w = wander(rng, DECKLE, amp, waves);
    let d = '';
    for (let t = 0; t <= DECKLE; t += step) d += `${d ? 'L' : 'M'}${up ? `${t} ${g(at + w(t))}` : `${g(at + w(t))} ${t}`}`;
    return `${d}${up ? `L${DECKLE} ${deep}L0 ${deep}Z` : `L${deep} ${DECKLE}L${deep} 0Z`}`;
  };
  let hairs = '';
  for (let i = 0; i < 44; i++) {
    const t = rng.range(6, DECKLE - 6);
    const [a, b] = [rng.range(1.5, 4), t + rng.range(-4, 4)];
    hairs += up ? `M${g(t)} 8L${g(b)} ${g(a)}` : `M8 ${g(t)}L${g(a)} ${g(b)}`;
  }
  const [w, h] = up ? [DECKLE, deep] : [deep, DECKLE];
  const turn = !turned ? '' : up ? ` transform="matrix(1 0 0 -1 0 ${deep})"` : ` transform="matrix(-1 0 0 1 ${deep} 0)"`;
  return svg(
    `${w} ${h}`,
    `<g${turn}><path d="${edge(4.6, 1.8, [5, 12, 31, 60], 5)}" opacity=".5"/><path d="${edge(7.2, 2, [4, 10, 24, 48, 85], 3)}"/><path d="${hairs}" stroke="#000" stroke-width=".5" opacity=".4"/></g>`,
    ` width="${w}" height="${h}"`,
  );
}

/** What the lifted edge of a sheet lets fall on the page: a soft line beside the deckle. */
function shade(up: boolean): string {
  const [w, h] = up ? [8, 20] : [20, 8];
  const to = up ? 'x1="0" y1="0" x2="0" y2="1"' : 'x1="0" y1="0" x2="1" y2="0"';
  const stops = [[0, 0], [0.45, 0.05], [0.75, 0.16], [1, 0.3]].map(([o, a]) => `<stop offset="${o}" stop-color="#2c1c08" stop-opacity="${a}"/>`).join('');
  return svg(`${w} ${h}`, `<linearGradient id="g" ${to}>${stops}</linearGradient><rect width="${w}" height="${h}" fill="url(#g)"/>`, ` width="${w}" height="${h}"`);
}

/** One turn of a loaded brush: thick where it lands, dry where it lifts. */
function ring(): string {
  const rng = createRng('ring-a');
  const [wo, wi] = [wander(rng, 1, 0.8, [2, 5, 11]), wander(rng, 1, 0.9, [3, 7, 17])];
  const out: string[] = [];
  const back: string[] = [];
  const n = 90;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = -1.9 + t * 6.05;
    const w = 0.5 + 3.4 * Math.min(1, t * 9) * (1 - t) ** 0.55;
    const r = 45.5 - t * 1.6;
    const at = (q: number): string => `${f(50 + Math.cos(a) * q)} ${f(50 + Math.sin(a) * q)}`;
    out.push(at(r + wo(t) * 0.7));
    back.unshift(at(r - w + wi(t) * 0.7));
  }
  return svg('100 100', `<path d="M${out.join('L')}L${back.join('L')}Z"/>`, STRETCH);
}

/** A line drawn with a brush along a ruler. */
function rule(colour: string): string {
  const rng = createRng('rule');
  const [a, b] = [wander(rng, 400, 0.35, [3, 9, 31]), wander(rng, 400, 0.4, [4, 13, 27])];
  let top = '';
  let low = '';
  for (let t = 0; t <= 400; t += 5) {
    top += `${t ? 'L' : 'M'}${t} ${f(1.2 + a(t))}`;
    low = `L${t} ${f(2.6 + b(t))}${low}`;
  }
  return svg('400 4', `<path d="${top}${low}Z" fill="${colour}"/>`, STRETCH);
}

/** The cut of a seal: straight sides that a knife made by hand. */
function sealCut(w: number, h: number): string {
  const rng = createRng('seal');
  const amp = 0.55;
  const step = 3;
  const [t, r, b, l] = [w, h, w, h].map((n) => wander(rng, n, amp, [2, 4, 9].map((k) => (k * n) / 100))) as [Wander, Wander, Wander, Wander];
  const p: string[] = [];
  for (let i = step; i < w; i += step) p.push(`${g(i)} ${f(1 + t(i))}`);
  for (let i = step; i < h; i += step) p.push(`${f(w - 1 + r(i))} ${g(i)}`);
  for (let i = w - step; i > 0; i -= step) p.push(`${g(i)} ${f(h - 1 + b(i))}`);
  for (let i = h - step; i > 0; i -= step) p.push(`${f(1 + l(i))} ${g(i)}`);
  return svg(`${w} ${h}`, `<path d="M${p.join('L')}Z"/>`, STRETCH);
}
type Wander = (t: number) => number;

/** Where the paste did not reach: a few points of bare paper in the print. */
function sealPrint(): string {
  const rng = createRng('seal-print');
  const T = 160;
  const spots = [0.7, 1.1, 1.7]
    .map((w, i) => {
      let d = '';
      for (let n = 0; n < 26 - i * 8; n++) d += `M${g(rng.range(3, T - 3))} ${g(rng.range(3, T - 3))}h0`;
      return `<path d="${d}" stroke-width="${w}" opacity="${f(0.65 - i * 0.12)}"/>`;
    })
    .join('');
  return svg(
    `${T} ${T}`,
    `<mask id="m"><rect width="${T}" height="${T}" fill="#fff"/><g stroke="#000" stroke-linecap="round">${spots}</g></mask><rect width="${T}" height="${T}" mask="url(#m)"/>`,
    ` width="${T}" height="${T}"`,
  );
}

/** Every file of theme/paper/ but grain.png (scripts/paper.ts; paper.test.ts keeps the two the same). */
export const PAPER_ART: Record<string, () => string> = {
  'fibres-day.svg': () => fibres('day'),
  'fibres-night.svg': () => fibres('night'),
  'deckle-up.svg': () => deckle(true),
  'deckle-side.svg': () => deckle(false),
  'deckle-down.svg': () => deckle(true, true),
  'deckle-end.svg': () => deckle(false, true),
  'shade-up.svg': () => shade(true),
  'shade-side.svg': () => shade(false),
  'ring.svg': () => ring(),
  'rule-day.svg': () => rule('#26221c'),
  'rule-night.svg': () => rule('#ece5d3'),
  'seal.svg': () => sealCut(100, 100),
  'seal-wide.svg': () => sealCut(190, 48),
  'seal-print.svg': () => sealPrint(),
};

/** The grain's levels (black or white, opacity of 255) and which of them each texel takes. */
export const GRAIN_TILE = 160;
export const GRAIN_LEVELS: ReadonlyArray<readonly [shade: 0 | 255, alpha: number]> = [[0, 0], [0, 7], [0, 13], [255, 26]];
export function grain(): Uint8Array {
  const rng = createRng('washi-grain');
  return Uint8Array.from({ length: GRAIN_TILE * GRAIN_TILE }, () => {
    const v = rng.next();
    return v < 0.42 ? 0 : v < 0.72 ? 1 : v < 0.84 ? 2 : 3;
  });
}

/** A dab of wash in a 100 × 100 box: the ground of an avatar. */
export function dabPath(seed: string): string {
  const w = wander(createRng(seed), 1, 2.6, [2, 3, 5, 9]);
  const p = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * 6.28318;
    const r = 46 + w(i / 48);
    return `${g(50 + Math.cos(a) * r)} ${g(50 + Math.sin(a) * r)}`;
  });
  return `M${p.join('L')}Z`;
}
