import { mkdir } from 'node:fs/promises';
import { expect, ok, test, type Device } from './accounts-helpers';
import { act, panel, timer } from './ui-helpers';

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
    await resize(d, width, height);
    await ready();
    await d.page.screenshot({ path: `${shots}/${state}-${view}.png` });
  }
  await resize(d, 1280, 720);
}
/** The stage repaints a moment after the window changes: wait for its new size, then its painting. */
async function resize(d: Device, width: number, height: number): Promise<void> {
  await d.page.setViewportSize({ width, height });
  await d.page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>('#garden')!;
    return Math.abs(c.width - c.clientWidth * devicePixelRatio) <= 1 && Math.abs(c.height - c.clientHeight * devicePixelRatio) <= 1;
  });
  await painted(d);
}

const bar = (d: Device) => d.page.getByRole('region', { name: 'Visiting' });
const home = (d: Device) => bar(d).getByRole('button', { name: 'Back to my garden' });
const nav = (d: Device) => d.page.locator('[data-ui="nav"]');
const ownName = (d: Device) => d.page.locator('[data-ui="garden-name"]');
/** Their gardens: under the garden's name in the bar, as yours are under your own. */
const theirGardens = async (d: Device) => {
  const gardens = panel(d.page, 'visit');
  if (!(await gardens.isVisible())) await bar(d).locator('.visit-bar-name').click();
  await expect(gardens).toBeVisible();
  return gardens;
};
const card = (d: Device) => d.page.locator('[data-ui="plant-card"]');

/** The garden on view is painted and its fade is over. */
const painted = (d: Device) =>
  d.page.evaluate(async () => {
    await window.sprout!.ready();
    await window.sprout!.plantsReady();
    await window.sprout!.plants.settle();
    while (window.sprout!.scenery().fade > 0) await new Promise((r) => requestAnimationFrame(r));
  });
const onStage = async (d: Device) => {
  await painted(d);
  return d.page.evaluate(() => window.sprout!.plants.state().finished.map((p) => p.id));
};
/** The visitor's own garden as it is saved, but for the creatures seen and the tips learned at home. */
const saved = (d: Device) =>
  d.page.evaluate(() => {
    window.sprout!.flush();
    const { plants, pressed, session, waiting, log, stats, scenery } = JSON.parse(localStorage.getItem('studysprout:v1')!);
    return JSON.stringify({ plants, pressed, session, waiting, log, stats, scenery });
  });

async function named(d: Device, user: { name: string; password: string }, displayName: string): Promise<string> {
  ok(await d.create());
  ok(await d.claim(user));
  const me = ok(await d.page.evaluate((n) => window.sprout!.account!.friends!.setName(n), displayName));
  return me.friendCode!;
}

interface Pair {
  mika: Device;
  noor: Device;
}

/** Mika, with two gardens planted, and Noor, with one plant of her own: friends. */
async function friends(device: (o?: { label?: string }) => Promise<Device>, newUser: () => { name: string; password: string }, planted = true): Promise<Pair> {
  const mika = await device({ label: 'Mika' });
  const code = await named(mika, newUser(), 'Mika');
  if (planted) await mika.page.evaluate(() => {
    const s = window.sprout!;
    s.start(25, { speciesId: 'white-clover', slotId: s.placementOptions('white-clover')[0]!.id, taskName: 'Secret chemistry' });
    s.completeSession();
    s.addPlants(6, undefined, 'japanese-garden');
    s.addPlants(3, undefined, 'waterfall');
  });
  // a creature first seen meanwhile is saved a moment later, so `unsynced` may be true again
  expect(await mika.sync()).toMatchObject({ state: 'idle' });

  const noor = await device({ label: 'Noor' });
  await named(noor, newUser(), 'Noor');
  await noor.study();
  ok(await noor.page.evaluate((c) => window.sprout!.account!.friends!.sendRequest(c), code));
  const asked = await mika.page.evaluate(() => window.sprout!.account!.friends!.refresh());
  ok(await mika.page.evaluate((id) => window.sprout!.account!.friends!.accept(id), asked.incoming[0]!.id));
  await noor.page.evaluate(() => window.sprout!.account!.friends!.refresh());
  await noor.sync();
  await noor.page.evaluate(() => window.sprout!.plants.settle());
  return { mika, noor };
}

const list = (d: Device) => d.dialog('friends');
const row = (d: Device) => list(d).locator('[data-friend-id]');

