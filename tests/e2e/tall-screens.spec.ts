import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';

/**
 * A phone's upright mount sees past the world's top, and pinched out past its foot (ADRs 0123, 0448): the sky and the ground run on there,
 * so no straight line shows where the painting ends (ADR 0432).
 */

type Look = { light: 'noon' | 'sunset' | 'night'; weather?: 'sun' | 'rain'; pose?: { zoom: number; x: number; y: number } };
/** Pinched out to the whole garden: the view that shows most above and below the world. */
const WHOLE = { zoom: 0.01, x: 800, y: 500 };
/** A line in the world, level (`y`) or upright (`x`), and the part of it that is looked at. */
type Line = { y: number; from: number; to: number } | { x: number; from: number; to: number };

/**
 * The step in the still frame across each line: how far the 4 device px on one side are from the 4 on the
 * other, less how they go on changing just beside. Each is the median over 40 parts of the line: a seam
 * crosses them all, a stone or a crown that ends there only a few. What is not on the canvas is an error.
 */
async function steps<K extends string>(page: Page, look: Look, lines: Record<K, Line>): Promise<Record<K, number>> {
  return page.evaluate(
    async ([look, lines]) => {
      const s = window.sprout!;
      s.unfreeze();
      s.camera.autoFocus(false);
      s.setWeather(look.weather ?? 'sun');
      s.setTime(look.light);
      if (look.pose) s.camera.glideTo(look.pose, { animate: false });
      else s.camera.overview({ animate: false });
      await s.camera.settle();
      s.settleAmbience();
      await s.scenePainted();
      await s.lightReady();
      await s.freeze();
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const ctx = c.getContext('2d')!;
      const { visible } = s.camera.state().view;
      const k = c.width / visible.w;
      const PARTS = 40;
      const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]!;
      const step = (line: Line) => {
        const level = 'y' in line;
        const at = level ? (line.y - visible.y) * k : (line.x - visible.x) * k;
        const [from, to] = [line.from, line.to].map((v) => (v - (level ? visible.x : visible.y)) * k) as [number, number];
        const size = Math.floor((to - from) / PARTS);
        /** the mean colour of each part, 4 px deep, `d` px past the line */
        const parts = (d: number) =>
          Array.from({ length: PARTS }, (_, i) => {
            const [u, v] = [Math.round(from) + i * size, Math.round(at + d)];
            const [x, y, w, h] = level ? [u, v, size, 4] : [v, u, 4, size];
            if (x < 0 || y < 0 || x + w > c.width || y + h > c.height) throw new Error(`${JSON.stringify(line)} is not on the canvas, which shows ${JSON.stringify(visible)}`);
            const { data } = ctx.getImageData(x, y, w, h);
            const sum = [0, 0, 0];
            for (let q = 0; q < data.length; q += 4) for (let j = 0; j < 3; j++) sum[j]! += data[q + j]!;
            return sum.map((t) => t / (w * h));
          });
        const far = (a: number[][], b: number[][]) => Math.max(...[0, 1, 2].map((j) => Math.abs(median(a.map((p, i) => p[j]! - b[i]![j]!)))));
        const [a, b, d, e] = [parts(-13), parts(-5), parts(1), parts(9)] as [number[][], number[][], number[][], number[][]];
        return far(b, d) - Math.min(far(a, b), far(d, e));
      };
      return Object.fromEntries(Object.entries(lines as Record<string, Line>).map(([id, line]) => [id, step(line)])) as Record<K, number>;
    },
    [look, lines] as [Look, Record<K, Line>],
  );
}

