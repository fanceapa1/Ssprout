import { expect, openDev, test } from './fixtures';
import type { PictureFitOptions } from '../../src/dev/ui-debug';
import { calmUiMotion } from './ui-helpers';

/**
 * Every plant of every garden is whole in its picture (ADR 0445): no painted pixel near the frame's
 * edge, in the middle, at a size that can be read. Real species, painted by the real painters, at the
 * sizes and growths the app shows them.
 */
const GARDENS = ['japanese-garden', 'waterfall', 'oasis', 'coast'] as const;

const PICTURES: Array<{ name: string; o: Omit<PictureFitOptions, 'speciesId' | 'seed'> & { seed: number | null }; grown: boolean }> = [
  { name: 'choice card and placement', o: { width: 264, height: 232, seed: null }, grown: true },
  { name: 'the chosen plant on the start panel', o: { width: 256, height: 288, seed: null }, grown: true },
  { name: 'progress and calendar', o: { width: 88, height: 88, seed: 23 }, grown: true },
  { name: 'floating timer', o: { width: 184, height: 300, seed: 5, growth: 0.52 }, grown: false },
  { name: 'sessions, just planted', o: { width: 88, height: 88, seed: 5, growth: 0.12, framing: 'growth' }, grown: false },
  { name: 'sessions, half grown', o: { width: 88, height: 88, seed: 5, growth: 0.52, framing: 'growth' }, grown: false },
  { name: 'pressed flowers', o: { width: 264, height: 300, seed: 9, pressed: true }, grown: true },
];

