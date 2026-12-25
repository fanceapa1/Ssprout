import { expect, test } from './fixtures';

/**
 * Web fonts (ADRs 0239, 0442, docs/systems/ui.md › Fonts): src/ui/fonts.css declares the app's faces,
 * Latin only, woff2 only. On the first view every face the page uses loads and no other (page speed),
 * only latin woff2 files are fetched and none fails; the shipped CSS has no other @font-face rules.
 */

/** On the first view: titles, digits and buttons, then small text. Bold comes with the panels (ADR 0447). */
const FIRST_VIEW = ['normal 400 Zen Antique', 'normal 500 Zen Kaku Gothic New'];
const FACES = [...FIRST_VIEW, 'normal 700 Zen Kaku Gothic New'];
const FAMILIES = ['Zen Antique', 'Zen Kaku Gothic New'];

test.describe('fonts', () => {
  test('first view: every font the page uses loads, only latin woff2 files, no failed request', async ({ page }) => {
    const fetched: { url: string; status: number }[] = [];
    page.on('response', (r) => {
      if (/\.woff2?(\?|$)/.test(r.url())) fetched.push({ url: r.url(), status: r.status() });
    });
    const failed: string[] = [];
    page.on('requestfailed', (r) => {
      if (/\.woff2?(\?|$)/.test(r.url())) failed.push(r.url());
    });
    await page.goto('./');
    await page.waitForLoadState('load');
    const used = await page.evaluate(async (families) => {
      await document.fonts.ready;
      // every family + weight + style an element with text on screen computes to, among our web fonts
      const combos = new Set<string>();
      for (const el of document.querySelectorAll('*')) {
        const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
        if ((!hasText && !el.matches('button, input, textarea, select')) || el.getClientRects().length === 0) continue;
        const cs = getComputedStyle(el);
        const family = (cs.fontFamily.split(',')[0] ?? '').replace(/['"]/g, '').trim();
        if (families.includes(family)) combos.add(`${cs.fontStyle} ${cs.fontWeight} 16px "${family}"`);
      }
      await Promise.all([...combos].map((c) => document.fonts.load(c, 'Study')));
      return [...combos].map((c) => ({ font: c, ready: document.fonts.check(c, 'Study') }));
    }, FAMILIES);

    const fonts = used.map((u) => u.font);
    expect(fonts).toEqual(expect.arrayContaining(FIRST_VIEW.map((f) => f.replace(/^(\w+ \d+) (.*)$/, '$1 16px "$2"'))));
    for (const u of used) expect(u.ready, u.font).toBe(true);

    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.style} ${f.weight} ${f.family.replace(/['"]/g, '')}`),
    );
    expect(loaded.sort()).toEqual([...FIRST_VIEW].sort());

    expect(failed).toEqual([]);
    expect(fetched).toHaveLength(FIRST_VIEW.length);
    for (const f of fetched) {
      expect(f.status, f.url).toBe(200);
      expect(f.url, 'woff2 only').toMatch(/\.woff2(\?|$)/);
      expect(f.url, 'latin subset only').toMatch(/-latin-\d{3}-normal-/);
    }
  });

  test('the shipped CSS declares three latin woff2 faces and their stand-ins, and every one of them loads', async ({ page }) => {
    await page.goto('./');
    await page.waitForLoadState('load');
    const declared = await page.evaluate(() => {
      const out: string[] = [];
      for (const sheet of [...document.styleSheets]) {
        for (const rule of [...sheet.cssRules]) if (rule instanceof CSSFontFaceRule) out.push(rule.cssText);
      }
      return out;
    });
    // the stand-ins (ADR 0442) are installed fonts: they fetch nothing and carry their metrics
    const standIns = declared.filter((css) => css.includes('Fallback'));
    expect(standIns).toHaveLength(3);
    for (const css of standIns) {
      expect(css).not.toContain('url(');
      for (const metric of ['size-adjust', 'ascent-override', 'descent-override', 'line-gap-override']) expect(css).toContain(metric);
    }
    const faces = declared.filter((css) => !css.includes('Fallback'));
    expect(faces).toHaveLength(FACES.length);
    for (const css of faces) {
      expect(css).not.toMatch(/\.woff[)'"?]/);
      expect(css).not.toMatch(/cyrillic|vietnamese/);
      expect(css).toMatch(/-latin-\d{3}-normal-[\w-]+\.woff2/);
      expect(css).toContain('font-display: swap');
    }
    // no declared file is missing from the build
    const statuses = await page.evaluate(async () => {
      const all = [...document.fonts].filter((f) => !f.family.includes('Fallback'));
      await Promise.allSettled(all.map((f) => f.load()));
      return all.map((f) => `${f.family} ${f.weight} ${f.style} ${f.unicodeRange.slice(0, 12)}: ${f.status}`);
    });
    expect(statuses).toHaveLength(FACES.length);
    for (const s of statuses) expect(s).toMatch(/: loaded$/);
  });

  test('the faces: their own macron letters, tabular figures of one width, stand-ins as wide as the faces', async ({ page }) => {
    await page.goto('./');
    await page.waitForLoadState('load');
    const measured = await page.evaluate(async (zen) => {
      const box = document.createElement('span');
      box.style.cssText = 'position:absolute;top:0;left:0;white-space:pre;font-size:100px;line-height:normal;text-rendering:geometricPrecision';
      document.body.append(box);
      const out = [];
      for (const [, weight, name] of zen.map((f) => /^\w+ (\d+) (.*)$/.exec(f)!)) {
        await document.fonts.load(`${weight} 100px "${name}"`, 'ō');
        const standIn = (await Promise.allSettled([document.fonts.load(`${weight} 100px "${name} Fallback"`)]))[0]!.status === 'fulfilled';
        const size = (text: string, family: string, figures = 'normal'): DOMRect => {
          box.style.fontFamily = family;
          box.style.fontWeight = weight!;
          box.style.fontVariantNumeric = figures;
          box.textContent = text;
          return box.getBoundingClientRect();
        };
        const face = `"${name}"`;
        const words = 'Start studying Choose a plant New session Your Japanese iris has bloomed';
        out.push({
          face: `${name} ${weight}`,
          // a letter that is not in the file changes width with the generic family behind it
          borrowed: [...'āēīōūĀĒĪŌŪḥʿ'].filter((c) => size(c, `${face}, monospace`).width !== size(c, `${face}, serif`).width),
          asWideAsPlain: [...'āēōūĀĒĪŌŪ'].every((c) => size(c, face).width === size(c.normalize('NFD')[0]!, face).width),
          tabular: [...'0123456789'].map((c) => size(c, face, 'tabular-nums').width),
          clock: ['24:13', '11:11', '08:59'].map((c) => size(c, face, 'tabular-nums').width),
          standIn: standIn ? { width: size(words, `"${name} Fallback"`).width / size(words, face).width, height: size(words, `"${name} Fallback"`).height - size(words, face).height } : null,
        });
      }
      box.remove();
      return out;
    }, FACES);
    expect(measured).toHaveLength(3);
    for (const m of measured) {
      expect(m.borrowed, m.face).toEqual([]);
      expect(m.asWideAsPlain, m.face).toBe(true);
      expect(new Set(m.tabular).size, `${m.face}: ${m.tabular}`).toBe(1);
      expect(new Set(m.clock).size, `${m.face}: ${m.clock}`).toBe(1);
      // null where neither Arial nor Liberation is installed
      if (m.standIn) {
        expect(Math.abs(m.standIn.width - 1), `${m.face}: stand-in width`).toBeLessThan(0.04);
        expect(Math.abs(m.standIn.height), `${m.face}: stand-in line box`).toBeLessThanOrEqual(2);
      }
    }
  });
});
