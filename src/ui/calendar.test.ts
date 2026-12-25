// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeciesDef } from '../plants/types';
import { createCalendarFixture, type CalendarFixture } from './calendar-fixture';
import { VIEW_KEY } from './calendar';
import { h } from './dom';
import type { PreviewCache } from './previews';
import type { Layout, LayoutMode } from './shell/layout';
import { createPanels, type PanelHost } from './shell/panels';

/** The calendar as a panel: hours on desk, lists on phones, the plan editor as a view inside it. */
let host: PanelHost | null = null;
let fx: CalendarFixture | null = null;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  host?.dispose();
  fx?.calendar.dispose();
  host = fx = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const previews = { paintReady: () => true, whenReady: () => Promise.resolve(true) } as unknown as PreviewCache;

function setup(first: LayoutMode = 'desk', o: { empty?: boolean; stored?: string; open?: boolean } = {}) {
  let mode = first;
  const modes = new Set<(m: LayoutMode) => void>();
  const layout: Layout = { mode: () => mode, onChange: (fn) => (modes.add(fn), () => void modes.delete(fn)), dispose: () => undefined };
  const kept = new Map<string, string>(o.stored ? [[VIEW_KEY, o.stored]] : []);
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const opener = h('button', { type: 'button' });
  const root = h('div', { id: 'ui' }, h('nav', {}, opener));
  document.body.replaceChildren(root);
  const getSpecies = (id: string) => ({ id, name: id === 'japanese-iris' ? 'Japanese Iris' : id }) as SpeciesDef;
  fx = createCalendarFixture({ layout, previews, getSpecies, storage, empty: o.empty });
  host = createPanels({ root, layout });
  host.add(fx.calendar.def);
  const f = fx;
  const panels = host;
  const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`nothing matches ${sel}`);
    return el;
  };
  if (o.open !== false) panels.open('calendar', { opener });
  return {
    ...f,
    panels,
    opener,
    kept,
    $,
    all: (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)],
    press: (sel: string) => {
      const el = $(sel);
      el.focus();
      el.click();
    },
    key: (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })),
    setMode(m: LayoutMode) {
      mode = m;
      for (const fn of modes) fn(m);
    },
    views: () => panels.current()?.views,
  };
}