test.describe('tall phones: no line where the painting ends (ADR 0432)', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  for (const garden of ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const) {
    test(`${garden}: the sky and the ground run on past the world, by day and night`, async ({ page }) => {
      test.slow();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openDev(page);
      await page.evaluate(async (id) => {
        const s = window.sprout!;
        if (s.scenery().viewed !== id) await s.showScenery(id);
      }, garden);
      for (const light of ['noon', 'sunset', 'night'] as const) {
        // the mounted painting ends at the world's bottom at rest: only pinched out does it show both ends
        const got = await steps(page, { light, pose: WHOLE }, { top: { y: 0, from: 0, to: 1600 }, bottom: { y: 1000, from: 0, to: 1600 } });
        console.log(`${garden} ${light}: top ${got.top.toFixed(2)}, bottom ${got.bottom.toFixed(2)}`);
        expect.soft(got.top, `${light}: the top`).toBeLessThan(2);
        expect.soft(got.bottom, `${light}: the bottom`).toBeLessThan(2.5);
      }
    });
  }

  test('oasis: the tall palms stand whole above the world, and one painting serves every view (ADR 0434)', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDev(page);
    const got = await page.evaluate(async () => {
      const s = window.sprout!;
      if (s.scenery().viewed !== 'oasis') await s.showScenery('oasis');
      s.camera.autoFocus(false);
      s.setWeather('sun');
      s.setTime('noon');
      const at = async (y: number) => {
        s.camera.glideTo({ zoom: 1, x: 1300, y }, { animate: false });
        await s.camera.settle();
        await s.scenePainted();
      };
      await at(500);
      s.settleAmbience();
      await s.lightReady();
      const first = s.sceneStats();
      await s.freeze();
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const ctx = c.getContext('2d')!;
      const box = c.getBoundingClientRect();
      const k = c.width / box.width;
      /** mean grey of a world rect */
      const grey = (x: number, y: number, w: number, h: number) => {
        const a = s.camera.toClient({ x, y });
        const b = s.camera.toClient({ x: x + w, y: y + h });
        const { data } = ctx.getImageData(Math.round((a.x - box.left) * k), Math.round((a.y - box.top) * k), Math.round((b.x - a.x) * k), Math.round((b.y - a.y) * k));
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
        return sum / (data.length / 4);
      };
      // open sky left of the palms against the tallest crown's heart, just over the world's top and just under it
      const over = grey(960, -40, 50, 34) - grey(1410, -40, 70, 34);
      const under = grey(960, 6, 50, 34) - grey(1410, 6, 70, 34);
      s.unfreeze();
      for (const y of [700, 300, 700, 500]) await at(y);
      const last = s.sceneStats();
      return { over, under, top: first.lastView!.rect.y, paints: last.paints - first.paints, same: JSON.stringify(last.lastView) === JSON.stringify(first.lastView) };
    });
    console.log('palms against the sky:', JSON.stringify(got));
    expect(got.top).toBeLessThan(-100);
    expect(got.over).toBeGreaterThan(12);
    expect(got.under).toBeGreaterThan(12);
    expect(got).toMatchObject({ paints: 0, same: true });
  });
});

/** Show a still view, and mean its picture over blocks of a world rect: `rows × cols` colours, row by row. */
async function blocks(page: Page, look: Look, at: { x: number; y: number; w: number; h: number; cols: number; rows: number }): Promise<number[][][]> {
  return page.evaluate(
    async ([look, at]) => {
      const s = window.sprout!;
      s.unfreeze();
      s.camera.autoFocus(false);
      s.setWeather(look.weather ?? 'sun');
      s.setTime(look.light);
      if (look.pose) s.camera.glideTo(look.pose, { animate: false });
      else s.camera.overview({ animate: false });
      await s.camera.settle();
      s.settleAmbience();
      await s.scenePainted();
      await s.lightReady();
      await s.freeze();
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const { visible } = s.camera.state().view;
      const k = c.width / visible.w;
      const [x0, y0] = [Math.round((at.x - visible.x) * k), Math.round((at.y - visible.y) * k)];
      const [w, h] = [Math.round(at.w * k), Math.round(at.h * k)];
      if (x0 < 0 || y0 < 0 || x0 + w > c.width || y0 + h > c.height) throw new Error(`${JSON.stringify(at)} is not on the canvas, which shows ${JSON.stringify(visible)}`);
      const { data } = c.getContext('2d')!.getImageData(x0, y0, w, h);
      return Array.from({ length: at.rows }, (_, r) =>
        Array.from({ length: at.cols }, (_, q) => {
          const sum = [0, 0, 0];
          const [xa, xb] = [Math.floor((q * w) / at.cols), Math.floor(((q + 1) * w) / at.cols)];
          const [ya, yb] = [Math.floor((r * h) / at.rows), Math.floor(((r + 1) * h) / at.rows)];
          for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) for (let j = 0; j < 3; j++) sum[j]! += data[(y * w + x) * 4 + j]!;
          return sum.map((v) => v / Math.max(1, (xb - xa) * (yb - ya)));
        }),
      );
    },
    [look, at] as const,
  );
}

