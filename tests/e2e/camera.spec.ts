import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openUi, plantSession, timer } from './ui-helpers';

/**
 * The camera over the garden (SPEC §12a, ADRs 0160–0168): focus on the seedling, zoom gestures,
 * drag, the on-canvas controls, the plant card, placement at any zoom, reduced motion, and the
 * detail painted for a close view. Time never matters here: glides are finished with
 * `sprout.camera.settle()`, which also waits for the detail of the resting view, and a glide that
 * must be seen to start is read from `sprout.camera.glides()` in the same task as its cause,
 * never caught mid-flight in a later round trip.
 */

type Pt = { x: number; y: number };

const camera = (page: Page) => page.evaluate(() => window.sprout!.camera.state());

/** A world point on the plant's painted pixels (scanning its box with the plant hit-test). */
function paintedPoint(page: Page, id: string) {
  return page.evaluate((pid) => {
    const r = window.sprout!.plants.bounds(pid)!;
    let best: Pt | null = null;
    let bestD = Infinity;
    for (let fy = 0.35; fy <= 0.95; fy += 0.05) {
      for (let fx = 0.2; fx <= 0.8; fx += 0.05) {
        const p = { x: r.x + r.w * fx, y: r.y + r.h * fy };
        if (window.sprout!.plants.hitTest(p)?.id !== pid) continue;
        // prefer the plant's middle
        const d = Math.hypot(fx - 0.5, fy - 0.7);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    return best;
  }, id);
}

const toClient = (page: Page, world: Pt) => page.evaluate((w) => window.sprout!.camera.toClient(w), world);

/** A finished real species (the card's note is about real species) in a slot on screen. */
async function finishedClover(page: Page, task = 'Kanji', middle = false): Promise<string> {
  return page.evaluate(async ({ taskName, middle }) => {
    const s = window.sprout!;
    s.camera.autoFocus(false);
    const spots = s.placementOptions('white-clover');
    const slot = (middle ? spots.find((o) => Math.hypot(s.ui.slotScreen(o.id)!.x - innerWidth / 2, s.ui.slotScreen(o.id)!.y - innerHeight / 2) < 150) : spots[0])!.id;
    s.start(25, { speciesId: 'white-clover', slotId: slot, taskName });
    const plant = s.completeSession()!;
    s.camera.autoFocus(true);
    await s.plants.settle();
    return plant.id;
  }, { taskName: task, middle });
}

test.describe('camera', () => {
  test('a session start glides the camera onto its plant, whole and in the painting', async ({ page }) => {
    await openUi(page);
    expect((await camera(page)).overview).toBe(true);
    // The glide is read from the camera's log, started in the same task: a loaded machine can
    // finish it before another round trip could catch `state().gliding` (TESTING.md › Flakiness).
    const started = await page.evaluate(() => {
      const s = window.sprout!;
      s.camera.clearGlides();
      s.start(25, { speciesId: 'fx-violet', slotId: 'meadow-6' });
      return s.camera.glides();
    });
    expect(started).toHaveLength(1);
    const glide = started[0]!;
    expect(glide.reason).toBe('session');
    expect(glide.from.zoom).toBe(1); // from the overview
    expect(glide.target.zoom).toBeGreaterThan(1.5);
    await page.evaluate(() => window.sprout!.camera.settle());
    const st = await camera(page);
    expect(st.gliding).toBe(false);
    // one glide, and it came to rest where it was heading
    expect(await page.evaluate(() => window.sprout!.camera.glides())).toMatchObject([{ reason: 'session', target: glide.target, end: 'arrived' }]);
    expect(st.pose.zoom).toBeCloseTo(glide.target.zoom, 3);
    expect(st.pose.x).toBeCloseTo(glide.target.x, 3);
    expect(st.pose.y).toBeCloseTo(glide.target.y, 3);
    // whole in the painting
    const box = (await page.evaluate(() => window.sprout!.plants.bounds(window.sprout!.state().session!.id)))!;
    const v = st.view.visible;
    expect(box.y + box.h).toBeLessThanOrEqual(v.y + v.h + 1);
    expect(box.x).toBeGreaterThanOrEqual(v.x - 1);
    expect(box.x + box.w).toBeLessThanOrEqual(v.x + v.w + 1);
    // the user zooms out: nothing re-zooms until the next start or switch
    await page.locator('[data-zoom="whole"]').click();
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).overview).toBe(true);
    await page.evaluate(() => {
      window.sprout!.camera.clearGlides();
      window.sprout!.advance(5 * 60_000);
    });
    await page.evaluate(() => window.sprout!.camera.settle());
    expect(await page.evaluate(() => window.sprout!.camera.glides())).toEqual([]);
    expect((await camera(page)).overview).toBe(true);
  });

  test('a break shows the whole garden and focus returns to the plant, unless the person moved the view', async ({ page }) => {
    await openUi(page);
    const view = () => page.evaluate(async () => (await window.sprout!.camera.settle(), window.sprout!.camera.state()));
    await page.evaluate(() => {
      const s = window.sprout!;
      s.addPlants(6);
      s.start(60, { planId: s.plans(60).find((p) => p.blocks.length > 1)!.id, speciesId: 'fx-violet', slotId: 'meadow-5' });
      s.ui.refresh();
    });
    const plant = await view();
    expect(plant.overview).toBe(false);
    expect(await page.evaluate(() => window.sprout!.plants.state().emphasis.id)).toBe(await page.evaluate(() => window.sprout!.state().session!.id));
    await page.evaluate(() => (window.sprout!.toBreak(), window.sprout!.ui.refresh()));
    expect((await view()).overview).toBe(true);
    // the others are back in full colour while it lasts
    expect(await page.evaluate(() => window.sprout!.plants.state().emphasis.id)).toBeNull();
    await page.evaluate(() => (window.sprout!.skipBreak(), window.sprout!.ui.refresh()));
    const back = await view();
    expect(back.pose.zoom).toBeCloseTo(plant.pose.zoom, 3);
    expect(back.pose.x).toBeCloseTo(plant.pose.x, 1);
    // moved by hand: it stays through the next break
    await page.locator('#garden').focus();
    await page.keyboard.press('ArrowRight');
    const mine = await view();
    await page.evaluate(() => (window.sprout!.pause(), window.sprout!.resume(), window.sprout!.ui.refresh()));
    expect((await view()).pose).toEqual(mine.pose);
  });

  test('switching sessions glides to the newly active seedling', async ({ page }) => {
    await openUi(page);
    const first = await page.evaluate(() => window.sprout!.start(25, { speciesId: 'fx-violet', slotId: 'meadow-6', taskName: 'One' })!.id);
    await page.evaluate(() => window.sprout!.start(25, { speciesId: 'fx-violet', slotId: 'meadow-1', taskName: 'Two' }));
    await page.evaluate(() => window.sprout!.camera.settle());
    const onSecond = await camera(page);
    // switch and read the log in one task (see the start test above)
    const switched = await page.evaluate((id) => {
      const s = window.sprout!;
      s.camera.clearGlides();
      return { ok: s.switchTo(id), glides: s.camera.glides() };
    }, first);
    expect(switched.ok).toBe(true);
    expect(switched.glides).toHaveLength(1);
    const glide = switched.glides[0]!;
    expect(glide.reason).toBe('switch');
    // from the second seedling's close view
    expect(glide.from.zoom).toBeCloseTo(onSecond.pose.zoom, 3);
    expect(glide.target).not.toEqual(onSecond.pose);
    await page.evaluate(() => window.sprout!.camera.settle());
    const st = await camera(page);
    expect(st.reason).toBe('switch');
    expect(await page.evaluate(() => window.sprout!.camera.glides())).toMatchObject([{ reason: 'switch', target: glide.target, end: 'arrived' }]);
    expect(st.pose.zoom).toBeCloseTo(glide.target.zoom, 3);
    expect(st.pose.x).toBeCloseTo(glide.target.x, 3);
    expect(st.pose.y).toBeCloseTo(glide.target.y, 3);
    // the first seedling is in view
    const box = (await page.evaluate((id) => window.sprout!.plants.bounds(id), first))!;
    const v = st.view.visible;
    expect(box.x + box.w / 2).toBeGreaterThan(v.x);
    expect(box.x + box.w / 2).toBeLessThan(v.x + v.w);
    expect(st.pose).not.toEqual(onSecond.pose);
  });

  test('ctrl+wheel (a trackpad pinch) and the plain wheel zoom about the pointer; the page never moves', async ({ page }) => {
    await openUi(page);
    const stage = (await page.locator('#garden').boundingBox())!;
    const at = { x: stage.x + stage.width * 0.3, y: stage.y + stage.height * 0.6 };
    const under = await page.evaluate(({ x, y }) => {
      const c = document.querySelector('#garden')!.getBoundingClientRect();
      const st = window.sprout!.camera.state();
      return { x: st.view.visible.x + ((x - c.left) / c.width) * st.view.visible.w, y: st.view.visible.y + ((y - c.top) / c.height) * st.view.visible.h };
    }, at);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -240);
    await page.keyboard.up('Control');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const st = await camera(page);
    expect(st.pose.zoom).toBeGreaterThan(1.2);
    const back = await toClient(page, under);
    expect(Math.abs(back.x - at.x)).toBeLessThan(3);
    expect(Math.abs(back.y - at.y)).toBeLessThan(3);
    // the plain wheel does the same: nothing on this page scrolls (ADR 0440)
    await page.mouse.wheel(0, -120);
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeGreaterThan(st.pose.zoom);
    const again = await toClient(page, under);
    expect(Math.abs(again.x - at.x)).toBeLessThan(3);
    expect(Math.abs(again.y - at.y)).toBeLessThan(3);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('drag pans only while zoomed in', async ({ page }) => {
    await openUi(page);
    const stage = (await page.locator('#garden').boundingBox())!;
    const mid = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
    expect((await camera(page)).touchAction).toBe('none');
    // overview: a drag does nothing
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 120, mid.y + 40, { steps: 6 });
    await page.mouse.up();
    expect((await camera(page)).overview).toBe(true);
    // zoomed: the painting follows the hand
    await page.evaluate(() => window.sprout!.camera.zoomTo(2, undefined, { animate: false }));
    const before = await camera(page);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 120, mid.y + 40, { steps: 6 });
    await page.mouse.up();
    const after = await camera(page);
    const scale = after.view.scale;
    expect(before.pose.x - after.pose.x).toBeCloseTo(120 / scale, 0);
    expect(before.pose.y - after.pose.y).toBeCloseTo(40 / scale, 0);
    expect(after.pose.zoom).toBeCloseTo(2, 5);
  });

  test('a two-finger pinch zooms the garden', async ({ page }) => {
    await openUi(page);
    const zoom = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('#garden')!;
      const r = c.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const ev = (type: string, id: number, x: number, y: number) =>
        new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 1 });
      c.dispatchEvent(ev('pointerdown', 1, cx - 40, cy));
      c.dispatchEvent(ev('pointerdown', 2, cx + 40, cy));
      for (let i = 1; i <= 10; i++) {
        window.dispatchEvent(ev('pointermove', 1, cx - 40 - i * 8, cy));
        window.dispatchEvent(ev('pointermove', 2, cx + 40 + i * 8, cy));
      }
      window.dispatchEvent(ev('pointerup', 1, cx - 120, cy));
      window.dispatchEvent(ev('pointerup', 2, cx + 120, cy));
      return window.sprout!.camera.state().pose.zoom;
    });
    expect(zoom).toBeGreaterThan(2.5);
  });

  test('double-click zooms in about the point; + / − and Whole garden', async ({ page }) => {
    await openUi(page);
    const whole = page.locator('[data-zoom="whole"]');
    await expect(whole).toBeHidden();
    await expect(page.locator('[data-zoom="out"]')).toBeDisabled();
    // a bare spot of sky to double-click
    const sky = await toClient(page, { x: 800, y: 200 });
    await page.mouse.dblclick(sky.x, sky.y);
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeCloseTo(2, 1);
    await expect(whole).toBeVisible();
    await page.locator('[data-zoom="in"]').click();
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeCloseTo(3, 1);
    await expect(page.locator('[data-zoom="in"]')).toBeDisabled();
    await page.locator('[data-zoom="out"]').click();
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeCloseTo(3 / 1.6, 1);
    await whole.click();
    expect((await camera(page)).reason).toBe('overview');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).overview).toBe(true);
    await expect(whole).toBeHidden();
  });

  test('keyboard on the focused garden: + − 0 and the arrows', async ({ page }) => {
    await openUi(page);
    await page.locator('#garden').focus();
    await page.keyboard.press('+');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeCloseTo(1.6, 2);
    const x0 = (await camera(page)).pose.x;
    await page.keyboard.press('ArrowRight');
    expect((await camera(page)).pose.x).toBeGreaterThan(x0);
    await page.keyboard.press('-');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).overview).toBe(true);
    await page.keyboard.press('+');
    await page.keyboard.press('0');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).overview).toBe(true);
  });

  test('click a plant: the camera glides onto it and its card tells its story; Esc closes it', async ({ page }) => {
    await openUi(page);
    const id = await finishedClover(page, 'Kanji');
    const at = (await paintedPoint(page, id))!;
    expect(at).not.toBeNull();
    // the cursor offers the plant
    const c = await toClient(page, at);
    await page.mouse.move(c.x, c.y);
    await expect.poll(async () => (await camera(page)).cursor).toBe('pointer');
    await page.mouse.click(c.x, c.y);
    const card = page.locator('[data-ui="plant-card"]');
    await expect(card).toBeVisible();
    expect((await camera(page)).reason).toBe('plant');
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await camera(page)).pose.zoom).toBeGreaterThan(1.5);
    await expect(card.locator('h2')).toHaveText('White Clover');
    // a labelled dialog: screen readers hear the plant's name
    await expect(page.getByRole('dialog', { name: 'White Clover' })).toBeVisible();
    await expect(card).toContainText('Shirotsumekusa');
    await expect(card).toContainText('packing grass'); // its place in Japanese gardens
    // its poetic line, without the name that stands above it
    await expect(card.locator('.plant-story-line')).toHaveText('Three leaves for patience, a fourth for luck.');
    await expect(card).toContainText('Kanji');
    await expect(card).toContainText('25 min');
    await expect(card).toContainText('Planted');
    expect((await page.evaluate(() => window.sprout!.ui.state())).plantCard).toMatchObject({ id, kind: 'finished' });
    // the card stands beside the plant, not over it
    const cardBox = (await card.boundingBox())!;
    const plantNow = await toClient(page, at);
    expect(plantNow.x < cardBox.x || plantNow.x > cardBox.x + cardBox.width).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    // closing leaves the view where it is (no fighting the gardener)
    expect((await camera(page)).overview).toBe(false);
  });

  test('the card opens from the keyboard, takes focus and gives it back; a click elsewhere closes it', async ({ page }) => {
    await openUi(page);
    const id = await finishedClover(page);
    await page.evaluate((pid) => window.sprout!.camera.focusPlant(pid, { animate: false }), id);
    await page.evaluate(() => window.sprout!.camera.settle());
    await page.locator('#garden').focus();
    await page.keyboard.press('Enter');
    const card = page.locator('[data-ui="plant-card"]');
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await expect(page.locator('#garden')).toBeFocused();
    // open again, press the garden's name: closes
    await page.keyboard.press('Enter');
    await expect(card).toBeVisible();
    await page.locator('[data-ui="garden-name"]').click();
    await expect(card).toBeHidden();
  });

  test('a growing seedling’s card shows its progress and time to go', async ({ page }) => {
    await openUi(page);
    const id = await page.evaluate(() => window.sprout!.start(50, { speciesId: 'white-clover', slotId: window.sprout!.placementOptions('white-clover')[0]!.id, taskName: 'Essay' })!.id);
    await page.evaluate(() => window.sprout!.advance(10 * 60_000));
    await page.evaluate(() => window.sprout!.camera.settle());
    expect(await page.evaluate((sid) => window.sprout!.camera.openCard(sid), id)).toBe(true);
    const card = page.locator('[data-ui="plant-card"]');
    await expect(card).toHaveAttribute('data-kind', 'growing');
    await expect(card).toContainText('Essay');
    await expect(card).toContainText('% grown');
    await expect(card).toContainText('to go');
  });

  test('placement works at any zoom: entering it glides to where every spot can be reached; a marker chosen while zoomed starts there', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.camera.zoomTo(2.5, undefined, { animate: false }));
    await plantSession(page, { task: 'Zoomed', minutes: 25, species: 'fx-violet', slot: 'free', begin: false });
    expect((await camera(page)).reason).toBe('placement');
    await page.evaluate(() => window.sprout!.camera.settle());
    // the painting is cropped above and below (ADR 0448): not the overview, but near enough for a drag to reach all of it
    const wide = (await camera(page)).pose.zoom;
    expect(wide).toBeLessThan(1.5);
    const spots = page.locator('button.marker[data-slot-id]');
    expect(await spots.and(page.locator(':not([data-away])')).count()).toBeGreaterThan(0);
    const away = await page.locator('button.marker[data-unseen]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.slotId!));
    expect(away.length).toBeGreaterThan(0);
    // each of them comes into the painting when the keyboard gets to it
    for (const id of [away[0]!, away.at(-1)!]) {
      await page.locator(`button.marker[data-slot-id="${id}"]`).focus();
      await page.evaluate(() => window.sprout!.camera.settle());
      await expect(page.locator(`button.marker[data-slot-id="${id}"]`)).not.toHaveAttribute('data-away');
    }
    // zoom in again while choosing: the markers follow the camera
    // (with the wheel: the zoom's buttons have made way for the spot's own bar, ADR 0448)
    const garden = (await page.locator('#garden').boundingBox())!;
    await page.mouse.move(garden.x + garden.width / 2, garden.y + garden.height / 2);
    await page.mouse.wheel(0, -240);
    await expect.poll(async () => (await camera(page)).pose.zoom).toBeGreaterThan(wide * 1.15);
    await page.evaluate(() => window.sprout!.camera.settle());
    const marker = page.locator('button.marker[data-occupied="false"]:not([data-away])').first();
    const slotId = (await marker.getAttribute('data-slot-id'))!;
    const box = (await marker.boundingBox())!;
    const expected = (await page.evaluate((id) => window.sprout!.ui.slotScreen(id), slotId))!;
    // the marker's centre sits on its slot at this zoom
    expect(Math.abs(box.x + box.width / 2 - expected.x)).toBeLessThan(box.width);
    await marker.click();
    await page.locator('[data-ui="placement"] .begin').click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    expect(await page.evaluate(() => window.sprout!.state().session!.slotId)).toBe(slotId);
    expect((await camera(page)).reason).toBe('session');
  });

  test('close views are painted in detail: the scene, the light plate and the plants in view', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.setTime('night');
      window.sprout!.addPlants(10);
      await window.sprout!.plantsReady();
    });
    const base = await page.evaluate(() => window.sprout!.sceneStats().lastView!.scale);
    await page.evaluate(() => window.sprout!.camera.glideTo({ zoom: 3, x: 806, y: 300 }, { animate: false }));
    await page.evaluate(() => window.sprout!.camera.settle());
    const detail = await page.evaluate(() => window.sprout!.sceneDetail());
    expect(detail.view!.scale).toBeGreaterThan(base * 1.5);
    expect(detail.painting).toBe(false);
    const light = await page.evaluate(() => window.sprout!.lightDetail());
    expect(light?.ready).toBe(true);
    expect(light!.scale).toBeGreaterThan(0.8);
    expect((await page.evaluate(() => window.sprout!.skyStats()))!.detail).not.toBeNull();
    // back at the overview the detail goes
    await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
    await page.evaluate(() => window.sprout!.camera.settle());
    expect((await page.evaluate(() => window.sprout!.sceneDetail())).view).toBeNull();
  });

  test('a glide stays smooth: main-thread frame cost while the camera moves', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.addPlants(30);
      await window.sprout!.plantsReady();
      window.sprout!.resetFrameStats();
      window.sprout!.camera.glideTo({ zoom: 2.6, x: 500, y: 640 });
    });
    await page.waitForFunction(() => !window.sprout!.camera.state().gliding, null, { polling: 'raf' });
    const stats = await page.evaluate(() => window.sprout!.frameStats());
    console.log(`glide: ${stats.frames} frames, work avg ${stats.workAvg} ms, p95 ${stats.workP95} ms, max ${stats.workMax} ms; interval p95 ${stats.intervalP95} ms`);
    expect(stats.frames).toBeGreaterThan(10);
    // generous for loaded CI machines; a laptop measures a few ms
    expect(stats.workAvg).toBeLessThan(14);
    // no background repaint ran inside the glide
    const scene = await page.evaluate(() => window.sprout!.sceneStats());
    expect(scene.paints).toBe(1);
  });
});

