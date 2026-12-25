import type { Page } from '@playwright/test';
import { expect, openDev, test } from './fixtures';
import { MIN, openUi, reloadUi } from './ui-helpers';

/**
 * The calendar's panel and the plan editor inside it (SPEC §13, docs/systems/calendar.md): hours on a
 * desk, lists on a phone, repeats, what happens at a planned time, following now. Time moves with the
 * dev clock (`sprout.schedule.jumpToDue`, `jumpPast`, `advance`), never by sleeping.
 */

const cal = (page: Page) => page.locator('section[data-panel-id="calendar"] .calendar');
/** the plan editor, as the panel shows it */
const editor = (page: Page) => page.locator('section[data-panel-id="calendar"][data-view]');
/** the one timer block, where a planned session waits */
const timer = (page: Page) => page.locator('[data-ui="timer"]');
const showCalendar = (page: Page) => page.evaluate(() => (window.sprout!.ui as unknown as { openPanel(id: string): Promise<void> }).openPanel('calendar'));
const calState = (page: Page) => page.evaluate(() => window.sprout!.calendar.state()!);
/** The app clock's local day, `offsetDays` calendar days on (not 24 h steps: a daylight-saving day is 23 or 25 h). */
const dayKeyIn = (page: Page, offsetDays = 0) =>
  page.evaluate((o) => {
    const now = new Date(window.sprout!.now());
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o, 12);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, offsetDays);

async function openCalendar(page: Page, view: 'day' | 'week' | 'month' = 'day'): Promise<void> {
  await openUi(page);
  await page.evaluate((v) => window.sprout!.calendar.setView(v), view);
  await showCalendar(page);
  await expect(cal(page)).toBeVisible();
}

type Loc = ReturnType<Page['locator']>;

/** Choose a day in the editor's day picker (ADR 0192): open it, turn to the month, press the day. */
async function pickDay(sheet: Loc, date: string): Promise<void> {
  await sheet.locator('#sched-date').click();
  const panel = sheet.locator('#sched-date-panel');
  await expect(panel).toBeVisible();
  for (let i = 0; i < 24 && (await panel.locator(`button.pick-day[data-date="${date}"][data-other="false"]`).count()) === 0; i++) {
    await panel.getByRole('button', { name: 'Next month' }).click();
  }
  await panel.locator(`button.pick-day[data-date="${date}"][data-other="false"]`).click();
  await expect(panel).toBeHidden();
  await expect(sheet.locator('#sched-date')).toHaveAttribute('data-value', date);
}

/** Choose a time (`HH:MM`, minutes in fives) in the time picker, on either clock. */
async function pickTime(sheet: Loc, hhmm: string): Promise<void> {
  const [H, M] = hhmm.split(':').map(Number) as [number, number];
  await sheet.locator('#sched-time').click();
  const panel = sheet.locator('#sched-time-panel');
  await expect(panel).toBeVisible();
  const twelve = (await panel.locator('.pick-periods').count()) > 0;
  if (twelve) await panel.locator(`[data-period="${H >= 12 ? 'pm' : 'am'}"]`).click();
  await panel.locator(`[data-hour="${twelve ? ((H + 11) % 12) + 1 : H}"]`).click();
  await panel.locator(`[data-minute="${M}"]`).click();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(sheet.locator('#sched-time')).toHaveAttribute('data-value', hhmm);
}

/** Add a schedule due at the next minute and jump the dev clock to it; returns its occurrence key. */
async function dueNow(page: Page, input: Record<string, unknown> = {}): Promise<string> {
  return page.evaluate((i) => {
    const s = window.sprout!.schedule.add(i);
    if (!s) throw new Error('schedule not added');
    const o = window.sprout!.schedule.jumpToDue(s.id);
    if (!o) throw new Error('no occurrence');
    return o.key;
  }, input);
}

