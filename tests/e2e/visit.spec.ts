import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';
import { storedEntries } from './paint-store';
import { studiedBefore } from './ui-helpers';

/**
 * Someone else's garden in place of yours, and back (ADR 0418, docs/systems/scenery.md › Visits).
 * The visited garden is hand-made in the page: only a `GardenState` is needed.
 */

/** In the page: `sprout.guest(scenery)` is a garden with its own plants in the pond and at the waterfall. */
async function openWithGuest(page: Page): Promise<void> {
  await openDev(page);
  await page.evaluate(() => {
    const s = window.sprout!;
    const plants = (['japanese-garden', 'waterfall'] as const).flatMap((sceneryId, g) => {
      const taken = new Set<string>();
      const out: object[] = [];
      for (const speciesId of s.flora(sceneryId)) {
        const slot = s.placementOptions(speciesId, sceneryId).find((o) => !taken.has(o.id));
        if (!slot || out.length >= 12) continue;
        taken.add(slot.id);
        const n: number = out.length;
        out.push({ id: `theirs-${g}-${n}`, speciesId, sceneryId, slotId: slot.id, seed: 900 + g * 50 + n, plantedAt: 1, sessionMinutes: 50, taskName: '', completedAt: 2 + n });
      }
      return out;
    });
    const guest = { ...structuredClone(s.state()), scenery: 'japanese-garden', plants, pressed: [], session: null, waiting: [], log: [], faunaSeen: [] };
    (window as unknown as { guest: unknown }).guest = guest;
  });
}

/**
 * Enter or leave, and the saved document just before and just after: read in the same task, since
 * the page's own notes (a tip, a creature first seen at home) may be saved at any later moment.
 */
type Docs = { before: string | null; after: string | null };
const enter = (page: Page, scenery = 'japanese-garden'): Promise<Docs> =>
  page.evaluate(async (scenery) => {
    const s = window.sprout!;
    const doc = () => (s.flush(), localStorage.getItem('studysprout:v1'));
    const before = doc();
    const guest = (window as unknown as { guest: object }).guest;
    const ready = s.visit.enter({ ...guest, scenery } as never, 'Mika');
    const after = doc();
    await ready;
    return { before, after };
  }, scenery);
const leave = (page: Page): Promise<Docs> =>
  page.evaluate(async () => {
    const s = window.sprout!;
    const doc = () => (s.flush(), localStorage.getItem('studysprout:v1'));
    const before = doc();
    const ready = s.visit.leave();
    const after = doc();
    await ready;
    return { before, after };
  });

/** The saved document, with anything still waiting to be written. */
const saved = (page: Page) =>
  page.evaluate(() => {
    window.sprout!.flush();
    return localStorage.getItem('studysprout:v1');
  });
const plantIds = (page: Page) =>
  page.evaluate(async () => {
    await window.sprout!.plantsReady();
    return window.sprout!.plants.state().finished.map((p) => p.id).sort();
  });

/** Your garden's card has its live picture, taken on its own once the garden settles (not the other gardens': slow). */
const pictured = (page: Page) => page.waitForFunction(() => window.sprout!.ui.gardenThumbs().find((t) => t.id === 'japanese-garden')?.source === 'live');

