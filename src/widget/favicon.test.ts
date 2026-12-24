import { describe, expect, it } from 'vitest';
import { drawFavicon, FAVICON_RENDER_PX, FAVICON_STEPS, faviconKey, faviconModel, type FaviconModel } from './favicon';
import { rasterContext, recordingContext, type Rgb } from './test-helpers';

const at = (progress: number) => ({ progress });

describe('faviconModel', () => {
  it('one model per state; what runs wins, then a finished session, then a due one', () => {
    expect(faviconModel({ phase: 'focus', timeline: at(0), done: true, due: true })).toEqual({ kind: 'focus', step: 0 });
    expect(faviconModel({ phase: 'break', timeline: at(0.25) })).toEqual({ kind: 'break' });
    expect(faviconModel({ phase: 'paused', timeline: at(0.25) })).toEqual({ kind: 'paused' });
    expect(faviconModel({ phase: 'idle', timeline: null, done: true, due: true })).toEqual({ kind: 'done' });
    expect(faviconModel({ phase: 'idle', timeline: null, due: true })).toEqual({ kind: 'due' });
    expect(faviconModel({ phase: 'idle', timeline: null })).toEqual({ kind: 'idle' });
  });

  it('the clock moves in steps: a change inside one step keeps the key', () => {
    expect(faviconModel({ phase: 'focus', timeline: at(0.5) })).toEqual({ kind: 'focus', step: FAVICON_STEPS / 2 });
    const key = (p: number) => faviconKey(faviconModel({ phase: 'focus', timeline: at(p) }));
    expect(key(0.3)).toBe(key(0.3 + 0.25 / FAVICON_STEPS));
    expect(key(0.3)).not.toBe(key(0.3 + 1 / FAVICON_STEPS));
  });

  it('clamps nonsense progress', () => {
    expect(faviconModel({ phase: 'focus', timeline: at(7) })).toMatchObject({ step: FAVICON_STEPS });
    for (const t of [at(-1), at(Number.NaN), null]) expect(faviconModel({ phase: 'focus', timeline: t })).toMatchObject({ step: 0 });
  });
});

const STRIPS = { light: '#dee1e6', dark: '#35363a' } as const;
const lum = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;

/** The icon in greys, as a tab strip shows it. */
function greys(m: FaviconModel, size: number, strip: string): number[] {
  const ctx = rasterContext(size, size, strip);
  drawFavicon(ctx, m, size);
  return Array.from({ length: size * size }, (_, i) => lum(ctx.pixel(i % size, Math.floor(i / size))));
}

const ICONS: Record<string, FaviconModel> = {
  'focus at the start': { kind: 'focus', step: 0 },
  'focus half way': { kind: 'focus', step: FAVICON_STEPS / 2 },
  'focus at the end': { kind: 'focus', step: FAVICON_STEPS },
  break: { kind: 'break' },
  paused: { kind: 'paused' },
  done: { kind: 'done' },
  due: { kind: 'due' },
  idle: { kind: 'idle' },
};

describe('drawFavicon', () => {
  const names = Object.keys(ICONS);
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b] as const));

  for (const [strip, bg] of Object.entries(STRIPS)) {
    it.each(pairs)(`16 px in grey on a ${strip} strip: %s and %s look different`, (a, b) => {
      const x = greys(ICONS[a]!, 16, bg);
      const y = greys(ICONS[b]!, 16, bg);
      // a pixel that differs by a clear step of grey; 14 of them are a shape of about 4 x 4
      expect(x.filter((v, i) => Math.abs(v - y[i]!) > 60).length).toBeGreaterThanOrEqual(14);
    });

    it.each(names)(`16 px on a ${strip} strip: %s stands out from the tab`, (name) => {
      const ground = lum(rasterContext(1, 1, bg).pixel(0, 0));
      expect(greys(ICONS[name]!, 16, bg).filter((v) => Math.abs(v - ground) > 60).length).toBeGreaterThanOrEqual(24);
    });
  }

  it('a dark strip gets a white rim, two pixels of the 32', () => {
    const ctx = rasterContext(32, 32, STRIPS.dark);
    drawFavicon(ctx, { kind: 'break' }, 32);
    expect(ctx.pixel(16, 1)).toEqual([255, 255, 255]);
    expect(ctx.pixel(16, 3)).toEqual([28, 95, 115]);
  });

  it('the clock fills from twelve, clockwise', () => {
    const ctx = rasterContext(32, 32, STRIPS.light);
    drawFavicon(ctx, { kind: 'focus', step: FAVICON_STEPS / 4 }, 32);
    expect(ctx.pixel(22, 10)).toEqual([46, 97, 67]);
    for (const [x, y] of [[22, 22], [10, 22], [10, 10]] as const) expect(ctx.pixel(x, y)).toEqual([130, 171, 131]);
  });

  it('is deterministic, and a tab gets 64 px', () => {
    const [a, b] = [recordingContext(), recordingContext()];
    drawFavicon(a, { kind: 'done' });
    drawFavicon(b, { kind: 'done' });
    expect(a.fills).toEqual(b.fills);
    expect(FAVICON_RENDER_PX).toBe(64);
  });
});