test.describe('calendar', () => {
  test('the week by default on a desk; toggle views, navigate, and the choice is remembered', async ({ page }) => {
    await openUi(page);
    await showCalendar(page);
    await expect(cal(page)).toHaveAttribute('data-view', 'week');
    await cal(page).getByRole('button', { name: 'Day', exact: true }).click();
    await expect(cal(page)).toHaveAttribute('data-view', 'day');
    await expect(cal(page).getByRole('button', { name: 'Day', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const today = await dayKeyIn(page);
    expect((await calState(page)).date).toBe(today);

    // a day back and forth, then Today
    await cal(page).getByRole('button', { name: 'Next day' }).click();
    expect((await calState(page)).date).toBe(await dayKeyIn(page, 1));
    await cal(page).getByRole('button', { name: 'Previous day' }).click();
    await cal(page).getByRole('button', { name: 'Previous day' }).click();
    expect((await calState(page)).date).toBe(await dayKeyIn(page, -1));
    await cal(page).getByRole('button', { name: 'Today' }).click();
    expect((await calState(page)).date).toBe(today);

    // the week: seven days, the week starting as the locale says
    await cal(page).getByRole('button', { name: 'Week', exact: true }).click();
    await expect(cal(page)).toHaveAttribute('data-view', 'week');
    let st = await calState(page);
    expect(st.days).toHaveLength(7);
    expect(st.days).toContain(today);
    expect(new Date(`${st.days[0]}T12:00`).getDay()).toBe(st.weekStartsOn);
    await expect(cal(page).locator('.cal-dayhead')).toHaveCount(7);
    const firstDay = st.days[0]!;
    await cal(page).getByRole('button', { name: 'Next week' }).click();
    st = await calState(page);
    expect(Math.round((new Date(`${st.days[0]}T12:00`).getTime() - new Date(`${firstDay}T12:00`).getTime()) / 86_400_000)).toBe(7);
    expect(st.days).not.toContain(today);

    // the month: a grid of whole weeks; pressing a day opens it
    await cal(page).getByRole('button', { name: 'Month', exact: true }).click();
    await expect(cal(page)).toHaveAttribute('data-view', 'month');
    const cells = cal(page).locator('.cal-day');
    expect((await cells.count()) % 7).toBe(0);
    await cal(page).getByRole('button', { name: 'Today' }).click();
    const tomorrow = await dayKeyIn(page, 1);
    await cal(page).locator(`.cal-day[data-date="${tomorrow}"]`).click();
    await expect(cal(page)).toHaveAttribute('data-view', 'day');
    expect((await calState(page)).date).toBe(tomorrow);

    // the last choice is remembered for this viewer
    await cal(page).getByRole('button', { name: 'Week', exact: true }).click();
    await reloadUi(page);
    await showCalendar(page);
    await expect(cal(page)).toHaveAttribute('data-view', 'week');
  });

  test('plan a session from the calendar; it shows, and a daily repeat shows on the following days', async ({ page }) => {
    await openCalendar(page);
    const tomorrow = await dayKeyIn(page, 1);
    await cal(page).getByRole('button', { name: 'Plan a session' }).click();
    const sheet = editor(page);
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('What will you study?').fill('Biology ch. 4');
    await pickDay(sheet, tomorrow);
    await pickTime(sheet, '09:30');
    await sheet.locator('[data-length="50"]').click();
    await sheet.locator('[data-plan-id="pomodoro"]').click();
    await sheet.locator('[data-repeat="daily"]').click();
    await sheet.getByRole('button', { name: 'Save plan' }).click();
    await expect(sheet).toHaveCount(0);

    const [s] = await page.evaluate(() => window.sprout!.schedule.list());
    expect(s).toMatchObject({ name: 'Biology ch. 4', date: tomorrow, time: '09:30', lengthMinutes: 50, planId: 'pomodoro', repeat: 'daily' });

    // not today; tomorrow and the day after, at 9:30
    expect((await calState(page)).items.filter((i) => i.kind === 'scheduled')).toEqual([]);
    for (const offset of [1, 2, 3]) {
      await cal(page).getByRole('button', { name: 'Next day' }).click();
      const block = cal(page).locator('.cal-block[data-kind="scheduled"]');
      await expect(block).toHaveCount(1);
      await expect(block).toHaveAttribute('data-status', 'upcoming');
      await expect(block).toContainText('Biology ch. 4');
      expect((await calState(page)).date).toBe(await dayKeyIn(page, offset));
    }
    // the week shows one a day from tomorrow
    await cal(page).getByRole('button', { name: 'Week', exact: true }).click();
    const week = await calState(page);
    expect(week.items.filter((i) => i.kind === 'scheduled').map((i) => i.date)).toEqual(week.days.filter((d) => d >= tomorrow));
  });

  test('pressing an empty time opens the editor with it; Back returns to the same day and hours', async ({ page }) => {
    await openCalendar(page);
    await cal(page).getByRole('button', { name: 'Next day' }).click();
    const col = cal(page).locator('.cal-col').first();
    // bring 14:00 into the timeline's window, then tap a little after it
    await cal(page).locator('.cal-timeline').evaluate((el) => (el.scrollTop = (13 / 24) * el.scrollHeight));
    const box = (await col.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * (14.2 / 24));
    const sheet = editor(page);
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('#sched-time')).toHaveAttribute('data-value', '14:00');
    await expect(sheet.locator('#sched-date')).toHaveAttribute('data-value', await dayKeyIn(page, 1));
    await expect(sheet.locator('[data-length="open"]')).toHaveAttribute('aria-checked', 'true');
    // a view inside the panel: Back leaves the day and the hours as they were
    await sheet.getByRole('button', { name: 'Back' }).click();
    await expect(sheet).toHaveCount(0);
    expect((await calState(page)).date).toBe(await dayKeyIn(page, 1));
    const after = (await col.boundingBox())!;
    expect(Math.abs(after.y - box.y)).toBeLessThan(2);
  });

  test('at the planned time the timer block offers Start; the start panel is prefilled; the bloom marks the plan done', async ({ page }) => {
    await openCalendar(page);
    // a fixed hour: from about 23:05 the 50 min session blooms on the next day (devlog 61)
    await page.evaluate(() => {
      window.sprout!.advanceTo('10:00');
      window.sprout!.calendar.go(window.sprout!.now());
    });
    const key = await dueNow(page, { name: 'Essay draft', lengthMinutes: 50, planId: 'pomodoro' });

    // it waits in the timer block; nothing starts on its own
    await expect(timer(page)).toHaveAttribute('data-state', 'due');
    await expect(timer(page)).toContainText('Essay draft');
    await expect(timer(page)).toContainText('50 min, Pomodoro');
    await page.evaluate((ms) => window.sprout!.advance(ms), 5 * MIN);
    expect(await page.evaluate(() => window.sprout!.sessions())).toEqual([]);
    await expect(timer(page)).toHaveAttribute('data-state', 'due');

    // one press: the start panel, prefilled with name, length and plan
    await timer(page).locator('[data-act="start-due"]').click();
    const start = page.locator('section[data-panel-id="start"]');
    await expect(start).toBeVisible();
    await expect(start.getByLabel('What are you studying?')).toHaveValue('Essay draft');
    await expect(start.locator('input.duration')).toHaveValue('50');
    await expect(start.locator('[data-plan-id="pomodoro"]')).toHaveAttribute('aria-checked', 'true');
    expect((await page.evaluate(() => window.sprout!.ui.state().draft)).link).toBeTruthy();

    // the plant and the spot are chosen now
    await start.locator('[data-species-id="fx-violet"]').click();
    await start.getByRole('button', { name: 'Choose a spot' }).click();
    await page.locator('button.marker[data-occupied="false"]').first().click();
    await page.locator('[data-ui="placement"] .begin').click();
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page)).toContainText('Essay draft');
    expect((await page.evaluate((k) => window.sprout!.schedule.get(k), key))!.status).toBe('started');

    // the calendar shows the session, linked to the plan
    await showCalendar(page);
    const linked = cal(page).locator(`.cal-block[data-occurrence="${key}"]`);
    await expect(linked).toHaveAttribute('data-kind', 'growing');
    await expect(linked).toHaveAttribute('data-occurrence-status', 'started');

    // it blooms: done as planned
    await page.evaluate(() => window.sprout!.completeSession());
    await page.evaluate(() => window.sprout!.ui.refresh());
    await expect(linked).toHaveAttribute('data-kind', 'session');
    await expect(linked).toHaveAttribute('data-status', 'completed');
    await expect(linked).toHaveAttribute('data-occurrence-status', 'done');
    await expect(linked).toHaveAttribute('aria-label', /as planned/);
    expect((await page.evaluate((k) => window.sprout!.schedule.get(k), key))!.status).toBe('done');
    await expect(cal(page).locator('.cal-block[data-kind="scheduled"]')).toHaveCount(0);
  });

  test('not started within its window, a plan passes quietly; "Not this time" lets one pass', async ({ page }) => {
    await openCalendar(page);
    // the window lasts an hour: from 23:00 on, passing it lands on tomorrow, whose day view does not
    // have today's plan (devlog 41)
    await jumpTo(page, 10);
    const key = await dueNow(page, { name: 'Reading', lengthMinutes: 25 });
    await expect(timer(page)).toHaveAttribute('data-state', 'due');
    await page.evaluate((k) => window.sprout!.schedule.jumpPast(k), key);
    await expect(timer(page)).not.toHaveAttribute('data-state', 'due');
    expect((await page.evaluate((k) => window.sprout!.schedule.get(k), key))!.status).toBe('missed');
    await page.evaluate(() => window.sprout!.calendar.go(window.sprout!.now()));
    const passed = cal(page).locator(`.cal-block[data-id="${key}"]`);
    await expect(passed).toHaveAttribute('data-status', 'missed');
    await expect(passed).toContainText('Passed');
    await expect(cal(page)).not.toContainText(/missed|streak|failed/i);

    const second = await dueNow(page, { name: 'Vocabulary' });
    await expect(timer(page)).toContainText('Vocabulary');
    await timer(page).locator('[data-act="dismiss-due"]').click();
    await expect(timer(page)).not.toHaveAttribute('data-state', 'due');
    expect((await page.evaluate((k) => window.sprout!.schedule.get(k), second))!.status).toBe('dismissed');
  });

  test('a plan that comes due during a session waits until it is over', async ({ page }) => {
    await openCalendar(page);
    await page.evaluate(() => window.sprout!.startSessions(3, 25));
    await dueNow(page, { name: 'Physics' });
    // nothing on the garden but the running session
    await expect(timer(page)).toHaveAttribute('data-state', 'focus');
    await expect(timer(page)).not.toContainText('Physics');
    // the calendar has it, ready to start
    await page.evaluate(() => window.sprout!.calendar.go(window.sprout!.now()));
    await expect(cal(page).locator('.cal-block[data-status="due"]')).toHaveAttribute('aria-label', /^Physics, Planned for .*, ready to start/);
    // two waiting sessions leave room: once the running one is over, Start is offered
    await page.evaluate(() => window.sprout!.cancel());
    await expect(timer(page)).toHaveAttribute('data-state', 'due');
    await expect(timer(page).locator('[data-act="start-due"]')).toBeVisible();
  });

  test('a plan that comes due while Done still shows is offered there, and stays after Close', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.startSessions(1, 25));
    await page.evaluate(() => window.sprout!.completeSession());
    await page.evaluate(() => window.sprout!.ui.refresh());
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    await dueNow(page, { name: 'Physics' });
    await expect(timer(page)).toHaveAttribute('data-state', 'done');
    await timer(page).getByRole('button', { name: 'Start Physics' }).click();
    const start = page.locator('section[data-panel-id="start"]');
    await expect(start.getByLabel('What are you studying?')).toHaveValue('Physics');
    await page.keyboard.press('Escape');
    await expect(start).toBeHidden();
    await timer(page).getByRole('button', { name: 'Close' }).click();
    await expect(timer(page)).toHaveAttribute('data-state', 'due');
    await expect(timer(page)).toContainText('Physics');
  });

  for (const running of [0, 1, 3]) {
    test(`a visitor who opens the page while planned sessions are due finds the controls (${running} in progress)`, async ({ page }) => {
      await openDev(page);
      await page.evaluate((n) => {
        const s = window.sprout!;
        s.reset();
        if (n) s.startSessions(n, 25);
        // due since 40 minutes and since a minute ago, by the real clock the visitor's page reads
        for (const [name, minutes] of [['Essay draft', 40], ['Kanji', 1]] as const) {
          const at = new Date(Date.now() - minutes * 60_000);
          const two = (v: number) => String(v).padStart(2, '0');
          const date = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
          s.schedule.add({ name, date, time: `${two(at.getHours())}:${two(at.getMinutes())}`, lengthMinutes: 50 });
        }
        s.flush();
      }, running);

      await page.goto('./');
      const nav = page.getByRole('button', { name: 'Calendar', exact: true });
      await expect(nav).toBeVisible();
      if (running) {
        // the running session keeps the timer; the plans wait in the calendar
        await expect(timer(page)).toHaveAttribute('data-state', 'focus');
        await expect(timer(page)).not.toContainText(/Essay draft|Kanji/);
        await nav.click();
        await expect(cal(page)).toBeVisible();
        return;
      }
      await expect(timer(page)).toHaveAttribute('data-state', 'due');
      const first = (await timer(page).innerText()).includes('Essay draft') ? 'Essay draft' : 'Kanji';
      const second = first === 'Kanji' ? 'Essay draft' : 'Kanji';
      await timer(page).locator('[data-act="start-due"]').click();
      const start = page.locator('section[data-panel-id="start"]');
      await expect(start.getByLabel('What are you studying?')).toHaveValue(first);
      await page.keyboard.press('Escape');
      await expect(start).toBeHidden();
      await timer(page).locator('[data-act="dismiss-due"]').click();
      await expect(timer(page)).toContainText(second);
      await expect(timer(page)).toHaveAttribute('data-state', 'due');
    });
  }

  test('edit only this one, or this and all later ones; remove', async ({ page }) => {
    await openCalendar(page);
    const today = await dayKeyIn(page);
    await page.evaluate((date) => window.sprout!.schedule.add({ name: 'Kanji', date, time: '20:00', repeat: 'daily' }), await dayKeyIn(page, 1));
    await cal(page).getByRole('button', { name: 'Next day' }).click();
    const sheet = editor(page);

    // only this one: tomorrow moves to 21:15, the day after keeps 20:00
    await cal(page).locator('.cal-block[data-kind="scheduled"]').click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('What will you study?')).toHaveValue('Kanji');
    await pickTime(sheet, '21:15');
    await sheet.getByRole('button', { name: 'Save plan' }).click();
    await expect(sheet.locator('.sched-question')).toHaveText('Change only this one, or this and all later ones?');
    await sheet.getByRole('button', { name: 'Only this one' }).click();
    await expect(sheet).toHaveCount(0);
    const times = await page.evaluate(
      ([a, b]) => window.sprout!.schedule.occurrences(a, b).map((o) => `${o.date} ${o.time}`),
      [today, await dayKeyIn(page, 4)],
    );
    expect(times).toEqual([`${await dayKeyIn(page, 1)} 21:15`, `${await dayKeyIn(page, 2)} 20:00`, `${await dayKeyIn(page, 3)} 20:00`]);

    // remove this and all later ones from the day after tomorrow
    await cal(page).getByRole('button', { name: 'Next day' }).click();
    await cal(page).locator('.cal-block[data-kind="scheduled"]').click();
    await sheet.getByRole('button', { name: 'Remove' }).click();
    await sheet.getByRole('button', { name: 'This and later ones' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(cal(page).locator('.cal-block[data-kind="scheduled"]')).toHaveCount(0);
    const left = await page.evaluate(([a, b]) => window.sprout!.schedule.occurrences(a, b).map((o) => o.date), [today, await dayKeyIn(page, 9)]);
    expect(left).toEqual([await dayKeyIn(page, 1)]);
  });

  test('one quiet tip points at Plan a session after a first bloom, and retires once a session is planned', async ({ page }) => {
    await openCalendar(page);
    const tips = () => page.evaluate(() => window.sprout!.ui.state().tips);
    expect(await tips()).not.toContain('schedule');
    await page.evaluate(() => {
      window.sprout!.start(25, { taskName: 'First', speciesId: 'fx-violet' });
      window.sprout!.completeSession();
    });
    await showCalendar(page);
    await expect.poll(tips).toEqual(['schedule']);
    await expect(page.locator('.tip')).toContainText('Plan a time to study.');
    await page.evaluate(() => window.sprout!.schedule.add({ name: 'Next' }));
    await expect.poll(tips).not.toContain('schedule');
    expect(await page.evaluate(() => window.sprout!.state().tips.schedule)).toBe('seen');
  });

  test('past sessions show in the calendar: grown with their plant, ended early in a word', async ({ page }) => {
    await openCalendar(page);
    // 31 minutes of sessions: from 23:29 on they would end tomorrow, away from the day shown (devlog 41)
    await jumpTo(page, 10);
    await page.evaluate(() => {
      window.sprout!.start(25, { taskName: 'Bloomed', speciesId: 'fx-violet' });
      window.sprout!.completeSession();
      window.sprout!.start(25, { taskName: 'Ended', speciesId: 'fx-violet' });
      window.sprout!.advance(6 * 60_000);
      window.sprout!.cancel();
      window.sprout!.calendar.go(window.sprout!.now());
    });
    const bloomed = cal(page).locator('.cal-block[data-kind="session"][data-status="completed"]');
    await expect(bloomed).toContainText('Bloomed');
    await expect(bloomed).toContainText('Wood Violet');
    await expect(cal(page).locator('.cal-block[data-status="cancelled"]')).toContainText('Ended');
    await expect(cal(page).locator('.cal-block[data-status="cancelled"]')).toContainText('Ended early');
  });
});