test.describe('visiting a garden (ADR 0418)', () => {
  // two or three garden switches each: about 25 s, three times that on a loaded machine
  test.describe.configure({ timeout: 150_000 });
  test.beforeEach(({ page }) => page.setViewportSize({ width: 1280, height: 800 }));

  test('their plants and wildlife show, a session completes at home, and your document is untouched', async ({ page }) => {
    await openWithGuest(page);
    await page.evaluate(() => {
      const s = window.sprout!;
      s.seed(7);
      s.addPlants(2);
      s.start(25);
    });
    const mine = await plantIds(page);
    const wildlife = await page.evaluate(() => window.sprout!.fauna.roster().ids);

    const went = await enter(page);
    expect(went.after).toBe(went.before);
    expect(await plantIds(page)).toEqual(await page.evaluate(() => (window as unknown as { guest: { plants: { id: string; sceneryId: string }[] } }).guest.plants.filter((p) => p.sceneryId === 'japanese-garden').map((p) => p.id).sort()));
    expect(await page.evaluate(() => window.sprout!.plants.state().seedlings)).toEqual([]);
    expect(await page.evaluate(() => window.sprout!.fauna.roster().ids)).not.toEqual(wildlife);

    // the session runs on at home and completes there
    const planted = await page.evaluate(() => window.sprout!.completeSession());
    expect(planted).not.toBeNull();
    const completed = await saved(page);
    expect(completed).toContain(planted!.id);
    expect(completed).not.toContain('theirs-');

    // their other garden: another scenery, nothing of it at home
    await page.evaluate(() => window.sprout!.visit.view('waterfall' as never));
    expect(await page.evaluate(() => window.sprout!.scenery().viewed)).toBe('waterfall');
    expect((await plantIds(page)).every((id) => id.startsWith('theirs-1-'))).toBe(true);

    const came = await leave(page);
    expect(came.after).toBe(came.before);
    expect(came.after).toContain(planted!.id);
    expect(came.after).not.toContain('theirs-');
    expect(await page.evaluate(() => window.sprout!.scenery().viewed)).toBe('japanese-garden');
    expect(await plantIds(page)).toEqual([...mine, planted!.id].sort());
    await page.reload();
    await page.waitForFunction(() => window.sprout !== undefined);
    expect(await page.evaluate(() => window.sprout!.state().plants.map((p) => p.id).sort())).toEqual([...mine, planted!.id].sort());
  });

  test('the camera returns to where it was', async ({ page }) => {
    await openWithGuest(page);
    const pose = () => page.evaluate(() => window.sprout!.camera.state().pose);
    await page.evaluate(async () => {
      window.sprout!.camera.glideTo({ zoom: 2, x: 700, y: 560 }, { animate: false });
      await window.sprout!.camera.settle();
    });
    const at = await pose();
    await enter(page, 'waterfall');
    expect(await page.evaluate(() => window.sprout!.camera.state().overview)).toBe(true);
    await page.evaluate(() => window.sprout!.camera.zoomTo(3, undefined, { animate: false }));
    await leave(page);
    const back = await pose();
    for (const k of ['zoom', 'x', 'y'] as const) expect(back[k]).toBeCloseTo(at[k], 3);
  });

  test('the Gardens cards never picture the visited garden, on screen or in the paint cache', async ({ page }) => {
    await openWithGuest(page);
    await page.evaluate(() => window.sprout!.addPlants(1));
    await plantIds(page);
    await pictured(page);
    const openGardens = () => page.evaluate(() => window.sprout!.ui.openPanel('gardens'));
    await openGardens();
    const card = () => page.locator('.garden-card[data-scenery="japanese-garden"] canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const thumbs = async () => (await storedEntries(page)).filter((e) => e.kind === 'scenery-thumb' && e.key.startsWith('japanese-garden|'));
    const [still, stored] = [await card(), await thumbs()];
    await enter(page);
    // the bars are gone on a visit, but the cards are still there to be asked
    await openGardens();
    // leaving a garden from its card takes its picture first: at home it would be of what is on the stage
    await page.locator('.garden-card[data-scenery="waterfall"]').click();
    expect(await card()).toBe(still);
    expect(await thumbs()).toEqual(stored);
    expect(await page.evaluate(() => window.sprout!.scenery().viewed)).toBe('japanese-garden');
    const came = await leave(page);
    expect(came.after).toBe(came.before);
    expect(await page.evaluate(() => window.sprout!.scenery().viewed)).toBe('waterfall');
  });

  test('entering and leaving again and again keeps no canvas, listener or cache entry', async ({ page }) => {
    await page.addInitScript(() => {
      const refs: WeakRef<object>[] = [];
      const create = document.createElement.bind(document);
      document.createElement = ((tag: string, o?: ElementCreationOptions) => {
        const el = create(tag, o);
        if (tag === 'canvas') refs.push(new WeakRef(el));
        return el;
      }) as typeof document.createElement;
      const Real = window.OffscreenCanvas;
      window.OffscreenCanvas = class extends Real {
        constructor(w: number, h: number) {
          super(w, h);
          refs.push(new WeakRef(this));
        }
      };
      (window as unknown as { liveCanvases: () => number }).liveCanvases = () => refs.filter((r) => r.deref()).length;
    });
    await openWithGuest(page);
    await studiedBefore(page); // its tip is one of the things put up again after each visit
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const cycle = async () => {
      await enter(page);
      await plantIds(page);
      await page.evaluate(() => window.sprout!.visit.view('waterfall' as never));
      await plantIds(page);
      await leave(page);
      await page.waitForFunction(() => window.sprout!.scenery().fade === 0);
      await page.evaluate(() => window.sprout!.camera.settle());
    };
    // the tip by Sound stands again: it steps aside for a message (a garden is open, a creature came)
    const noteBack = () =>
      page.waitForFunction(() => {
        const { tips, line } = window.sprout!.ui.state();
        return tips.length === 1 && !line && !document.querySelector('.stage-opening:not([hidden])') && document.querySelectorAll('.tip').length === 1;
      });
    const held = async () => {
      await page.evaluate(() => window.sprout!.paintCache.settle());
      await noteBack();
      await cdp.send('HeapProfiler.collectGarbage');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const metric = (name: string) => metrics.find((m) => m.name === name)!.value;
      return {
        canvases: await page.evaluate(() => (window as unknown as { liveCanvases: () => number }).liveCanvases()),
        listeners: metric('JSEventListeners'),
        nodes: metric('Nodes'),
        sprites: await page.evaluate(() => window.sprout!.plants.state().cache.entries),
        stored: (await storedEntries(page)).length,
      };
    };
    await page.evaluate(() => window.sprout!.setTime('noon'));
    await pictured(page);
    // the start panel's pictures are painted ahead once and kept, a canvas a species: begun here, not on an idle moment
    await page.locator('[data-ui="timer"] [data-act="start"]').dispatchEvent('pointerover');
    await page.evaluate(() => window.sprout!.ui.previewsReady());
    for (let i = 0; i < 2; i++) await cycle();
    const early = await held();
    for (let i = 0; i < 5; i++) await cycle();
    const late = await held();
    test.info().annotations.push({ type: 'held', description: JSON.stringify({ early, late }) });
    expect(late.sprites).toBe(early.sprites);
    expect(late.stored).toBe(early.stored);
    for (const k of ['listeners', 'nodes'] as const) expect(late[k] - early[k], k).toBeLessThan(5);
    // a creature variant seen for the first time is painted once and kept; fish kept per visit made it 118 (devlog 261)
    expect(late.canvases - early.canvases).toBeLessThan(40);
  });
});