/** Menu, Friends, *Visit*. */
async function press(d: Device): Promise<void> {
  if (!(await list(d).isVisible())) await d.choose('friends');
  await row(d).getByRole('button', { name: 'Visit Mika' }).click();
}
async function visit(d: Device): Promise<void> {
  await press(d);
  await expect(list(d)).toBeHidden();
  await expect(bar(d)).toBeFocused();
}
/** A press that leads nowhere: the reason is in the row, and the garden stays. */
async function refused(d: Device, text: string, shot: string): Promise<void> {
  await press(d);
  await expect(row(d)).toContainText(text);
  await expect(list(d)).toBeVisible();
  await shoot(d, shot);
  await d.page.keyboard.press('Escape');
  await expect(list(d)).toBeHidden();
}

test.describe('visiting a friend', () => {
  test.describe.configure({ timeout: shots ? 180_000 : 90_000 });

  test('their plants, their other garden and a plant card; the button goes home', async ({ device, newUser }) => {
    const { noor } = await friends(device, newUser);
    const mine = await saved(noor);
    const own = await onStage(noor);

    let answer!: () => void;
    const held = new Promise<void>((go) => (answer = go));
    await noor.context.route('**/v1/friends/*/garden', async (route) => (await held, route.fallback()));
    await press(noor);
    await expect(row(noor).getByRole('button', { name: 'Loading Mika' })).toBeVisible();
    await expect(noor.page.locator('[data-ui="visit-bar"]')).toBeHidden();
    // the client gives up after 8 s: no waiting for the painting behind the dialog here
    if (shots) await noor.page.screenshot({ path: `${shots}/loading.png` });
    answer();
    await expect(list(noor)).toBeHidden();
    await expect(bar(noor)).toBeFocused();
    await expect(bar(noor)).toContainText("You're visiting Mika's garden");
    const there = await onStage(noor);
    expect(there).toHaveLength(7);
    expect(there.some((id) => own.includes(id))).toBe(false);
    // nothing of your own stands on their garden: no timer without a session, no way into your panels
    for (const own of [timer(noor.page), nav(noor), ownName(noor)]) await expect(own).toBeHidden();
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
    await expect(card(noor)).not.toContainText(/Secret|chemistry|planted|minutes|study|\d{4}/i, { useInnerText: true });
    await expect(card(noor).getByRole('button', { name: 'Rename' })).toBeHidden();
    await shoot(noor, 'card', () =>
      noor.page.evaluate(async (id) => {
        window.sprout!.camera.openCard(id); // a card is placed for the window it is opened in
        await window.sprout!.camera.settle();
      }, clover),
    );
    // Esc closes the card first, and only the card
    await noor.page.keyboard.press('Escape');
    await expect(card(noor)).toBeHidden();
    await expect(bar(noor)).toBeVisible();

    // their other garden
    const theirs = await theirGardens(noor);
    await expect(theirs.getByRole('heading', { name: "Mika's garden" })).toBeVisible();
    await expect(theirs.locator('.garden-blurb')).toHaveText(['7 plants', '3 plants']);
    await theirs.locator('.garden-card[data-scenery="waterfall"]').click();
    await expect(theirs.locator('.garden-card[data-scenery="waterfall"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await onStage(noor)).toHaveLength(3);
    expect(await noor.page.evaluate(() => window.sprout!.scenery().viewed)).toBe('waterfall');
    // a picture waits for the whole world to be painted, in idle time: half a minute on a busy machine
    if (shots) await expect(theirs.locator('canvas[data-still="live"]')).toHaveCount(2, { timeout: 60_000 });
    await shoot(noor, 'gardens', async () => void (await theirGardens(noor)));

    await home(noor).click();
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toEqual(own);
    expect(await noor.page.evaluate(() => window.sprout!.scenery().viewed)).toBe('japanese-garden');
    await expect(theirs).toBeHidden();
    for (const own of [timer(noor.page), nav(noor), ownName(noor)]) await expect(own).toBeVisible();
    await expect(noor.page.locator('[data-ui="account"] button:focus')).toHaveCount(1);
    expect(await saved(noor), 'nothing of the visit is in the visitor’s own garden').toBe(mine);
  });

  test('Esc, the browser’s Back and a reload go home too, and the garden is as it was', async ({ device, newUser }) => {
    const { noor } = await friends(device, newUser);
    const mine = await saved(noor);
    const own = await onStage(noor);
    const url = noor.page.url();

    for (const back of [() => noor.page.keyboard.press('Escape'), () => noor.page.goBack(), () => noor.page.reload()]) {
      await visit(noor);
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
    const { noor } = await friends(device, newUser);
    await noor.page.evaluate(() => {
      const s = window.sprout!;
      s.start(25, { speciesId: 'white-clover', slotId: s.placementOptions('white-clover')[0]!.id });
      s.ui.quiet('shown'); // in focus the account button fades, and a faded one takes no click
    });
    await visit(noor);
    await expect(timer(noor.page)).toHaveAttribute('data-state', 'focus');
    await expect(act(noor.page, 'pause')).toBeVisible();
    await expect(act(noor.page, 'another')).toBeHidden();
    expect(await noor.page.evaluate(() => window.sprout!.plants.state().seedlings)).toEqual([]);
    await shoot(noor, 'session');
    await act(noor.page, 'pause').click();
    await expect(timer(noor.page)).toHaveAttribute('data-state', 'paused');
    await act(noor.page, 'resume').click();
    await expect(timer(noor.page)).toHaveAttribute('data-state', 'focus');

    const bloomed = await noor.page.evaluate(() => window.sprout!.completeSession()!.id);
    const toast = noor.page.locator('[data-ui="toast"]');
    await expect(toast).toContainText('Your white clover has bloomed.');
    expect(await onStage(noor), 'not in the friend’s garden').not.toContain(bloomed);
    await expect(timer(noor.page)).toBeHidden();
    await shoot(noor, 'bloomed');
    await toast.getByRole('button', { name: 'Back to my garden' }).click();
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toContain(bloomed);
  });

  test('a planned session that comes due during a visit is offered at home; a garden with nothing in it', async ({ device, newUser }) => {
    const { noor } = await friends(device, newUser, false);
    await noor.page.evaluate(() => {
      const s = window.sprout!;
      s.schedule.add({ name: 'Greek verbs' });
      s.schedule.jumpToDue();
    });
    await visit(noor);
    // your own plan is not told on their garden
    await expect(timer(noor.page)).toBeHidden();
    await shoot(noor, 'planned');
    await expect(await theirGardens(noor)).toContainText('No plants here yet.');
    await shoot(noor, 'empty', async () => void (await theirGardens(noor)));
    await home(noor).click();
    await expect(bar(noor)).toBeHidden();
    expect(await noor.page.evaluate(() => window.sprout!.visit.current())).toBeNull();
    // what she finished before the visit is told first
    await expect(timer(noor.page)).toHaveAttribute('data-state', 'done');
    await act(noor.page, 'close').click();
    await expect(timer(noor.page)).toHaveAttribute('data-state', 'due');
    await expect(timer(noor.page)).toContainText('Greek verbs');
    await act(noor.page, 'start-due').click();
    await expect(panel(noor.page, 'start').getByLabel('What are you studying?')).toHaveValue('Greek verbs');
  });

  test('"Only me", a friendship that ended, and no connection say why; a visit under way stays', async ({ device, newUser }) => {
    const { mika, noor } = await friends(device, newUser);
    const own = await onStage(noor);

    const gone = "Mika's garden is private right now.";
    await visit(noor);
    ok(await mika.page.evaluate(() => window.sprout!.account!.friends!.setVisibility('private')));
    await refused(noor, gone, 'private');
    await expect(bar(noor), 'the visit stays until left, and Esc closed only the list').toBeVisible();
    expect(await onStage(noor)).toHaveLength(7);
    await home(noor).click();
    expect(await onStage(noor)).toEqual(own);

    ok(await mika.page.evaluate(() => window.sprout!.account!.friends!.setVisibility('friends')));
    await noor.context.setOffline(true);
    await refused(noor, "Can't load Mika's garden. Check your internet connection and try again.", 'offline');
    await noor.context.setOffline(false);

    // the list was open when Mika removed Noor
    await noor.choose('friends');
    await noor.page.evaluate(() => window.sprout!.account!.friends!.whenIdle());
    const noorId = (await noor.status()).accountId!;
    ok(await mika.page.evaluate((id) => window.sprout!.account!.friends!.remove(id), noorId));
    await refused(noor, gone, 'removed');
    await expect(bar(noor)).toBeHidden();
    expect(await onStage(noor)).toEqual(own);
  });
});