test.describe('calendar · notification', () => {
  test('the scheduled time brings a soft notification while the page is in the background', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __vis: string; __notes: string[] };
      w.__vis = 'visible';
      w.__notes = [];
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => w.__vis });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' });
      Document.prototype.hasFocus = () => w.__vis === 'visible';
      if (typeof ServiceWorkerRegistration !== 'undefined') {
        ServiceWorkerRegistration.prototype.showNotification = async (title: string) => void w.__notes.push(title);
      }
      class FakeNotification {
        static permission = 'granted';
        static requestPermission = () => Promise.resolve('granted');
        onclick = null;
        constructor(title: string) {
          w.__notes.push(title);
        }
        close() {}
      }
      Object.defineProperty(window, 'Notification', { configurable: true, value: FakeNotification });
    });
    await openCalendar(page);
    await page.evaluate(() => window.sprout!.setState({ settings: { ...window.sprout!.state().settings, notifications: 'granted' } }));
    await page.evaluate(() => ((window as unknown as { __vis: string }).__vis = 'hidden'));
    await dueNow(page, { name: 'Essay draft' });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __notes: string[] }).__notes)).toEqual(['Time for Essay draft.']);
    expect(await page.evaluate(() => window.sprout!.widget.lastNotification())).toEqual({ kind: 'scheduled', decision: 'notify' });
    await page.evaluate(() => ((window as unknown as { __vis: string }).__vis = 'visible'));
    await expect(timer(page)).toContainText('Essay draft');
  });
});

