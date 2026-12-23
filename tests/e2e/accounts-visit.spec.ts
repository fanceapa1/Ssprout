import { mkdir } from 'node:fs/promises';
import { expect, ok, test, type Device } from './accounts-helpers';

/**
 * Visiting a friend with two real accounts (docs/research/accounts-ux.md §9, ADR 0419): Mika has a
 * garden, Noor goes there. The engine underneath is `visit.spec.ts`; the words are `model.test.ts`.
 */

const shots = process.env.A3_SHOTS ?? '';

/** With `A3_SHOTS=<dir>`: what is on the window at 1470×752 and 390×844. */
async function shoot(d: Device, state: string, ready: () => Promise<void> = async () => {}): Promise<void> {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  for (const [view, width, height] of [['desktop', 1470, 752], ['phone', 390, 844]] as const) {
    await d.page.setViewportSize({ width, height });
    await ready();
    await painted(d);
    await d.page.screenshot({ path: `${shots}/${state}-${view}.png` });
  }
  await d.page.setViewportSize({ width: 1280, height: 720 });
}

const bar = (d: Device) => d.page.getByRole('region', { name: 'Visiting' });
const home = (d: Device) => bar(d).getByRole('button', { name: 'Back to my garden' });
const section = (d: Device, id: string) => d.page.locator(`[data-section="${id}"]`);
const pill = (d: Device) => d.page.locator('[data-ui="pill"]');
const card = (d: Device) => d.page.locator('[data-ui="plant-card"]');

/** The garden on view is painted and its fade is over. */
const painted = (d: Device) =>
  d.page.evaluate(async () => {
    await window.sprout!.ready();
    await window.sprout!.plantsReady();
    await window.sprout!.plants.settle();
  });
const onStage = async (d: Device) => {
  await painted(d);
  return d.page.evaluate(() => window.sprout!.plants.state().finished.map((p) => p.id));
};
/** The visitor's own garden, as it is saved. */
const saved = (d: Device) =>
  d.page.evaluate(() => {
    window.sprout!.flush();
    return localStorage.getItem('studysprout:v1');
  });

async function named(d: Device, user: { name: string; password: string }, displayName: string): Promise<{ id: string; code: string }> {
  const { accountId } = ok(await d.create());
  ok(await d.claim(user));
  const me = ok(await d.page.evaluate((n) => window.sprout!.account!.friends!.setName(n), displayName));
  return { id: accountId, code: me.friendCode! };
}

interface Pair {
  mika: Device;
  noor: Device;
  mikaId: string;
}

/** Mika, with two gardens planted, and Noor, with one plant of her own: friends. */
async function friends(device: (o?: { label?: string }) => Promise<Device>, newUser: () => { name: string; password: string }): Promise<Pair> {
  const mika = await device({ label: 'Mika' });
  const { id: mikaId, code } = await named(mika, newUser(), 'Mika');
  await mika.page.evaluate(() => {
    const s = window.sprout!;
    s.start(25, { speciesId: 'white-clover', slotId: s.placementOptions('white-clover')[0]!.id, taskName: 'Secret chemistry' });
    s.completeSession();
    s.addPlants(6, undefined, 'japanese-garden');
    s.addPlants(3, undefined, 'waterfall');
  });
  await mika.sync();
  expect(await mika.settled()).toMatchObject({ state: 'idle', unsynced: false });

  const noor = await device({ label: 'Noor' });
  await named(noor, newUser(), 'Noor');
  await noor.study();
  ok(await noor.page.evaluate((c) => window.sprout!.account!.friends!.sendRequest(c), code));
  const asked = await mika.page.evaluate(() => window.sprout!.account!.friends!.refresh());
  ok(await mika.page.evaluate((id) => window.sprout!.account!.friends!.accept(id), asked.incoming[0]!.id));
  await noor.page.evaluate(() => window.sprout!.account!.friends!.refresh());
  await noor.sync();
  await noor.page.evaluate(() => window.sprout!.plants.settle());
  return { mika, noor, mikaId };
}

/** What the Friends dialog's *Visit* calls. */
const visit = async (d: Device, id: string, displayName = 'Mika') => {
  await d.page.waitForFunction(() => window.sprout?.account?.visits !== undefined);
  return d.page.evaluate((f) => window.sprout!.account!.visits!.visit(f), { id, displayName });
};

