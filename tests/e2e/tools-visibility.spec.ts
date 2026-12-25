import type { Page } from '@playwright/test';
import { expect, test, waitBrowserFrames } from './fixtures';
import { openUi } from './ui-helpers';

/**
 * The controls on the painting read clearly while they are shown (owner request 6 of ADR 0005: the
 * icons were "not at all intuitive or easily visible"). In each of the four daylight phases, with a
 * session running, every button of the bars and the zoom is measured from the real rendered pixels:
 * its ink must stand at ≥ 3:1 against its own surface (WCAG 1.4.11 for graphical objects). While
 * studying they fade altogether (ADR 0440, timer.spec.ts and shell.spec.ts).
 */

/** Contrast of the ink against the button's surface, from an element screenshot decoded in the page. */
async function inkContrast(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    // the middle of the button: the icon and the surface around it (its rounded rim is left out)
    const m = Math.round(Math.min(img.width, img.height) * 0.2);
    const d = g.getImageData(m, m, img.width - 2 * m, img.height - 2 * m).data;
    const lin = (v: number) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    const lum: number[] = [];
    for (let i = 0; i < d.length; i += 4) lum.push(0.2126 * lin(d[i]!) + 0.7152 * lin(d[i + 1]!) + 0.0722 * lin(d[i + 2]!));
    lum.sort((a, b) => a - b);
    // dark ink on a light surface by day, light on dark by night: whichever end stands off the middle
    const at = (q: number) => lum[Math.floor((lum.length - 1) * q)]! + 0.05;
    return Math.max(at(0.5) / at(0.02), at(0.98) / at(0.5));
  }, png.toString('base64'));
}

test.describe('controls · visible on the painting', () => {
  test.slow();

  test('the bars and the zoom read clearly in all four lights, and are gone while they are faded', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.addPlants(12);
      window.sprout!.start(25);
      await window.sprout!.plantsReady();
      await window.sprout!.camera.settle();
    });
    const chips = page.locator('[data-ui="nav"] button:visible, [data-ui="garden-name"], [data-ui="zoom"] button:visible:not(:disabled)');
    expect(await chips.count()).toBeGreaterThanOrEqual(6);

    const report: string[] = [];
    for (const phase of ['sunrise', 'midday', 'sunset', 'night'] as const) {
      await page.evaluate(async (p) => {
        window.sprout!.setTime(p);
        window.sprout!.settleAmbience();
        await window.sprout!.freeze();
      }, phase);
      await waitBrowserFrames(page, 4); // the tone follows the light
      for (let i = 0; i < (await chips.count()); i++) {
        const chip = chips.nth(i);
        const ratio = await inkContrast(page, await chip.screenshot({ animations: 'disabled' }));
        const name = (await chip.getAttribute('aria-label')) ?? ((await chip.textContent()) || `button ${i}`);
        if (ratio < 3) report.push(`${phase} · ${name}: ${ratio.toFixed(2)}:1`);
      }
      await page.evaluate(() => window.sprout!.unfreeze());
    }
    expect(report).toEqual([]);

    // a tip about one of them would keep it on the page (tips-dismiss.spec.ts)
    await page.evaluate(() => {
      window.sprout!.setState({ tips: { ...window.sprout!.state().tips, bell: 'seen', sound: 'seen' } });
      window.sprout!.ui.refresh();
      window.sprout!.ui.quiet('faded');
    });
    for (const bar of ['[data-ui="nav"]', '[data-ui="garden-name"]', '[data-ui="zoom"]']) await expect(page.locator(bar)).toHaveCSS('opacity', '0');
  });
});