test.describe('plant pictures', () => {
  for (const { name, o, grown } of PICTURES) {
    test(`${name}: every species is whole`, async ({ page }) => {
      test.setTimeout(240_000);
      await openDev(page);
      const fits = await page.evaluate(
        async ({ gardens, o }) => {
          const s = window.sprout!;
          const out: Array<{ id: string; fit: number[] | null }> = [];
          for (const id of new Set(gardens.flatMap((g) => s.flora(g)))) {
            const f = await s.ui.pictureFit({ ...o, speciesId: id, seed: o.seed ?? `preview:${id}` });
            out.push({ id, fit: f && [f.left, f.top, f.right, f.bottom] });
          }
          return out;
        },
        { gardens: [...GARDENS], o },
      );
      expect(fits.length).toBeGreaterThan(60);
      const wrong = fits.filter(({ fit }) => {
        if (!fit) return true;
        const [left, top, right, bottom] = fit as [number, number, number, number];
        if (Math.min(left, top, right, bottom) < 0.015) return true;
        const small = 1 - left - right < 0.5 && 1 - top - bottom < 0.5;
        return grown && (small || Math.abs(left - right) > 0.2 || Math.abs(top - bottom) > 0.2);
      });
      expect(wrong).toEqual([]);
    });
  }

  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [844, 390]] as const) {
    test(`the shelves show whole plants and whole words at ${width} × ${height}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await calmUiMotion(page);
      await openDev(page, 'uitime=0.02');
      await page.evaluate(() => window.sprout!.ui.quiet('shown'));
      await page.locator('[data-ui="timer"] [data-act="start"]').click();
      const next = page.getByRole('button', { name: 'Choose a plant' });
      if (await next.isVisible()) await next.click();
      await page.evaluate(() => window.sprout!.ui.previewsReady());
      await page.locator('button[data-species-id]:not([aria-disabled])').first().click();
      // a shelf out of sight keeps the boxes it had before its plants landed: lay them all out
      await page.addStyleTag({ content: '.start-group { content-visibility: visible !important; }' });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const wrong = await page.evaluate(() => {
        const out: string[] = [];
        for (const box of document.querySelectorAll<HTMLElement>('section[data-panel-id="start"] .picture')) {
          const card = box.closest('[data-species-id]');
          card?.scrollIntoView({ block: 'center' });
          const id = card?.getAttribute('data-species-id') ?? 'the footer';
          // the paint itself, on the screen: the canvas has bare margins that may lie over a neighbour
          const canvas = box.querySelector('canvas')!;
          const { width: w, height: hgt } = canvas;
          const px = canvas.getContext('2d')!.getImageData(0, 0, w, hgt).data;
          let [x0, y0, x1, y1] = [w, hgt, 0, 0];
          for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3]! > 100) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
          const b = canvas.getBoundingClientRect();
          const k = b.width / w;
          const ink = { left: b.left + x0 * k, top: b.top + y0 * k, right: b.left + x1 * k, bottom: b.top + y1 * k };
          for (let el = box.parentElement; el && el !== document.body; el = el.parentElement) {
            const s = getComputedStyle(el);
            if (s.overflow === 'visible' && s.contentVisibility !== 'auto') continue;
            const a = el.getBoundingClientRect();
            if (ink.left < a.left || ink.right > a.right || ink.top < a.top - 0.5 || ink.bottom > a.bottom + 0.5) out.push(`${id}: cut by ${el.className}`);
          }
          const own = box.getBoundingClientRect();
          if (card && (ink.left < own.left - 1 || ink.right > own.right + 1)) out.push(`${id} (${box.dataset.preview}): paint ${Math.round(ink.left)}–${Math.round(ink.right)}, place ${Math.round(own.left)}–${Math.round(own.right)}`);
          for (const line of card?.querySelectorAll('.start-plant-name, .start-plant-native') ?? []) {
            const text = line.firstChild as Text;
            for (const m of text.data.matchAll(/[^\s-]+/g)) {
              const r = document.createRange();
              r.setStart(text, m.index);
              r.setEnd(text, m.index + m[0].length);
              if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(`${id}: "${m[0]}" is broken`);
              // room to spare, should a word be drawn wider on another device
              if (r.getBoundingClientRect().width * 1.06 > line.getBoundingClientRect().width) out.push(`${id}: "${m[0]}" just fits`);
            }
          }
        }
        return out;
      });
      expect(wrong).toEqual([]);
    });
  }

  test('on every phone a card has 6 % more room than its longest word needs', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 740 });
    await calmUiMotion(page);
    await openDev(page, 'uitime=0.02');
    await page.evaluate(() => window.sprout!.ui.quiet('shown'));
    await page.locator('[data-ui="timer"] [data-act="start"]').click();
    const next = page.getByRole('button', { name: 'Choose a plant' });
    if (await next.isVisible()) await next.click();
    // shelves out of sight are laid out too
    await page.addStyleTag({ content: '.start-group { content-visibility: visible !important; }' });
    for (const width of [320, 340, 359, 360, 372, 373, 375, 384, 390, 393, 402, 412, 430, 440]) {
      await page.setViewportSize({ width, height: 740 });
      const { least, smallest, words, at } = await page.evaluate(async () => {
        await document.fonts.ready;
        for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
        let [least, smallest, words, at] = [Infinity, Infinity, 0, ''];
        for (const line of document.querySelectorAll<HTMLElement>('.start-plant-name, .start-plant-native')) {
          const css = getComputedStyle(line);
          const room = line.getBoundingClientRect().width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
          const text = line.firstChild as Text;
          for (const m of text.data.matchAll(/[^\s-]+/g)) {
            const r = document.createRange();
            r.setStart(text, m.index);
            r.setEnd(text, m.index + m[0].length);
            const needs = [...r.getClientRects()].reduce((n, x) => n + x.width, 0);
            if (room / needs < least) [least, at] = [room / needs, `${m[0]} ${css.fontSize} ${css.fontFamily.slice(0, 30)} ${[...document.fonts].filter((f) => f.status === 'loaded').length} fonts, ${room.toFixed(1)} for ${needs.toFixed(1)}`];
            words++;
          }
          smallest = Math.min(smallest, parseFloat(css.fontSize));
        }
        return { least, smallest, words, at };
      });
      expect(words, `${width} px`).toBeGreaterThan(20);
      expect(least, `${width} px: ${at}`).toBeGreaterThan(1.06);
      expect(smallest, `${width} px`).toBeGreaterThan(11.3);
    }
  });
});