test.describe('visiting a friend', () => {
  test.describe.configure({ timeout: 60_000 });

  test('their plants, their other garden and a plant card; the button goes home', async ({ device, newUser }) => {
    const { noor, mikaId } = await friends(device, newUser);
    const mine = await saved(noor);
    const own = await onStage(noor);

    expect(await visit(noor, mikaId)).toEqual({ ok: true });
    await expect(bar(noor)).toContainText("You're visiting Mika's garden");
    await expect(bar(noor)).toBeFocused();
    const there = await onStage(noor);
    expect(there).toHaveLength(7);
    expect(there.some((id) => own.includes(id))).toBe(false);
    await expect(pill(noor)).toBeHidden();
    for (const id of ['session', 'plant', 'gardens', 'calendar', 'tools']) await expect(section(noor, id)).toBeHidden();
    await expect(noor.page.locator('.menu .menu-item:visible')).toHaveCount(2); // the two for sound
    await shoot(noor, 'visit');

    // a plant card says what grows there and the month, nothing of the study behind it
    const clover = await noor.page.evaluate(() => window.sprout!.plants.state().finished.find((p) => p.speciesId === 'white-clover')!.id);
    const at = await noor.page.evaluate((id) => {
      const s = window.sprout!;
      const r = s.plants.bounds(id)!;
      for (let fy = 0.9; fy > 0.3; fy -= 0.05) {
        for (let fx = 0.3; fx <= 0.7; fx += 0.05) {
          const p = { x: r.x + r.w * fx, y: r.y + r.h * fy };
          if (s.plants.hitTest(p)?.id === id) return s.camera.toClient(p);
        }
      }
      return null;
    }, clover);
    await noor.page.mouse.click(at!.x, at!.y);
    await expect(card(noor)).toBeVisible();
    await expect(card(noor).getByRole('heading', { name: 'White Clover' })).toBeVisible();
    await expect(card(noor).getByRole('listitem')).toHaveText([/^Bloomed in [A-Z][a-z]+$/]);
    await expect(card(noor)).not.toContainText(/Secret|chemistry|planted|minutes|study|\d{4}/i);
    await expect(card(noor).getByRole('button', { name: 'Rename' })).toBeHidden();
    await noor.page.evaluate(() => window.sprout!.camera.settle());
    await shoot(noor, 'card');
    // Esc closes the card first, and only the card
    await noor.page.keyboard.press('Escape');
    await expect(card(noor)).toBeHidden();
    await expect(bar(noor)).toBeVisible();

    // their other garden
    const theirs = section(noor, 'visit');
    await expect(theirs.getByRole('heading', { name: "Mika's garden" })).toBeVisible();
    await expect(theirs.locator('.garden-blurb')).toHaveText(['7 plants', '3 plants']);
    await theirs.locator('.garden-card[data-scenery="waterfall"]').click();
    await expect(theirs.locator('.garden-card[data-scenery="waterfall"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await onStage(noor)).toHaveLength(3);
    expect(await noor.page.evaluate(() => window.sprout!.scenery().viewed)).toBe('waterfall');
    await shoot(noor, 'gardens', () => theirs.scrollIntoViewIfNeeded());

    await home(noor).click();
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toEqual(own);
    expect(await noor.page.evaluate(() => window.sprout!.scenery().viewed)).toBe('japanese-garden');
    await expect(section(noor, 'gardens')).toBeVisible();
    await expect(pill(noor)).toBeVisible();
    await expect(noor.page.locator('[data-ui="account"] button:focus')).toHaveCount(1);
    expect(await saved(noor), 'nothing of the visit is in the visitor’s own garden').toBe(mine);
  });

  test('Esc, the browser’s Back and a reload go home too, and the garden is as it was', async ({ device, newUser }) => {
    const { noor, mikaId } = await friends(device, newUser);
    const mine = await saved(noor);
    const own = await onStage(noor);
    const url = noor.page.url();

    for (const back of [() => noor.page.keyboard.press('Escape'), () => noor.page.goBack(), () => noor.page.reload()]) {
      expect(await visit(noor, mikaId)).toEqual({ ok: true });
      await expect(bar(noor)).toBeVisible();
      await back();
      await noor.page.waitForFunction(() => window.sprout?.account !== undefined);
      await expect(noor.page.locator('[data-ui="visit-bar"]')).toBeHidden();
      expect(await onStage(noor)).toEqual(own);
      expect(await saved(noor)).toBe(mine);
      expect(noor.page.url()).toBe(url);
    }
  });

  test('your session runs on, can be paused, and tells when it has bloomed', async ({ device, newUser }) => {
    const { noor, mikaId } = await friends(device, newUser);
    await noor.page.evaluate(() => {
      const s = window.sprout!;
      s.start(25, { speciesId: 'white-clover', slotId: s.placementOptions('white-clover')[0]!.id });
    });
    expect(await visit(noor, mikaId)).toEqual({ ok: true });
    await expect(pill(noor).getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(section(noor, 'session')).toBeVisible();
    await expect(noor.page.getByRole('button', { name: 'Plant another' })).toBeHidden();
    await expect(section(noor, 'plant')).toBeHidden();
    expect(await noor.page.evaluate(() => window.sprout!.plants.state().seedlings)).toEqual([]);
    await shoot(noor, 'session');
    await pill(noor).getByRole('button', { name: 'Pause' }).click();
    await pill(noor).getByRole('button', { name: 'Resume' }).click();

    const bloomed = await noor.page.evaluate(() => window.sprout!.completeSession()!.id);
    const toast = noor.page.locator('[data-ui="toast"]');
    await expect(toast).toContainText('Your white clover has bloomed.');
    expect(await onStage(noor), 'not in the friend’s garden').not.toContain(bloomed);
    await expect(section(noor, 'session')).toBeHidden();
    await shoot(noor, 'bloomed');
    await toast.getByRole('button', { name: 'Back to my garden' }).click();
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toContain(bloomed);
  });

  test('a planned session started from a visit goes home first', async ({ device, newUser }) => {
    const { noor, mikaId } = await friends(device, newUser);
    await noor.page.evaluate(() => {
      const s = window.sprout!;
      s.schedule.add({ name: 'Greek verbs' });
      s.schedule.jumpToDue();
    });
    expect(await visit(noor, mikaId)).toEqual({ ok: true });
    await noor.page.getByRole('button', { name: 'Start “Greek verbs”' }).first().click();
    await expect(noor.page.locator('dialog[data-dialog="planting"]')).toBeVisible();
    await expect(bar(noor)).toBeHidden();
    expect(await noor.page.evaluate(() => window.sprout!.visit.current())).toBeNull();
  });

  test('"Only me", a friendship that ended, and no connection say why; a visit under way stays', async ({ device, newUser }) => {
    const { mika, noor, mikaId } = await friends(device, newUser);
    const own = await onStage(noor);
    const forget = () => noor.page.evaluate(() => window.sprout!.advance(11 * 60_000)); // past the client's ten minutes

    expect(await visit(noor, mikaId)).toEqual({ ok: true });
    ok(await mika.page.evaluate(() => window.sprout!.account!.friends!.setVisibility('private')));
    await forget();
    expect(await visit(noor, mikaId)).toEqual({ ok: false, text: "Mika's garden is private right now." });
    await expect(bar(noor), 'the visit stays until left').toBeVisible();
    expect(await onStage(noor)).toHaveLength(7);
    await home(noor).click();
    expect(await onStage(noor)).toEqual(own);

    ok(await mika.page.evaluate(() => window.sprout!.account!.friends!.setVisibility('friends')));
    expect(await visit(noor, mikaId)).toEqual({ ok: true });
    await home(noor).click();
    const noorId = (await noor.status()).accountId!;
    ok(await mika.page.evaluate((id) => window.sprout!.account!.friends!.remove(id), noorId));
    await forget();
    expect(await visit(noor, mikaId)).toEqual({ ok: false, text: "Mika's garden is private right now." });

    await noor.context.setOffline(true);
    expect(await visit(noor, mikaId)).toEqual({ ok: false, text: "Can't load Mika's garden. Check your internet connection and try again." });
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toEqual(own);
  });
});