test.describe('calendar · phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('lists and a month, nothing wider than the screen, the button in reach', async ({ page }) => {
    await openUi(page);
    await page.evaluate(() => window.sprout!.schedule.demo());
    await showCalendar(page);
    // the day is what a phone opens on
    await expect(cal(page)).toHaveAttribute('data-view', 'day');
    await expect(cal(page).locator('.cal-timeline')).toHaveCount(0);
    for (const view of ['Day', 'Week', 'Month'] as const) {
      await cal(page).getByRole('button', { name: view, exact: true }).tap();
      const over = await page.evaluate(() => {
        const body = document.querySelector('.calendar')!.parentElement!;
        return { doc: document.documentElement.scrollWidth - window.innerWidth, panel: body.scrollWidth - body.clientWidth };
      });
      expect(over, view).toEqual({ doc: 0, panel: 0 });
      const plan = cal(page).getByRole('button', { name: 'Plan a session' });
      await expect(plan).toBeInViewport({ ratio: 1 });
      expect((await plan.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // a day of the month opens its list
    const today = await dayKeyIn(page);
    await cal(page).locator(`.cal-day[data-date="${today}"]`).tap();
    await expect(cal(page).locator('.cal-chip[aria-pressed="true"]')).toHaveAttribute('data-date', today);
    await expect(cal(page).locator('.cal-row').first()).toBeVisible();
  });

  test('planning is a view, its pickers views inside it; Back returns to the same day', async ({ page }) => {
    await openUi(page);
    await jumpTo(page, 10);
    await showCalendar(page);
    const day = await dayKeyIn(page, 1);
    await cal(page).getByRole('button', { name: 'Next week' }).tap();
    await cal(page).getByRole('button', { name: 'Today' }).tap();
    await cal(page).getByRole('button', { name: 'Plan a session' }).tap();
    await editor(page).getByLabel('What will you study?').fill('On the bus');
    await pickDay(editor(page), day);
    await pickTime(editor(page), '08:15');
    await editor(page).getByRole('button', { name: 'Save plan' }).tap();
    await expect(editor(page)).toHaveCount(0);
    // saved for tomorrow: tomorrow, with the focus on the plan
    expect((await calState(page)).date).toBe(day);
    const row = cal(page).locator('button.cal-row');
    await expect(row).toContainText('On the bus');
    await expect(row).toBeFocused();
    await row.tap();
    await editor(page).getByRole('button', { name: 'Back' }).tap();
    expect((await calState(page)).date).toBe(day);
    await expect(row).toBeFocused();
  });
});