const grey = (c: number[]) => (c[0]! + c[1]! + c[2]!) / 3;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const spread = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));
/** What is left of a profile once its slow changes are gone. */
const quick = (v: number[], r: number) => v.map((x, i) => x - mean(v.slice(Math.max(0, i - r), i + r + 1)));
const alike = (a: number[], b: number[]) => {
  const [ma, mb] = [mean(a), mean(b)];
  return mean(a.map((x, i) => (x - ma) * (b[i]! - mb))) / (spread(a) * spread(b) || 1);
};

test.describe('an upright phone: the painting and the light run on like paint (devlog 291)', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDev(page);
  });

  test('the ground does not end in a level band', async ({ page }) => {
    // 80 to 105 units below the world a level band is gone everywhere, while tongues reach on in some of 22 columns
    const [px] = await blocks(page, { light: 'noon', pose: WHOLE }, { x: 120, y: 1080, w: 1360, h: 25, cols: 22, rows: 1 });
    const uneven = spread(px!.map((c) => c[2]!));
    console.log(`uneven ${uneven.toFixed(2)}`);
    expect(uneven).toBeGreaterThan(4);
  });

  test('the night’s light leaves no upright streaks past the painting', async ({ page }) => {
    const [px] = await blocks(page, { light: 'night', pose: WHOLE }, { x: 0, y: -440, w: 1600, h: 100, cols: 180, rows: 1 });
    const streaks = spread(quick(px!.map(grey), 6));
    console.log(`streaks ${streaks.toFixed(2)}`);
    expect(streaks).toBeLessThan(0.8);
  });

  test('the sky is not mirrored above its plate', async ({ page }) => {
    for (const light of ['noon', 'night'] as const) {
      // 64 units either side of the plate's top (240 above the world), in rows of 16
      const px = await blocks(page, { light, pose: WHOLE }, { x: 0, y: -304, w: 1600, h: 128, cols: 80, rows: 8 });
      const got = mean([0, 1, 2].map((i) => alike(quick(px[i]!.map(grey), 6), quick(px[7 - i]!.map(grey), 6))));
      console.log(`mirrored, ${light}: ${got.toFixed(2)}`);
      expect.soft(got, light).toBeLessThan(0.6);
    }
  });

  test('no pale line along the world’s bottom in close views', async ({ page }) => {
    const lines: number[] = [];
    for (const [zoom, x, y] of [[3.1, 560, 905], [3.73, 671, 927], [4.36, 782, 949]] as const) {
      const px = await blocks(page, { light: 'noon', pose: { zoom, x, y } }, { x: x - 90, y: 990, w: 180, h: 20, cols: 1, rows: 40 });
      const v = px.map((r) => r[0]![2]!);
      // how much paler a row or two are than the rows on both sides of them
      const paler = v.slice(3, -3).map((_, i) => Math.max(v[i + 3]! - Math.max(v[i + 1]!, v[i + 5]!), 0));
      lines.push(Math.max(...paler));
    }
    console.log(`lines ${lines.map((l) => l.toFixed(2)).join(' ')}`);
    expect(Math.max(...lines)).toBeLessThan(1.5);
  });
});

test.describe('a phone pinched out to the whole garden', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

  test('the light and the rain cover all it shows, not only the resting view', async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDev(page);
    const rest = await page.evaluate(async () => {
      const s = window.sprout!;
      s.camera.autoFocus(false);
      s.camera.overview({ animate: false });
      await s.camera.settle();
      return s.camera.state().view.visible;
    });
    // the edges of the resting view: its top, its bottom and its left side
    const [right, bottom] = [rest.x + rest.w, rest.y + rest.h];
    const edges = { top: { y: rest.y, from: rest.x, to: right }, bottom: { y: bottom, from: rest.x, to: right }, left: { x: rest.x, from: rest.y, to: bottom } };
    for (const [light, weather] of [['night', 'sun'], ['sunset', 'sun'], ['noon', 'rain']] as const) {
      const got = await steps(page, { light, weather, pose: WHOLE }, edges);
      console.log(`${light} ${weather}: ${JSON.stringify(got)}`);
      expect(await page.evaluate(() => window.sprout!.camera.state().view.visible.w)).toBeGreaterThan(rest.w + 300);
      for (const at of ['top', 'bottom', 'left'] as const) expect.soft(got[at], `${light}, ${weather}: ${at}`).toBeLessThan(3);
    }
  });
});
