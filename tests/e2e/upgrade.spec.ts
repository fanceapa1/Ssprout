import type { Page } from '@playwright/test';
import type { GardenState } from '../../src/core/state';
import { expect, test } from './fixtures';
import { act, calmUiMotion, MIN, openNav, openSessions, panel, timer } from './ui-helpers';

/**
 * The first visit after the new UI is released: a garden saved by the version before it (schema v5, the
 * page with the dock and *Water the plant* on breaks) opens with nothing lost, its session goes on at the
 * right time, and its breaks run and water by themselves. The document below is written out as that
 * version saves it, with the times counted back from the page's own clock.
 */

const KEY = 'studysprout:v1';

/** Runs in the page before the app: the saved garden, once; `active` says where its running session is. */
function savedGarden(active: 'focus' | 'break'): void {
  if (localStorage.getItem('studysprout:v1')) return;
  const min = 60_000;
  const day = 24 * 60 * min;
  const now = Date.now();
  const pomodoro = { id: 'pomodoro', name: 'Pomodoro', blocks: [{ kind: 'focus', minutes: 30 }, { kind: 'break', minutes: 5 }, { kind: 'focus', minutes: 25 }] };
  const unbroken = (minutes: number) => ({ id: 'unbroken', name: 'Unbroken', blocks: [{ kind: 'focus', minutes }] });
  const session = (o: { id: string }) => ({
    goalMs: 60 * min, plan: pomodoro, sceneryId: 'japanese-garden', seed: 11, displacedPlantId: null, pausedAt: null, pausedTotalMs: 0, skippedMs: 0,
    weather: 'sun', waterings: [], focusWaterings: 1, ...o,
  });
  const inFocus = { id: 's-focus', taskName: 'Thermodynamics', speciesId: 'japanese-iris', slotId: 'shore-1', startedAt: now - 10 * min, activeSince: now - 10 * min };
  // 32 minutes in: two minutes into the break, which nobody has watered
  const inBreak = { id: 's-break', taskName: 'Kanji', speciesId: 'white-clover', slotId: 'meadow-3', startedAt: now - 32 * min, activeSince: now - 32 * min, focusWaterings: 4 };
  const sessions = {
    focus: { session: session(inFocus), left: session({ ...inBreak, startedAt: now - 50 * min, activeSince: now - 50 * min, pausedAt: now - 18 * min } as { id: string }) },
    break: { session: session(inBreak), left: null },
  }[active];
  const waiting = session({
    id: 's-waiting', taskName: 'Essay draft', goalMs: 50 * min, plan: unbroken(50), speciesId: 'susuki-grass', slotId: 'meadow-5',
    startedAt: now - 100 * min, activeSince: now - 100 * min, pausedAt: now - 80 * min,
  } as { id: string });
  const ended = (id: string, speciesId: string, slotId: string, taskName: string, daysAgo: number, minutes: number) => ({
    id, speciesId, sceneryId: 'japanese-garden', slotId, seed: 7 + daysAgo, taskName, startedAt: now - daysAgo * day - minutes * min, endedAt: now - daysAgo * day, minutes,
  });
  const grown = [
    ended('p-1', 'violet', 'meadow-1', 'Biology ch. 4', 9, 25),
    ended('p-2', 'japanese-iris', 'shore-2', 'Linear algebra', 4, 50),
    ended('p-3', 'white-clover', 'meadow-6', 'Vocabulary', 1, 25),
  ];
  const old = ended('p-0', 'violet', 'meadow-6', 'Flashcards', 12, 25);
  const log = (e: (typeof grown)[number], outcome = 'completed', focused = e.minutes) => ({
    id: e.id, outcome, taskName: e.taskName, speciesId: e.speciesId, sceneryId: e.sceneryId, slotId: e.slotId, seed: e.seed,
    plan: unbroken(e.minutes), goalMinutes: e.minutes, focusedMinutes: focused, startedAt: e.startedAt, endedAt: e.endedAt,
  });
  const tomorrow = new Date(now + day);
  const date = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const doc = {
    version: 5,
    createdAt: now - 14 * day,
    scenery: 'japanese-garden',
    plants: grown.map((e) => ({ id: e.id, speciesId: e.speciesId, sceneryId: e.sceneryId, slotId: e.slotId, seed: e.seed, plantedAt: e.startedAt, sessionMinutes: e.minutes, taskName: e.taskName, completedAt: e.endedAt })),
    pressed: [
      { id: 'p-0', speciesId: 'violet', sceneryId: 'japanese-garden', seed: old.seed, plantedAt: old.startedAt, removedAt: grown[2]!.endedAt, taskName: 'Flashcards' },
      { id: 'p-w', speciesId: 'violet', sceneryId: 'waterfall', seed: 3, plantedAt: now - 8 * day, removedAt: now - 7 * day, taskName: 'Greek verbs' },
    ],
    session: sessions.session,
    waiting: [...(sessions.left ? [waiting, sessions.left] : [waiting])],
    log: [log(old), log(grown[0]!), log(ended('c-1', 'lotus', 'water-1', 'Statistics', 6, 50), 'cancelled', 18), log(grown[1]!), log(grown[2]!)],
    schedules: [{ id: 'plan-1', name: 'Organic chemistry', date, time: '15:00', lengthMinutes: 50, planId: 'pomodoro', repeat: 'weekly', until: null, notes: {}, createdAt: now - 3 * day }],
    stats: { totalMinutes: 125, completed: 4, cancelled: 1 },
    faunaSeen: ['koi', 'white-butterfly'],
    tips: { task: 'seen', duration: 'seen', plan: 'seen', placement: 'seen', swap: 'seen', notifications: 'seen', water: 'seen', switch: 'seen', pressed: 'seen' },
    settings: { muted: true, lastGoalMinutes: 60, notifications: 'denied' },
  };
  localStorage.setItem('studysprout:v1', JSON.stringify(doc));
  sessionStorage.setItem('upgrade:doc', JSON.stringify(doc));
}