test.describe('calendar · a phone shows where it is and what was saved', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, locale: 'en-US' });

  /** A Thursday at 10:00, with a month of history and a week full of plans. */
  async function thursday(page: Page): Promise<string> {
    await openUi(page);
    await jumpTo(page, 10);
    await page.evaluate(() => {
      const s = window.sprout!;
      s.advance(((4 - new Date(s.now()).getDay() + 7) % 7) * 86_400_000);
      s.schedule.fillHistory(10);
    });
    await jumpTo(page, 10);
    const today = await dayKeyIn(page);
    await page.evaluate((date) => {
      for (const time of ['07:00', '08:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']) window.sprout!.schedule.add({ name: 'Reading', date, time, repeat: 'daily' });
    }, today);
    return today;
  }
  /** the row stands whole between the bar and the button */
  const clear = (page: Page) =>
    page.evaluate(() => {
      const box = (sel: string) => document.querySelector(`section[data-panel-id="calendar"] ${sel}`)!.getBoundingClientRect();
      const row = document.activeElement!.getBoundingClientRect();
      const top = Math.max(box('.cal-bar').bottom, box('.shell-body').top);
      return row.height > 0 && row.top >= top && row.bottom <= box('.cal-add').top;
    });

  for (const [width, height] of [[390, 844], [360, 640]] as const) {
    test(`the week opens at today and a saved plan is brought into view (${width}×${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const today = await thursday(page);
      await showCalendar(page);
      await cal(page).getByRole('button', { name: 'Week', exact: true }).tap();
      const gap = () =>
        page.evaluate((d) => {
          const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
          return Math.round(top(`.cal-weekday[data-date="${d}"]`).top - top('.cal-bar').bottom);
        }, today);
      expect(Math.abs(await gap())).toBeLessThanOrEqual(1);
      // another week starts at its first day, and Today is still in reach
      await cal(page).getByRole('button', { name: 'Next week' }).tap();
      expect(await page.evaluate(() => document.querySelector('.cal-panel')!.scrollTop)).toBe(0);
      await cal(page).getByRole('button', { name: 'Today' }).tap();
      expect(Math.abs(await gap())).toBeLessThanOrEqual(1);

      for (const view of ['Week', 'Day'] as const) {
        await cal(page).getByRole('button', { name: view, exact: true }).tap();
        await cal(page).getByRole('button', { name: 'Plan a session' }).tap();
        await editor(page).getByLabel('What will you study?').fill(`New in ${view}`);
        await pickTime(editor(page), '20:15');
        await editor(page).getByRole('button', { name: 'Save plan' }).tap();
        await expect(cal(page).locator('button.cal-row', { hasText: `New in ${view}` })).toBeFocused();
        await expect.poll(() => clear(page), view).toBe(true);
      }
    });
  }

  test('with reduced motion the list does not glide to a saved plan', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const w = window as unknown as { glides: number };
      w.glides = 0;
      const own = Element.prototype.scrollTo as (o?: ScrollToOptions) => void;
      Element.prototype.scrollTo = function (this: Element, o?: ScrollToOptions) {
        if (o?.behavior === 'smooth') w.glides++;
        own.call(this, o);
      } as typeof Element.prototype.scrollTo;
    });
    await thursday(page);
    await showCalendar(page);
    await cal(page).getByRole('button', { name: 'Plan a session' }).tap();
    await pickTime(editor(page), '20:15');
    await editor(page).getByRole('button', { name: 'Save plan' }).tap();
    await expect.poll(() => clear(page)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { glides: number }).glides)).toBe(0);
  });

  test('the editor’s day keeps its number at every phone width', async ({ page }) => {
    await openUi(page);
    await showCalendar(page);
    await cal(page).getByRole('button', { name: 'Plan a session' }).tap();
    const { year, date } = await page.evaluate(() => {
      const y = new Date(window.sprout!.now()).getFullYear();
      return { year: y, date: `${y}-12-24` };
    });
    await pickDay(editor(page), date);
    const value = editor(page).locator('#sched-date .pick-value');
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await value.innerText(), `${year} at ${width}`).toMatch(/^\w{3}, Dec 24$/);
      const cut = await editor(page).locator('#sched-date').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(cut, `${width}`).toBeLessThanOrEqual(0);
    }
  });
});

/** Rects of the week's blocks and of the words showing in them, per day column. */
function weekBlocks(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.cal-cols[data-days="7"] .cal-col')].map((col) => ({
      date: col.dataset.date!,
      blocks: [...col.querySelectorAll<HTMLElement>('.cal-block')].map((b) => {
        const r = (el: Element) => {
          const x = el.getBoundingClientRect();
          return { left: x.left, top: x.top, right: x.right, bottom: x.bottom, height: x.height };
        };
        const words = [...b.querySelectorAll<HTMLElement>('span')].filter((s) => getComputedStyle(s).display !== 'none');
        // a word whose letters stand on two lines
        const text = b.querySelector('.cal-block-title')!.firstChild!;
        const broken = [...text.textContent!.matchAll(/\S+/g)].find((m) => {
          const range = document.createRange();
          range.setStart(text, m.index);
          range.setEnd(text, m.index + m[0].length);
          return new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size > 1;
        });
        return { id: b.dataset.id!, name: b.getAttribute('aria-label'), broken: broken?.[0] ?? null, box: r(b), words: words.map((s) => ({ text: s.textContent ?? '', box: r(s) })) };
      }),
    })),
  );
}

test.describe('calendar · week layout (ADR 0183)', () => {
  test.use({ locale: 'en-US', viewport: { width: 1440, height: 900 } });

  test('concurrent blocks share the column, no words are cut or crossed by the now line, a narrow block reads whole on hover', async ({ page }) => {
    await openUi(page);
    await page.evaluate(async () => {
      window.sprout!.schedule.demo();
      // three plants growing at once, from the planned time on: the busiest moment of the week
      window.sprout!.startSessions(3, 50);
      const now = new Date(window.sprout!.now());
      const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      for (const [name, time] of [['Piano', '05:00'], ['Thermodynamics', '05:10'], ['Statistics', '05:20'], ['Electrodynamics', '02:00']]) {
        window.sprout!.schedule.add({ name, date, time, lengthMinutes: 50 });
      }
      window.sprout!.calendar.setView('week');
      window.sprout!.calendar.go(window.sprout!.now());
    });
    await showCalendar(page);
    const days = await weekBlocks(page);
    expect(days).toHaveLength(7);
    const problems: string[] = [];
    const overlap = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    let count = 0;
    for (const d of days) {
      for (const [i, a] of d.blocks.entries()) {
        count++;
        // whole lines only; one too narrow for words still has its name for a screen reader
        if (!a.name) problems.push(`${d.date} ${a.id}: no name`);
        if (a.broken) problems.push(`${d.date} ${a.id}: "${a.broken}" breaks inside a word`);
        for (const w of a.words) {
          if (w.box.bottom > a.box.bottom + 0.5) problems.push(`${d.date} ${a.id}: "${w.text}" is cut`);
          if (/AM|PM/.test(w.text)) problems.push(`${d.date} ${a.id}: long time "${w.text}"`);
        }
        for (const b of d.blocks.slice(i + 1)) {
          // blocks share the column side by side: never drawn over each other (2 px of soft edges allowed)
          if (overlap(a.box, b.box) > 2 * Math.min(a.box.height, b.box.height)) problems.push(`${d.date}: ${a.id} over ${b.id}`);
        }
      }
    }
    expect(count).toBeGreaterThan(10);
    expect(problems).toEqual([]);

    // the now line lies behind the blocks: what is seen at its place in a block is the block
    const crossed = await page.evaluate(() => {
      const line = document.querySelector<HTMLElement>('.cal-now')!;
      line.scrollIntoView({ block: 'center' }); // the week opens on its earliest plan
      const y = line.getBoundingClientRect().top + 1;
      return [...line.parentElement!.querySelectorAll('.cal-block')].filter((b) => {
        const r = b.getBoundingClientRect();
        if (y <= r.top || y >= r.bottom) return false;
        return document.elementFromPoint((r.left + r.right) / 2, y)?.closest('.cal-block') !== b || getComputedStyle(b).backgroundColor.startsWith('rgba');
      }).length;
    });
    expect(crossed).toBe(0);

    // today has a plan and three sessions at once: the narrowest blocks; hovered, one grows to read
    const narrow = cal(page).locator('.cal-col[data-today="true"] .cal-block[data-narrow]').first();
    await expect(narrow).toBeVisible();
    const before = (await narrow.boundingBox())!;
    await narrow.hover();
    await expect.poll(async () => (await narrow.boundingBox())!.width).toBeGreaterThan(Math.max(before.width + 20, 150));
    const grown = (await narrow.boundingBox())!;
    const timeline = (await cal(page).locator('.cal-timeline').boundingBox())!;
    // it stays inside the timeline (the end of the week grows to the left)
    expect(grown.x).toBeGreaterThanOrEqual(timeline.x - 1);
    expect(grown.x + grown.width).toBeLessThanOrEqual(timeline.x + timeline.width + 1);
  });

  test('the week starts on Sunday in en-US', async ({ page }) => {
    await openCalendar(page, 'week');
    const st = await calState(page);
    expect(st.weekStartsOn).toBe(0);
    expect(new Date(`${st.days[0]}T12:00`).getDay()).toBe(0);
    await expect(cal(page).locator('.cal-dayhead-name').first()).toHaveText('Sun');
  });
});

test.describe('calendar · week start elsewhere', () => {
  test.use({ locale: 'en-GB' });

  test('the week starts on Monday in en-GB (the locale decides, deliberately)', async ({ page }) => {
    await openCalendar(page, 'week');
    const st = await calState(page);
    expect(st.weekStartsOn).toBe(1);
    expect(new Date(`${st.days[0]}T12:00`).getDay()).toBe(1);
    await expect(cal(page).locator('.cal-dayhead-name').first()).toHaveText('Mon');
    // and the month grid follows the same week
    await page.evaluate(() => window.sprout!.calendar.setView('month'));
    const first = await cal(page).locator('.cal-day').first().getAttribute('data-date');
    expect(new Date(`${first}T12:00`).getDay()).toBe(1);
  });
});

/** Jump the dev clock forward to the next `hour`:00 local time (today or tomorrow, daylight saving included). */
const jumpTo = (page: Page, hour: number) => page.evaluate((t) => window.sprout!.advanceTo(t), `${String(hour).padStart(2, '0')}:00`);
/** The hours' scroller has stopped moving (no glide in progress) for a few frames. */
const hoursAtRest = (page: Page) =>
  page.evaluate(async () => {
    const tl = document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline');
    if (!tl) return true;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const a = tl.scrollTop;
    for (let i = 0; i < 6; i++) await frame();
    return a === tl.scrollTop;
  });
/** Where now sits in the hours' window: 0 at its top, 1 at its bottom. */
const nowInWindow = (page: Page) =>
  page.evaluate(() => {
    const tl = document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline')!;
    const line = tl.querySelector<HTMLElement>('.cal-now');
    if (!line) return null;
    const t = tl.getBoundingClientRect();
    return (line.getBoundingClientRect().top - t.top) / t.height;
  });
const hoursTop = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline')!.scrollTop);

test('calendar · the week opens with now in sight in the evening', async ({ page }) => {
  await openCalendar(page);
  await page.evaluate(() => {
    const s = window.sprout!;
    s.ui.closePanel();
    s.advanceTo('21:50');
    const now = new Date(s.now());
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    s.schedule.add({ name: 'Past papers', date, time: '08:00', lengthMinutes: 50 });
    s.calendar.setView('week');
  });
  await showCalendar(page);
  await expect.poll(() => nowInWindow(page)).toBeGreaterThan(0);
  expect(await nowInWindow(page)).toBeLessThan(1);
});

/** Open today's hours, as "Today" would; they follow now. */
async function showToday(page: Page): Promise<void> {
  await showCalendar(page);
  await page.evaluate(() => {
    window.sprout!.calendar.setView('day');
    window.sprout!.calendar.go(window.sprout!.now());
  });
  await expect(cal(page)).toBeVisible();
  expect((await calState(page)).follow).toBe(true);
}

test.describe('calendar · the day follows now (ADR 0191)', () => {
  async function openAt(page: Page, hour: number): Promise<void> {
    await openUi(page);
    // the jump starts a glide when the day view was already following; it may still be gliding
    // when the view is drawn afresh (that no longer stops the following: ADR 0210, devlog 33)
    await jumpTo(page, hour);
    await showToday(page);
  }

  test('while the tab stays open the now line and the window keep up, gliding', async ({ page }) => {
    await openAt(page, 9);
    const top0 = await hoursTop(page);
    const at0 = (await nowInWindow(page))!;
    expect(at0).toBeGreaterThan(0);
    expect(at0).toBeLessThan(0.5);
    // a few hours later (a long-open tab): the window has moved on with now
    await page.evaluate(() => window.sprout!.advance(5 * 3_600_000));
    await expect.poll(() => hoursTop(page)).toBeGreaterThan(top0 + 50);
    await expect.poll(async () => (await nowInWindow(page))!).toBeLessThan(0.5);
    expect((await nowInWindow(page))!).toBeGreaterThan(0);
    expect((await calState(page)).follow).toBe(true);
  });

  test('once the hours are scrolled by hand, they stay where they were put (the now line still moves)', async ({ page }) => {
    await openAt(page, 9);
    const tl = cal(page).locator('.cal-timeline');
    const box = (await tl.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -200);
    await expect.poll(async () => (await calState(page)).follow).toBe(false);
    // the wheel's own scroll animation settles where it was put
    await expect.poll(() => hoursAtRest(page)).toBe(true);
    const top = await hoursTop(page);
    const line0 = await page.evaluate(() => document.querySelector<HTMLElement>('.cal-now')!.style.top);
    await page.evaluate(() => window.sprout!.advance(5 * 3_600_000));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await hoursTop(page)).toBe(top);
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('.cal-now')!.style.top)).not.toBe(line0);
    // "Today" follows again
    await cal(page).getByRole('button', { name: 'Today' }).click();
    await expect.poll(async () => (await calState(page)).follow).toBe(true);
  });

  test('past midnight the day view turns to the new day, still following', async ({ page }) => {
    await openAt(page, 23);
    const before = (await calState(page)).date;
    await page.evaluate(() => window.sprout!.advance(90 * 60_000));
    await expect.poll(async () => (await calState(page)).date).not.toBe(before);
    expect((await calState(page)).date).toBe(await dayKeyIn(page));
    expect((await calState(page)).follow).toBe(true);
    const at = (await nowInWindow(page))!;
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(0.5);
  });
});

test.describe('calendar · a daylight-saving day (ADR 0210)', () => {
  // the clocks go back on Sunday 25 Oct 2026 (02:00 BST → 01:00 GMT): a 25-hour day
  test.use({ timezoneId: 'Europe/London' });

  /**
   * Jump the dev clock forward to `hhmm` on the next autumn change, the last Sunday of October
   * (25 Oct 2026; a later run lands on a later year's), built from the date so it is the wall time.
   * Returns that day's key and its length in hours.
   */
  const toAutumnChange = (page: Page, hhmm: string) =>
    page.evaluate((t) => {
      const [h, m] = t.split(':').map(Number) as [number, number];
      const now = window.sprout!.now();
      for (let y = new Date(now).getFullYear(); ; y++) {
        const day = 31 - new Date(y, 9, 31, 12).getDay();
        const at = new Date(y, 9, day, h, m).getTime();
        if (at < now) continue;
        window.sprout!.advance(at - now);
        const hours = (new Date(y, 9, day + 1).getTime() - new Date(y, 9, day).getTime()) / 3_600_000;
        return { date: `${y}-10-${day}`, hours };
      }
    }, hhmm);

  /** The now line, the hour labels and the window, in the page. */
  const face = (page: Page) =>
    page.evaluate(() => {
      const tl = document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline')!;
      const grid = tl.querySelector<HTMLElement>('.cal-grid')!;
      const line = tl.querySelector<HTMLElement>('.cal-now')!;
      const at = new Date(window.sprout!.now());
      // the 9 o'clock label sits at 9/24 of the face, as the now line at 9:00 should
      const nine = tl.querySelectorAll<HTMLElement>('.cal-hour')[8]!;
      return {
        nineAt: (parseFloat(nine.style.top) / 100) * 24,
        // the hour the now line is drawn at on the face, and the hour the clock reads
        lineAt: (parseFloat(line.style.top) / 100) * 24,
        clockAt: at.getHours() + at.getMinutes() / 60 + at.getSeconds() / 3600,
        clockHour: at.getHours(),
        // now's distance below the window's top, against the 90-minute lead it opens with (px)
        below: line.getBoundingClientRect().top - tl.getBoundingClientRect().top,
        lead: (grid.offsetHeight * 90) / 1440,
      };
    });

  async function openOnTheChange(page: Page, hhmm: string): Promise<string> {
    await openUi(page);
    const day = await toAutumnChange(page, hhmm);
    expect(day.hours).toBe(25);
    await showToday(page);
    expect((await calState(page)).date).toBe(day.date);
    return day.date;
  }

  test('the day opens at the hour the clock reads, with the now line on that hour', async ({ page }) => {
    await openOnTheChange(page, '09:00');
    const f = await face(page);
    expect(f.clockHour).toBe(9);
    expect(f.nineAt).toBe(9);
    expect(f.lineAt).toBeCloseTo(f.clockAt, 1); // 9:00, not 9:36 (10 h of a 25 h day)
    // opened an hour and a half before now, as on any other day (not 8:30 for 10 h after midnight)
    expect(Math.abs(f.below - f.lead)).toBeLessThan(3);
  });

  test('later in the day the now line stays on the clock’s hour and the window keeps up', async ({ page }) => {
    await openOnTheChange(page, '09:00');
    const top0 = await hoursTop(page);
    await page.evaluate(() => window.sprout!.advance(5 * 3_600_000));
    await expect.poll(() => hoursTop(page)).toBeGreaterThan(top0 + 50);
    await expect.poll(() => hoursAtRest(page)).toBe(true);
    const f = await face(page);
    expect(f.clockHour).toBe(14);
    expect(f.lineAt).toBeCloseTo(f.clockAt, 1);
    expect(Math.abs(f.below - f.lead)).toBeLessThan(3);
    expect((await calState(page)).follow).toBe(true);
  });

  test('following survives the hours being redrawn while they glide', async ({ page }) => {
    await openOnTheChange(page, '07:00');
    const top0 = await hoursTop(page);
    // six hours on, now has left the comfortable band and the window glides; a few frames in, the
    // view is drawn afresh (as "Today" does)
    const midGlide = await page.evaluate(async () => {
      const tl = () => document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline')!;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const task = () => new Promise((r) => setTimeout(r, 0));
      window.sprout!.advance(6 * 3_600_000);
      const from = tl().scrollTop;
      for (let i = 0; i < 60 && tl().scrollTop === from; i++) await frame(); // it eases in
      await task(); // between frames: the old timeline's last glide step has a scroll event pending
      const moved = tl().scrollTop !== from;
      window.sprout!.calendar.go(window.sprout!.now());
      return moved;
    });
    expect(midGlide).toBe(true);
    await expect.poll(() => hoursAtRest(page)).toBe(true);
    expect((await calState(page)).follow).toBe(true);
    const f1 = await face(page);
    expect(f1.lineAt).toBeCloseTo(f1.clockAt, 1);
    expect(Math.abs(f1.below - f1.lead)).toBeLessThan(3);
    // a plain redraw (the minute's, a refresh) mid-glide too
    const top1 = await hoursTop(page);
    await page.evaluate(async () => {
      const tl = () => document.querySelector<HTMLElement>('section[data-panel-id="calendar"] .cal-timeline')!;
      window.sprout!.advance(6 * 3_600_000);
      const from = tl().scrollTop;
      for (let i = 0; i < 60 && tl().scrollTop === from; i++) await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => setTimeout(r, 0));
      window.sprout!.ui.refresh();
    });
    await expect.poll(() => hoursAtRest(page)).toBe(true);
    expect((await calState(page)).follow).toBe(true);
    // and it kept up: the window moved on (to the end of the day) with now (19:00) in it
    expect(top1).toBeGreaterThan(top0 + 50);
    expect(await hoursTop(page)).toBeGreaterThan(top1 + 50);
    const f2 = await face(page);
    expect(f2.clockHour).toBe(19);
    expect(f2.lineAt).toBeCloseTo(f2.clockAt, 1);
    const at = (await nowInWindow(page))!;
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(1);
  });

  test('only a scroll by hand stops following: a wheel, or a key on the hours', async ({ page }) => {
    await openOnTheChange(page, '09:00');
    const tl = cal(page).locator('.cal-timeline');
    const box = (await tl.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(async () => (await calState(page)).follow).toBe(false);
    await expect.poll(() => hoursAtRest(page)).toBe(true);
    await cal(page).getByRole('button', { name: 'Today' }).click();
    await expect.poll(async () => (await calState(page)).follow).toBe(true);
    await tl.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(async () => (await calState(page)).follow).toBe(false);
  });
});

test.describe('calendar · the editor speaks the calendar’s clock (ADR 0192)', () => {
  for (const locale of ['en-US', 'en-GB']) {
    test.describe(locale, () => {
      test.use({ locale });

      test(`day and time read as the calendar reads them (${locale}), by keyboard alone`, async ({ page }) => {
        await openCalendar(page);
        await cal(page).getByRole('button', { name: 'Plan a session' }).click();
        const sheet = editor(page);
        await expect(sheet).toBeVisible();
        await sheet.getByLabel('What will you study?').fill('Essay');
        // the fields are buttons named by their label and value
        const day = sheet.getByRole('button', { name: /^Day / });
        const time = sheet.getByRole('button', { name: /^Time / });
        await expect(day).toHaveAttribute('aria-expanded', 'false');

        // keyboard: open the day, one week on, choose
        await day.focus();
        await page.keyboard.press('Enter');
        await expect(day).toHaveAttribute('aria-expanded', 'true');
        await expect(sheet.locator('#sched-date-panel [role="grid"]')).toBeVisible();
        const start = (await day.getAttribute('data-value'))!;
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await expect(day).toHaveAttribute('aria-expanded', 'false');
        await expect(day).toBeFocused();
        const chosen = (await day.getAttribute('data-value'))!;
        const weekOn = await page.evaluate((d) => {
          const [y, m, dd] = d.split('-').map(Number);
          const t = new Date(y!, m! - 1, dd! + 7, 12);
          return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        }, start);
        expect(chosen).toBe(weekOn);

        // keyboard: open the time, the hour group takes focus; Escape closes it, not the editor
        await time.focus();
        await page.keyboard.press('Enter');
        await expect(sheet.getByRole('radiogroup', { name: 'Hour' })).toBeVisible();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Escape');
        await expect(time).toHaveAttribute('aria-expanded', 'false');
        await expect(sheet).toBeVisible();
        const hhmm = (await time.getAttribute('data-value'))!;

        // the field says it exactly as the calendar's own formatter does
        const expected = await page.evaluate((v) => {
          const [hr, mi] = v.split(':').map(Number);
          return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(2026, 0, 1, hr!, mi!));
        }, hhmm);
        await expect(time.locator('.pick-value')).toHaveText(expected);
        const twelve = locale === 'en-US';
        expect(/AM|PM/.test(expected)).toBe(twelve);
        expect(await sheet.locator('#sched-time-panel .pick-periods').count()).toBe(twelve ? 1 : 0);
        // …and the calendar's hours agree on the clock
        const rail = await cal(page).locator('.cal-hour').first().textContent();
        expect(/AM|PM/.test(rail ?? '')).toBe(twelve);

        await sheet.getByRole('button', { name: 'Save plan' }).click();
        await expect(sheet).toHaveCount(0);
        const [s] = await page.evaluate(() => window.sprout!.schedule.list());
        expect(s).toMatchObject({ name: 'Essay', date: chosen, time: hhmm });
      });
    });
  }
});

test.describe('calendar · sessions side by side', () => {
  test('three sessions in progress share a day’s column with short times, and one grows to read whole when focused', async ({ page }) => {
    await openCalendar(page);
    await page.evaluate(() => {
      window.sprout!.startSessions(3);
      window.sprout!.calendar.go(window.sprout!.now());
    });
    const narrow = cal(page).locator('.cal-block[data-narrow]');
    await expect(narrow).toHaveCount(3);
    for (const b of await narrow.all()) {
      await expect(b).toHaveAttribute('tabindex', '0');
      expect(await b.locator('.cal-block-time').textContent()).not.toMatch(/AM|PM/);
    }
    const last = narrow.last();
    await expect(last).toHaveAttribute('data-flip', 'true');
    await expect(last.locator('.cal-block-meta')).toBeHidden();
    await last.focus();
    await expect(last.locator('.cal-block-meta')).toBeVisible();
    const grown = (await last.boundingBox())!;
    const tl = (await cal(page).locator('.cal-timeline').boundingBox())!;
    expect(grown.x).toBeGreaterThanOrEqual(tl.x - 1);
    expect(grown.x + grown.width).toBeLessThanOrEqual(tl.x + tl.width + 1);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('they are rows, one under the other: the one that grows now and those waiting', async ({ page }) => {
      await openUi(page);
      await page.evaluate(() => window.sprout!.startSessions(3));
      await showCalendar(page);
      await expect(cal(page).locator('.cal-row')).toHaveCount(3);
      await expect(cal(page).locator('.cal-row[data-status="growing"]')).toContainText('Growing now, ends');
      await expect(cal(page).locator('.cal-row[data-status="waiting"]')).toHaveCount(2);
    });
  });
});

test.describe('calendar · keyboard focus survives the minute’s redraw', () => {
  test('a focused block or the focused hours keep focus when the calendar redraws', async ({ page }) => {
    await openCalendar(page, 'week');
    await page.evaluate(() => window.sprout!.schedule.demo());
    const block = cal(page).locator('div.cal-block[tabindex="0"]').first();
    await block.focus();
    const id = await block.getAttribute('data-id');
    // the clock moves on a minute: the calendar is drawn again
    await page.evaluate(() => window.sprout!.advance(60_000));
    await expect(cal(page).locator(`.cal-block[data-id="${id}"]`)).toBeFocused();
    await cal(page).locator('.cal-timeline').focus();
    await page.evaluate(() => window.sprout!.advance(60_000));
    await expect(cal(page).locator('.cal-timeline')).toBeFocused();
  });
});

test.describe('calendar · a planned session on a phone’s garden', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('it stands in the timer block, inside the screen and clear of the navigation', async ({ page }) => {
    await openUi(page);
    await dueNow(page, { name: 'On the bus' });
    await expect(timer(page)).toHaveAttribute('data-state', 'due');
    const start = (await timer(page).locator('[data-act="start-due"]').boundingBox())!;
    const nav = (await page.locator('[data-ui="nav"]').boundingBox())!;
    expect(start.x).toBeGreaterThanOrEqual(0);
    expect(start.x + start.width).toBeLessThanOrEqual(390);
    expect(start.y + start.height).toBeLessThanOrEqual(nav.y);
  });
});