test.describe('camera · cost at rest', () => {
  test('a close view at rest costs about what the overview costs (ADR 0207)', async ({ page }) => {
    // The main thread's whole time per frame, raster included: on a CPU rasteriser (headless) the
    // canvas is rasterised on the main thread, inside or after the frame callback depending on
    // when Chromium flushes, so `frameStats().workAvg` alone can hide it or show it. Relative to
    // the overview on the same page, so a loaded machine slows both alike.
    test.slow(); // 160 whole frames on a CPU rasteriser
    await openUi(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const busyMs = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')!.value * 1000;
    const perFrame = async () => {
      await page.evaluate(() => window.sprout!.resetFrameStats());
      const t0 = await busyMs();
      // the frames counted when the wait ends: counted after the clock is read, a stall adds to them
      const enough = await page.waitForFunction(() => Math.floor(window.sprout!.frameStats().frames / 40) && window.sprout!.frameStats().frames, null, { polling: 100 });
      const t1 = await busyMs();
      return (t1 - t0) / (await enough.jsonValue());
    };
    await page.evaluate(async () => {
      window.sprout!.setTime('noon');
      // in the rain every frame is drawn whole: the overview's partial ones (ADR 0427) are no yardstick
      window.sprout!.setWeather('rain');
      window.sprout!.addPlants(30);
      await window.sprout!.plantsReady();
    });
    const rest = async (zoom: number) => {
      await page.evaluate(async (z) => {
        if (z > 1) window.sprout!.camera.glideTo({ zoom: z, x: 500, y: 640 }, { animate: false });
        else window.sprout!.camera.overview({ animate: false });
        await window.sprout!.camera.settle();
        await window.sprout!.plantsReady();
      }, zoom);
      return Math.min(await perFrame(), await perFrame());
    };
    const overview = await rest(1);
    expect(await page.evaluate(() => window.sprout!.frameStats().patches)).toBe(0);
    const close = await rest(2.6);
    console.log(`rest: overview ${overview.toFixed(1)} ms/frame, 2.6× ${close.toFixed(1)} ms/frame (main thread, raster included)`);
    // measured 1.1–1.5× (CPU rasteriser, DPR 1 and 2); a close view drawing far more than it shows fails
    expect(close).toBeLessThan(overview * 1.75);
  });
});

test.describe('camera · reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('glides become cuts', async ({ page }) => {
    await openUi(page);
    await page.locator('[data-zoom="in"]').click();
    const st = await camera(page);
    expect(st.gliding).toBe(false);
    expect(st.pose.zoom).toBeCloseTo(1.6, 3);
    await page.evaluate(() => window.sprout!.start(25, { speciesId: 'fx-violet', slotId: 'meadow-6' }));
    const s2 = await camera(page);
    expect(s2.reason).toBe('session');
    expect(s2.gliding).toBe(false);
  });
});