/** Opens the app on the saved garden; returns the document as it was before the app read it. */
async function openSaved(page: Page, active: 'focus' | 'break'): Promise<GardenState> {
  await page.addInitScript(savedGarden, active);
  await calmUiMotion(page);
  await page.goto('./?dev&uitime=0.02');
  await page.waitForFunction(() => window.sprout !== undefined);
  await page.evaluate(async () => {
    await window.sprout!.ready();
    window.sprout!.ui.quiet('shown');
  });
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('upgrade:doc')!) as GardenState);
}
const state = (page: Page) => page.evaluate(() => window.sprout!.state());

test.describe('a garden saved before the new UI', () => {
  test('opens with nothing lost, and is saved as the same kind of document', async ({ page }) => {
    const doc = await openSaved(page, 'focus');
    const now = await state(page);
    for (const part of ['version', 'createdAt', 'scenery', 'plants', 'pressed', 'waiting', 'log', 'schedules', 'stats', 'settings'] as const) expect(now[part], part).toEqual(doc[part]);
    // a watering of the focus time or a creature may have come in the first moments; nothing else moves
    expect({ ...now.session, focusWaterings: 0 }).toEqual({ ...doc.session, focusWaterings: 0 });
    expect(now.faunaSeen).toEqual(expect.arrayContaining(doc.faunaSeen));
    expect(now.tips).toMatchObject(doc.tips);
    // nothing was put aside as unreadable
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studysprout:corrupt:')))).toEqual([]);

    // every plant and seedling stands in the garden
    await page.evaluate(() => window.sprout!.plantsReady());
    const shown = await page.evaluate(() => {
      const s = window.sprout!.plants.state();
      return { finished: s.finished.map((p) => p.id).sort(), seedlings: s.seedlings.map((p) => p.id).sort() };
    });
    expect(shown).toEqual({ finished: ['p-1', 'p-2', 'p-3'], seedlings: ['s-break', 's-focus', 's-waiting'] });

    // and every part of it can be found: progress and the pressed flowers, the sessions, the plan
    const progress = await openNav(page, 'progress');
    await progress.getByRole('button', { name: 'All time' }).click();
    await expect(progress.locator('.progress-plant')).toHaveCount(3);
    await progress.locator('[data-act="pressed"]').click();
    await expect(progress.locator('.pressed-flower')).toHaveCount(2);
    const sessions = await openSessions(page);
    await expect(sessions.locator('li[data-session-id]')).toHaveCount(3);
    for (const name of ['Thermodynamics', 'Kanji', 'Essay draft']) await expect(sessions).toContainText(name);
    const tomorrow = doc.schedules[0]!.date;
    await page.evaluate((day) => {
      window.sprout!.calendar.setView('day');
      window.sprout!.calendar.go(day);
    }, tomorrow);
    await expect(await openNav(page, 'calendar')).toContainText('Organic chemistry');

    // what it writes back is still that document, and a reload reads it
    await page.evaluate(() => window.sprout!.flush());
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!) as GardenState, KEY);
    expect(saved.version).toBe(5);
    expect(saved.log).toEqual(doc.log);
    expect(saved.plants).toEqual(doc.plants);
  });

  test('its session goes on at the right time, and its break comes and is watered by itself', async ({ page }) => {
    await openSaved(page, 'focus');
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page).locator('.timer-task')).toHaveText('Thermodynamics');
    // ten of the first thirty minutes were over when the page opened
    await expect(timer(page).getByRole('timer')).toHaveText(/^(20:00|19:\d\d)$/);
    await expect(act(page, 'sessions')).toHaveText('2 waiting');

    await page.evaluate((ms) => window.sprout!.advance(ms), 20 * MIN);
    await expect(timer(page)).toHaveAttribute('data-state', 'break');
    await expect(timer(page).getByRole('button', { name: /water/i })).toHaveCount(0);
    await expect.poll(async () => (await state(page)).session?.waterings).toEqual([1]);
    await page.evaluate((ms) => window.sprout!.advance(ms), 5 * MIN);
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await page.evaluate((ms) => window.sprout!.advance(ms), 25 * MIN);
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    const after = await state(page);
    expect(after.plants.map((p) => p.id)).toEqual(['p-1', 'p-2', 'p-3', 's-focus']);
    expect(after.waiting.map((w) => w.id).sort()).toEqual(['s-break', 's-waiting']);
  });

  test('a session left in a break nobody watered: switched to, the break goes on and is watered by itself', async ({ page }) => {
    await openSaved(page, 'focus');
    await (await openSessions(page)).getByRole('button', { name: 'Switch to Kanji' }).click();
    await expect(panel(page, 'sessions')).toBeHidden();
    await expect(timer(page)).toHaveAttribute('data-state', 'break');
    // it waited with three of its five minutes left
    await expect(timer(page).getByRole('timer')).toHaveText(/^(3:00|2:\d\d)$/);
    await expect.poll(async () => (await state(page)).session?.waterings).toEqual([1]);
    await page.evaluate((ms) => window.sprout!.advance(ms), 3 * MIN);
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page).locator('.timer-task')).toHaveText('Kanji');
  });

  test('opened in the middle of a break nobody watered: it is watered by itself and ends on time', async ({ page }) => {
    await openSaved(page, 'break');
    await expect(timer(page)).toHaveAttribute('data-state', 'break');
    await expect(timer(page).getByRole('timer')).toHaveText(/^(3:00|2:\d\d)$/);
    await expect.poll(async () => (await state(page)).session?.waterings).toEqual([1]);
    await page.evaluate((ms) => window.sprout!.advance(ms), 3 * MIN);
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page).locator('.plan-bar')).toHaveAttribute('aria-label', /^Block 2 of 2\. /);
  });
});