describe('the calendar’s views', () => {
  it('opens on the week on desk and on the day on a phone, until one is chosen', () => {
    expect(setup('desk').calendar.api.state().view).toBe('week');
    host!.dispose();
    expect(setup('rail').calendar.api.state().view).toBe('day');
    host!.dispose();
    const s = setup('phone');
    expect(s.calendar.api.state().view).toBe('day');
    s.setMode('desk');
    expect(s.calendar.api.state().view).toBe('week');
    s.press('[data-view="month"].cal-tab');
    expect(s.kept.get(VIEW_KEY)).toBe('month');
    s.setMode('phone');
    expect(s.calendar.api.state().view).toBe('month');
  });

  it('shows the stored view first', () => {
    expect(setup('desk', { stored: 'day' }).calendar.api.state().view).toBe('day');
  });

  it('puts the now line behind the blocks, in today’s column only', () => {
    const { all } = setup();
    const lines = all('.cal-now');
    expect(lines).toHaveLength(1);
    const col = lines[0]!.parentElement!;
    expect(col.dataset.date).toBe('2026-12-24');
    expect(col.firstElementChild).toBe(lines[0]);
    expect(col.querySelector('.cal-block[data-status="growing"]')).toBeTruthy();
  });

  it('says a state in a word, not by colour alone', () => {
    const { $ } = setup();
    expect($('.cal-block[data-status="missed"]').getAttribute('aria-label')).toMatch(/^Reading, Passed, planned for /);
    expect($('.cal-block[data-status="cancelled"]').getAttribute('aria-label')).toMatch(/^Statistics, Ended early, /);
    expect($('.cal-block[data-status="growing"]').getAttribute('aria-label')).toMatch(/^Biology ch. 4, Growing now, ends (2:59|14:59)/);
  });

  it('a phone’s day is a list: what was grown, what grows, what is planned', () => {
    const { all, $ } = setup('phone');
    expect(all('.cal-timeline')).toHaveLength(0);
    expect(all('.cal-row').map((r) => [r.dataset.status, r.querySelector('.list-text')!.firstChild!.textContent, r.tagName])).toEqual([
      ['completed', 'Organic chemistry', 'DIV'],
      ['completed', 'Vocabulary', 'DIV'],
      ['growing', 'Biology ch. 4', 'DIV'],
      ['upcoming', 'Essay draft', 'BUTTON'],
    ]);
    // the button comes after the list, also for the Tab key
    expect($('.calendar').lastElementChild).toBe($('.cal-add'));
  });

  it('a phone’s week has a heading for every day, and an empty one says so once', () => {
    const { all, press, calendar } = setup('phone');
    press('.cal-tab[data-view="week"]');
    expect(all('.cal-weekday')).toHaveLength(7);
    expect(all('.cal-weekday[data-empty="true"]').map((d) => d.dataset.date)).toEqual(['2026-12-27']);
    press('[data-act="next"]');
    press('[data-act="next"]');
    expect(all('.cal-weekday, .cal-empty').length).toBeGreaterThan(0);
    calendar.api.go('2027-03-01');
    calendar.api.setView('day');
    expect(all('.cal-empty').map((e) => e.textContent)).toEqual(['Nothing on this day.']);
  });

  it('the month has each day’s plant, a number past one on a phone, and an empty square for a plan', () => {
    const { $, press } = setup('phone');
    press('.cal-tab[data-view="month"]');
    const signs = (d: string) => [...$(`.cal-day[data-date="${d}"] .cal-signs`).children].map((c) => c.className.replace('picture ', '').replace('cal-', '') + (c.textContent ?? ''));
    expect(signs('2026-12-01')).toEqual([]);
    expect(signs('2026-12-08')).toEqual(['plant', 'count2']);
    expect(signs('2026-12-15')).toEqual(['plant', 'count5']);
    expect(signs('2026-12-22')).toEqual(['plant']); // a plan that passed leaves no mark
    expect(signs('2026-12-24')).toEqual(['plant', 'count2', 'growing', 'planned']);
    expect($('.cal-day[data-date="2026-12-15"]').getAttribute('aria-label')).toContain('5 plants grown');
    press('.cal-day[data-date="2026-12-08"]');
    expect($('.cal-chip[aria-pressed="true"]').dataset.date).toBe('2026-12-08');
    expect(document.activeElement).toBe($('.cal-chip[aria-pressed="true"]'));
  });

  it('a plant that is not painted yet has its mark at once', async () => {
    let land = (_: boolean): void => undefined;
    const slow = { ready: false };
    const paintReady = vi.spyOn(previews, 'paintReady').mockImplementation(() => slow.ready);
    const whenReady = vi.spyOn(previews, 'whenReady').mockImplementation(() => new Promise((r) => (land = r)));
    const { $, press } = setup('phone');
    press('.cal-tab[data-view="month"]');
    press('.cal-day[data-date="2026-12-22"]');
    const look = () => $('.cal-row .cal-plant').dataset.picture;
    expect(look()).toBe('waiting');
    slow.ready = true;
    land(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(look()).toBe('painted');
    paintReady.mockRestore();
    whenReady.mockRestore();
  });

  it('arrow keys walk the strip and the month, turning the page', () => {
    const { $, key, press, calendar } = setup('phone');
    $('.cal-chip[aria-pressed="true"]').focus();
    key('ArrowRight');
    expect(calendar.api.state().date).toBe('2026-12-25');
    expect((document.activeElement as HTMLElement).dataset.date).toBe('2026-12-25');
    key('ArrowDown');
    expect(calendar.api.state().date).toBe('2027-01-01');
    press('.cal-tab[data-view="month"]');
    $('.cal-day[tabindex="0"]').focus();
    key('PageUp');
    expect((document.activeElement as HTMLElement).dataset.date).toBe('2026-12-01');
    expect(calendar.api.state().view).toBe('month');
  });

  it('a phone’s arrows turn the week its strip shows', () => {
    const { $, press, calendar } = setup('phone');
    expect($('[data-act="next"]').getAttribute('aria-label')).toBe('Next week');
    press('[data-act="next"]');
    expect(calendar.api.state().date).toBe('2026-12-31');
    press('[data-act="today"]');
    expect(calendar.api.state().date).toBe('2026-12-24');
  });

  it('draws nothing while its panel is closed, and is right again when it opens', () => {
    const { panels, calendar, scheduler, all, clock } = setup('phone');
    panels.close();
    const row = all('.cal-row')[0];
    scheduler.add({ name: 'Kanji', date: '2026-12-24', time: '20:00', lengthMinutes: null, planId: null, repeat: 'none' });
    calendar.render();
    expect(all('.cal-row')[0]).toBe(row);
    panels.open('calendar');
    expect(all('.cal-row')).toHaveLength(5);
    // left on today, opened tomorrow: today again
    panels.close();
    clock.advance(24 * 3_600_000);
    panels.open('calendar');
    expect(calendar.api.state().date).toBe('2026-12-25');
  });

  it('keeps a day asked for before it was ever opened', () => {
    const { panels, calendar } = setup('phone', { open: false });
    calendar.api.go('2026-12-22');
    panels.open('calendar');
    expect(calendar.api.state().date).toBe('2026-12-22');
  });
});

describe('the plan editor', () => {
  it('is a view of the panel, and Back returns to the same day with the focus where it was', () => {
    const { press, views, $, calendar } = setup('phone');
    press('.cal-chip[data-date="2026-12-26"]');
    press('button.cal-row');
    expect(views()).toEqual(['plan']);
    expect(calendar.editorState()).toMatchObject({ mode: 'edit', date: '2026-12-26', time: '10:00' });
    press('[data-act="back"]');
    expect(views()).toEqual([]);
    expect(calendar.editorState()!.mode).toBeNull();
    expect(calendar.api.state().date).toBe('2026-12-26');
    expect(document.activeElement).toBe($('button.cal-row'));
  });

  it('plans a session on the day on view, and the list shows it', () => {
    const { press, $, all, store, said, views } = setup('phone');
    press('.cal-chip[data-date="2026-12-27"]');
    press('.cal-add');
    expect($('.shell-title').textContent).toBe('Plan a session');
    $<HTMLInputElement>('#sched-name').value = 'Kanji';
    expect($('.sched-form').querySelector('[data-plan-id]')).toBeNull();
    press('[data-length="50"]');
    press('[data-plan-id="pomodoro"]');
    press('[data-repeat="daily"]');
    press('[data-act="save"]');
    expect(store.get().schedules.at(-1)).toMatchObject({ name: 'Kanji', date: '2026-12-27', time: '09:00', lengthMinutes: 50, planId: 'pomodoro', repeat: 'daily' });
    expect(said).toEqual(['Planned: Kanji.']);
    expect(views()).toEqual([]);
    expect(all('.cal-row')).toHaveLength(1);
  });

  it('Return in the name never saves: it moves on to the day, or puts a phone’s keyboard away', () => {
    const { press, key, $, store, views } = setup();
    const before = store.get().schedules.length;
    press('.cal-add');
    $<HTMLInputElement>('#sched-name').value = 'Kanji';
    $('#sched-name').focus();
    key('Enter');
    expect(document.activeElement).toBe($('#sched-date'));
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    $('#sched-name').focus();
    key('Enter');
    expect(document.activeElement).toBe(document.body);
    $<HTMLInputElement>('#sched-length').value = '75';
    $('#sched-length').focus();
    key('Enter');
    expect($('#sched-length').dataset.chosen).toBe('true');
    vi.unstubAllGlobals();
    expect([views(), store.get().schedules.length]).toEqual([['plan'], before]);
  });

  it('offers the last names under an empty name', () => {
    const { press, $, all } = setup();
    press('.cal-add');
    const names = all('.recent-names .btn').map((b) => b.textContent);
    expect(names).toHaveLength(3);
    press('.recent-names .btn');
    expect([$<HTMLInputElement>('#sched-name').value, document.activeElement]).toEqual([names[0], $('#sched-date')]);
  });

  it('Today and Tomorrow set the day and a likely time; a chosen time stays', () => {
    const { press, $, said, scheduler } = setup();
    press('.cal-add');
    const at = () => [$('#sched-date').dataset.value, $('#sched-time').dataset.value];
    const on = () => ['today', 'tomorrow'].map((d) => $(`[data-day="${d}"]`).getAttribute('aria-pressed'));
    const tonight = $('#sched-time').dataset.value;
    expect([at(), on()]).toEqual([['2026-12-24', tonight], ['true', 'false']]);
    press('[data-day="tomorrow"]');
    expect([at(), on()]).toEqual([['2026-12-25', '09:00'], ['false', 'true']]);
    expect(said.at(-1)).toMatch(/^Tomorrow, 0?9:00/);
    press('[data-day="today"]');
    expect(at()).toEqual(['2026-12-24', tonight]);
    press('#sched-time');
    press('[data-minute="5"]');
    press('.pick-done');
    const chosen = $('#sched-time').dataset.value;
    press('[data-day="tomorrow"]');
    expect(at()).toEqual(['2026-12-25', chosen]);
    press('[data-act="cancel"]');
    // two plans at the same hour: that is the usual one
    for (const date of ['2026-12-27', '2026-12-28']) scheduler.add({ name: 'Kanji', date, time: '19:30' });
    press('.cal-add');
    press('[data-day="tomorrow"]');
    expect(at()).toEqual(['2026-12-25', '19:30']);
  });

  it('on a phone a saved plan takes the focus, on its own day and in the week', () => {
    const { press, $, calendar } = setup('phone');
    const save = (name: string, day: string) => {
      press('.cal-add');
      $<HTMLInputElement>('#sched-name').value = name;
      press('#sched-date');
      press(`.pick-day[data-date="${day}"]`);
      press('[data-act="save"]');
      const row = document.activeElement as HTMLElement;
      expect(row.matches('button.cal-row[data-saved]')).toBe(true);
      expect(row.textContent).toContain(name);
    };
    save('Kanji', '2026-12-26');
    expect(calendar.api.state().date).toBe('2026-12-26');
    press('.cal-tab[data-view="week"]');
    save('Latin', '2026-12-27');
    expect((document.activeElement as HTMLElement).closest<HTMLElement>('.cal-weekday')!.dataset.date).toBe('2026-12-27');
    // changed and moved to another week: that week, with the focus on it
    press('button.cal-row[data-saved]');
    press('#sched-date');
    press('.pick-day[data-date="2026-12-30"]');
    press('[data-act="save"]');
    expect(calendar.api.state().days).toContain('2026-12-30');
    expect((document.activeElement as HTMLElement).textContent).toContain('Latin');
  });

  it('takes any length in fives, also typed and saved at once', () => {
    const { press, $, store } = setup();
    press('.cal-add');
    const other = $<HTMLInputElement>('#sched-length');
    other.value = '7';
    press('[data-act="save"]');
    expect($('.field-error').textContent).toContain('between 10 and 180');
    other.value = '75';
    press('[data-act="save"]');
    expect(store.get().schedules.at(-1)!.lengthMinutes).toBe(75);
  });

  it('asks which ones a change of a repeat is for; Esc takes back the question only', () => {
    const { press, key, views, $, scheduler, calendar } = setup();
    press('button.cal-block[data-id*="2026-12-25"]');
    $<HTMLInputElement>('#sched-name').value = 'Chemistry';
    press('[data-act="save"]');
    expect($('.sched-question').textContent).toBe('Change only this one, or this and all later ones?');
    key('Escape');
    expect(calendar.editorState()!.ask).toBeNull();
    expect(views()).toEqual(['plan']);
    press('[data-act="save"]');
    press('[data-act="only-this"]');
    const names = (from: number, to: number) => scheduler.occurrences({ from: new Date(2026, 11, from).getTime(), to: new Date(2026, 11, to).getTime() }).map((o) => o.name);
    expect(names(25, 26)).toEqual(['Chemistry']);
    expect(names(32, 33)).toEqual(['Organic chemistry']);
  });

  it('asks before it removes a plan, and starts today’s', () => {
    const { press, $, store, started } = setup('phone');
    press('button.cal-row');
    expect($('[data-act="start-now"]').hidden).toBe(false);
    press('[data-act="start-now"]');
    expect(started).toEqual(['Essay draft']);
    const before = store.get().schedules.length;
    press('[data-act="remove"]');
    expect($('.sched-question').textContent).toBe('Remove this plan?');
    expect(store.get().schedules).toHaveLength(before);
    press('[data-act="only-this"]');
    expect(store.get().schedules).toHaveLength(before - 1);
  });

  it('a passed plan can be started now, or moved to tomorrow at its hour', () => {
    const { press, $, all, scheduler, store, started, said } = setup('phone');
    const of = (name: string) => store.get().schedules.find((s) => s.name === name)!;
    scheduler.add({ name: 'Kanji', date: '2026-12-24', time: '07:00', lengthMinutes: 25 });
    scheduler.add({ name: 'Latin', date: '2026-12-23', time: '08:00', repeat: 'daily' });
    const open = (name: string) => all('button.cal-row').find((r) => r.textContent!.includes(name))!.click();
    open('Kanji');
    expect($('.shell-title').textContent).toBe('A plan that passed');
    press('.sched-again [data-act="start-now"]');
    expect(started).toEqual(['Kanji']);
    press('.sched-again [data-act="tomorrow"]');
    expect(of('Kanji')).toMatchObject({ date: '2026-12-25', time: '07:00', lengthMinutes: 25 });
    expect(said.at(-1)).toMatch(/^Moved to tomorrow, 0?7:00/);
    // a daily plan is there tomorrow anyway
    press('.cal-chip[data-date="2026-12-24"]');
    open('Latin');
    expect([$('[data-act="start-now"]').hidden, $('[data-act="tomorrow"]').hidden]).toEqual([false, true]);
    press('[data-act="back"]');
    // another day's: only to tomorrow
    press('.cal-chip[data-date="2026-12-22"]');
    open('Reading');
    expect([$('[data-act="start-now"]').hidden, $('[data-act="tomorrow"]').hidden]).toEqual([true, false]);
    press('[data-act="back"]');
    // one still to come has neither, but can start early
    press('.cal-chip[data-date="2026-12-24"]');
    open('Essay draft');
    expect([$('.sched-again').hidden, $('.sched-more [data-act="start-now"]').hidden]).toEqual([true, false]);
  });

  it('the pickers are views on a phone: choosing a day goes back to the form', () => {
    const { press, views, $, key } = setup('phone');
    press('.cal-add');
    press('#sched-date');
    expect(views()).toEqual(['plan', 'sched-date']);
    expect($('.shell-title').textContent).toBe('Day');
    press('.pick-day[data-date="2026-12-28"]');
    expect(views()).toEqual(['plan']);
    expect($('#sched-date').dataset.value).toBe('2026-12-28');
    expect(document.activeElement).toBe($('#sched-date'));
    press('#sched-time');
    key('Escape');
    expect(views()).toEqual(['plan']);
    expect($('#sched-time').getAttribute('aria-expanded')).toBe('false');
  });

  it('closing the panel gives the focus back to what opened it', () => {
    const { press, panels, opener, calendar } = setup();
    press('button.cal-block');
    panels.close();
    expect(document.activeElement).toBe(opener);
    expect(calendar.editorState()!.mode).toBeNull();
  });

  it('opens straight away when it is asked for by name', () => {
    const { panels, views } = setup('desk', { open: false });
    panels.open('calendar', { view: 'plan' });
    expect(views()).toEqual(['plan']);
  });
});