/** Real touches through the browser's input, 16 ms apart by their own clock however slowly they are sent. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  let at = Date.now() / 1000;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })), timestamp: (at += 0.016) });
  return {
    down: (...pts: Pt[]) => send('touchStart', pts),
    up: () => send('touchEnd', []),
    async move(from: Pt[], to: Pt[], steps = 8) {
      for (let i = 1; i <= steps; i++) await send('touchMove', from.map((p, k) => ({ x: p.x + ((to[k]!.x - p.x) * i) / steps, y: p.y + ((to[k]!.y - p.y) * i) / steps })));
    },
    /** the finger rests before it lifts: no flick */
    rest: () => {
      at += 0.3;
    },
  };
}

test.describe('camera · phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const whole = (page: Page) => page.locator('[data-zoom="whole"]');
  const worldAt = (page: Page, p: Pt) =>
    page.evaluate((q) => {
      const { scale, visible } = window.sprout!.camera.state().view;
      const mount = document.querySelector('#garden')!.getBoundingClientRect();
      return { x: visible.x + (q.x - mount.x) / scale, y: visible.y + (q.y - mount.y) / scale };
    }, p);
  const settle = (page: Page) => page.evaluate(() => window.sprout!.camera.settle());

  test('one finger moves the garden with it from the resting view, and a flick runs on', async ({ page }) => {
    await openUi(page);
    const f = await fingers(page);
    const [a, b] = [{ x: 300, y: 330 }, { x: 220, y: 330 }];
    const under = await worldAt(page, a);
    await f.down(a);
    await f.move([a], [b]);
    const held = await toClient(page, under);
    // 1:1, but for the first few px that tell a drag from a tap
    expect(Math.abs(held.x - b.x)).toBeLessThanOrEqual(10.5);
    f.rest();
    await f.up();
    await settle(page);
    const rested = await toClient(page, under);
    expect(rested.x).toBeCloseTo(held.x, 0);
    // a flick: the view goes on by itself after the finger has left
    await page.evaluate(() => window.sprout!.camera.glideTo({ zoom: 3, x: 700, y: 560 }, { animate: false }));
    await f.down(b);
    await f.move([b], [{ x: 160, y: 330 }], 5);
    const { pose } = await camera(page);
    await f.up();
    await settle(page);
    expect((await camera(page)).pose.x).toBeGreaterThan(pose.x + 20);
    // the page itself neither scrolled nor zoomed, and a tap works right after
    expect(await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport!.scale])).toEqual([0, 0, 1]);
    await whole(page).tap();
    await settle(page);
    expect((await camera(page)).overview).toBe(true);
    await expect(whole(page)).toBeHidden();
  });

  test('two fingers zoom about their middle and move it along, out to the whole garden and in to the closest view', async ({ page }) => {
    await openUi(page);
    const f = await fingers(page);
    const mid = { x: 195, y: 330 };
    const pair = (c: Pt, half: number): Pt[] => [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }];
    await page.evaluate(() => window.sprout!.camera.glideTo({ zoom: 2.5, x: 800, y: 560 }, { animate: false }));
    const under = await worldAt(page, mid);
    const to = { x: 225, y: 300 };
    await f.down(...pair(mid, 60));
    await f.move(pair(mid, 60), pair(to, 90), 10);
    const now = await toClient(page, under);
    expect(Math.hypot(now.x - to.x, now.y - to.y)).toBeLessThan(2);
    expect((await camera(page)).pose.zoom).toBeCloseTo(2.5 * 1.5, 1);
    f.rest();
    await f.up();
    // out, further than there is to see: it ends at the whole width of the world
    await f.down(...pair(mid, 170));
    await f.move(pair(mid, 170), pair(mid, 12), 12);
    await f.up();
    await settle(page);
    const out = await camera(page);
    expect(out.pose.zoom).toBeCloseTo(out.minZoom, 5);
    expect(out.view.visible.x).toBeCloseTo(0, 3);
    expect(out.view.visible.w).toBeCloseTo(1600, 3);
    // in, further than allowed: 3 × the cover view
    for (let i = 0; i < 2; i++) {
      await f.down(...pair(mid, 15));
      await f.move(pair(mid, 15), pair(mid, 170), 12);
      await f.up();
      await settle(page);
    }
    expect((await camera(page)).view.visible.w).toBeCloseTo(200, 1);
    expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
  });

  test('a double tap goes closer at the point and back; a small plant takes a finger beside it', async ({ page }) => {
    await openUi(page);
    const sky = { x: 195, y: 190 };
    const under = await worldAt(page, sky);
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(sky.x, sky.y);
    await settle(page);
    expect((await camera(page)).pose.zoom).toBeGreaterThan(2);
    expect(Math.abs((await toClient(page, under)).x - sky.x)).toBeLessThan(12);
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(sky.x, sky.y);
    await settle(page);
    expect((await camera(page)).overview).toBe(true);

    const id = await finishedClover(page, 'Small', true);
    await page.evaluate(() => window.sprout!.camera.overview({ animate: false }));
    await settle(page);
    const box = (await page.evaluate((pid) => window.sprout!.plants.bounds(pid), id))!;
    const c = await toClient(page, { x: box.x + box.w / 2, y: box.y + box.h * 0.6 });
    await page.touchscreen.tap(c.x + 18, c.y);
    await expect(page.locator('[data-ui="plant-card"]')).toBeVisible();
  });

  test('a view the person has moved stays through a break and the next block', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.start(50, { speciesId: 'fx-violet', slotId: 'meadow-6' }));
    await settle(page);
    const f = await fingers(page);
    const a = { x: 200, y: 330 };
    await f.down(a);
    await f.move([a], [{ x: 120, y: 300 }]);
    f.rest();
    await f.up();
    await settle(page);
    const { pose } = await camera(page);
    await page.evaluate(() => window.sprout!.advance(26 * 60_000));
    await page.evaluate(() => window.sprout!.ui.refresh());
    await settle(page);
    expect((await camera(page)).pose).toEqual(pose);
  });

  test('the card stands under the painting, and the plant is in it', async ({ page }) => {
    await openUi(page);
    const id = await finishedClover(page, 'Phone');
    expect(await page.evaluate((pid) => window.sprout!.camera.openCard(pid), id)).toBe(true);
    await page.evaluate(() => window.sprout!.camera.settle());
    const card = page.locator('[data-ui="plant-card"]');
    await expect(card).toHaveAttribute('data-placement', 'docked');
    const cardBox = (await card.boundingBox())!;
    const box = (await page.evaluate((pid) => window.sprout!.plants.bounds(pid), id))!;
    const base = await toClient(page, { x: box.x + box.w / 2, y: box.y + box.h * 0.9 });
    expect(base.y).toBeLessThan(cardBox.y);
    expect(base.x).toBeGreaterThan(0);
    expect(base.x).toBeLessThan(390);
    // the timer and the zoom step back behind it
    await expect(timer(page)).toBeHidden();
    await expect(page.locator('[data-ui="zoom"]')).toHaveCSS('opacity', '0');
  });
});

