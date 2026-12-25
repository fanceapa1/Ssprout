// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultState, type GardenState, type PlantInstance, type SessionLogEntry } from '../../core/state';
import type { Opening } from '../../scenery/opening';
import { h } from '../dom';
import { createPanels, type PanelHost } from '../shell/panels';
import { progressPanel, showPlant, type ProgressContext, type ProgressOptions } from './index';
import { local, NOW, pressedFlower, studied, WEEK } from './testing';

let host: PanelHost | null = null;
afterEach(() => {
  host?.dispose();
  host = null;
});

const plantOf = (e: SessionLogEntry): PlantInstance => ({ id: e.id, speciesId: e.speciesId, sceneryId: e.sceneryId, slotId: e.slotId, seed: e.seed, plantedAt: e.startedAt, sessionMinutes: e.goalMinutes, taskName: e.taskName, completedAt: e.endedAt });

function setup(state: Partial<GardenState> = {}, opts: ProgressOptions = {}, now = NOW) {
  let current: GardenState = { ...createDefaultState(0), ...state };
  const subs = new Set<() => void>();
  const retireTip = vi.fn();
  const paintReady = vi.fn((_c: HTMLCanvasElement, _id: string, _o: { pressed?: boolean }) => true);
  const ctx = {
    deps: {
      store: { get: () => current, subscribe: (fn: () => void) => (subs.add(fn), () => subs.delete(fn)) },
      clock: { now: () => now },
      getSpecies: (id: string) => (id === 'japanese-iris' ? { name: 'Japanese Iris' } : undefined),
      sceneries: [
        { id: 'japanese-garden', name: 'Japanese garden' },
        { id: 'waterfall', name: 'Rocky waterfall' },
      ],
      controller: { retireTip },
    },
    previews: { paintReady, whenReady: () => Promise.resolve(true) },
  } as unknown as ProgressContext;
  const root = h('div');
  document.body.replaceChildren(root);
  host = createPanels({ root, layout: { mode: () => 'desk', onChange: () => () => undefined, dispose: () => undefined } });
  const panel = host.add(progressPanel(ctx, { weekStartsOn: 1, ...opts }));
  host.open('progress');
  const all = (sel: string) => [...panel.el.querySelectorAll<HTMLElement>(sel)];
  return {
    host,
    panel,
    retireTip,
    paintReady,
    all,
    one: (sel: string) => all(sel)[0]!,
    texts: (sel: string) => all(sel).map((el) => el.textContent),
    click: (sel: string) => all(sel)[0]!.click(),
    button: (name: string) => all('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!,
    set(next: Partial<GardenState>) {
      current = { ...current, ...next };
      for (const fn of subs) fn();
    },
  };
}

describe('the panel', () => {
  it('opens on this week: total, days, tasks', () => {
    const t = setup({ log: WEEK });
    expect(t.texts('[data-range][aria-pressed="true"]')).toEqual(['Week']);
    expect([t.one('.progress-total').textContent, t.one('.progress-period').textContent]).toEqual(['6 h 10 min', '21 to 27 December, 9 plants grown']);
    expect(t.texts('.progress-time')).toEqual(['1:35', '0:50', '2:05', '1:40', '', '', '']);
    expect(t.texts('.progress-task')).toEqual(['Biology ch. 42 h 50 min', 'Organic chemistry1 h 50 min', 'Statistics50 min', 'Essay draft40 min']);
    expect(t.all('.progress-col').map((c) => c.querySelectorAll('canvas').length)).toEqual([2, 1, 3, 3, 0, 0, 0]);
  });

  it('is a table for a screen reader, and each studied day a named button; an empty day is neither', () => {
    const t = setup({ log: WEEK });
    expect(t.one('caption').textContent).toBe('Focused time per day, 21 to 27 December');
    expect(t.all('tbody tr').map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ['Monday 21 December', '1 h 35 min', '2'],
      ['Tuesday 22 December', '50 min', '1'],
      ['Wednesday 23 December', '2 h 5 min', '3'],
      ['Thursday 24 December', '1 h 40 min', '3'],
    ]);
    expect(t.all('button.progress-col').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Monday 21 December, 1 h 35 min, 2 plants',
      'Tuesday 22 December, 50 min, 1 plant',
      'Wednesday 23 December, 2 h 5 min, 3 plants',
      'Thursday 24 December, 1 h 40 min, 3 plants',
    ]);
  });

  it('a pressed day lists its sessions, keeps the focus, and closes again', () => {
    const early = studied(local(2026, 12, 22, 15), 12, 'Kanji', { outcome: 'cancelled' });
    const t = setup({ log: [...WEEK, early] });
    t.one('[data-bar="2026-12-22"]').focus();
    t.click('[data-bar="2026-12-22"]');
    expect(t.one('.progress-day h3').textContent).toBe('Tuesday 22 December');
    expect(t.all('.progress-day li').map((li) => li.querySelector('.list-line')!.textContent!.split(', ').slice(1))).toEqual([
      ['50 min', 'A plant'],
      ['12 min', 'Ended early'],
    ]);
    expect((document.activeElement as HTMLElement).dataset.bar).toBe('2026-12-22');
    expect(document.activeElement!.getAttribute('aria-expanded')).toBe('true');
    t.click('[data-bar="2026-12-22"]');
    expect(t.all('.progress-day')).toHaveLength(0);
  });

  it('a week of the month opens that week, a month of all time that month', () => {
    const t = setup({ log: [studied(local(2026, 11, 11), 25), ...WEEK] });
    t.click('[data-range="all"]');
    expect(t.one('.progress-period').textContent).toBe('Since 11 November, 10 plants grown');
    expect(t.one('.progress-steps').hidden).toBe(true);
    t.click('[data-bar="2026-11-01"]');
    expect([t.texts('[aria-pressed="true"]')[0], t.one('.progress-period').textContent]).toEqual(['Month', 'November, 1 plant grown']);
    t.click('[data-bar="2026-11-09"]');
    expect([t.texts('[aria-pressed="true"]')[0], t.one('.progress-period').textContent]).toEqual(['Week', '9 to 15 November, 1 plant grown']);
    expect((document.activeElement as HTMLElement).dataset.range).toBe('week');
  });

  it('the arrows stop at the first session and at the present', () => {
    const t = setup({ log: [studied(local(2026, 12, 15), 25), ...WEEK] });
    const off = (name: string) => t.button(name).getAttribute('aria-disabled');
    expect([off('Previous week'), off('Next week')]).toEqual(['false', 'true']);
    t.button('Previous week').click();
    expect([t.one('.progress-total').textContent, off('Previous week'), off('Next week')]).toEqual(['25 min', 'true', 'false']);
    t.button('Previous week').click();
    expect(t.one('.progress-period').textContent).toBe('14 to 20 December, 1 plant grown');
    t.button('Next week').click();
    expect(t.one('.progress-total').textContent).toBe('6 h 10 min');
  });

  it('six tasks, and the rest on request', () => {
    const t = setup({ log: Array.from({ length: 8 }, (_, i) => studied(local(2026, 12, 21, 8 + i), 60 - i, `Task ${i}`)) });
    expect(t.all('.progress-task')).toHaveLength(6);
    t.button('Show all').click();
    expect(t.all('.progress-task')).toHaveLength(8);
    expect(t.button('Show fewer').getAttribute('aria-expanded')).toBe('true');
  });

  it('a session that ends while it is open shows; other changes leave it alone', () => {
    const t = setup({ log: WEEK });
    const bar = t.one('.progress-col');
    t.set({ tips: { sound: 'seen' } });
    expect(t.one('.progress-col')).toBe(bar);
    t.set({ log: [...WEEK, studied(local(2026, 12, 24, 17), 25)] });
    expect(t.one('.progress-total').textContent).toBe('6 h 35 min');
  });
});

describe('nothing yet', () => {
  it('says so once, without a chart, a zero or a control', () => {
    const t = setup();
    expect(t.one('.progress-empty').textContent).toBe('Your finished sessions will add up here.');
    expect(t.one('.progress-empty').hidden).toBe(false);
    expect(t.one('.seg').closest<HTMLElement>('[hidden]')).not.toBeNull();
    expect(t.all('.progress-chart, table, section')).toHaveLength(0);
  });

  it('a week without a session has its days and no number', () => {
    const t = setup({ log: [studied(local(2026, 12, 1), 25)] });
    expect([t.one('.progress-total').textContent, t.one('.progress-period').textContent]).toEqual(['Nothing this week.', '21 to 27 December']);
    expect(t.all('.progress-col')).toHaveLength(7);
    expect(t.panel.body.textContent).not.toMatch(/\b0\b/);
  });
});

describe('the plants', () => {
  const plants = [plantOf(studied(local(2026, 12, 1), 50, 'Kanji', { speciesId: 'japanese-iris', sceneryId: 'waterfall' })), plantOf(WEEK[8]!)];

  it('every plant, the newest first, tells its task on focus and opens on a press', () => {
    const openPlant = vi.fn();
    const t = setup({ log: WEEK, plants }, { openPlant });
    expect(t.all('.progress-plant').map((b) => b.getAttribute('aria-label'))).toEqual(['A plant, Statistics', 'Japanese Iris, Kanji']);
    const caption = t.one('.progress-caption');
    expect(caption.textContent).toBe('9 plants grown');
    t.all('.progress-plant')[1]!.focus();
    expect(caption.textContent).toBe('Japanese Iris, Kanji');
    t.all('.progress-plant')[1]!.blur();
    expect(caption.textContent).toBe('9 plants grown');
    t.all('.progress-plant')[1]!.click();
    expect(openPlant).toHaveBeenCalledWith(plants[0]);
  });

  it('opens the pressed flowers as a view, newest first, with their garden once there are two', () => {
    const t = setup({ log: WEEK, pressed: [pressedFlower(), pressedFlower({ id: 'p2', sceneryId: 'waterfall', speciesId: 'japanese-iris' })] });
    expect(t.one('[data-act="pressed"]').textContent).toBe('Pressed flowers2 plants you replaced');
    t.one('[data-act="pressed"]').focus();
    t.click('[data-act="pressed"]');
    expect(t.host.current()).toEqual({ id: 'progress', views: ['pressed'] });
    expect(t.retireTip).toHaveBeenCalledWith('pressed');
    expect(t.texts('.pressed-garden')).toEqual(['Rocky waterfall', 'Japanese garden']);
    expect(t.one('.pressed-flower').textContent).toContain('3\u00a0October to 12\u00a0December');
    expect(t.paintReady.mock.calls.filter(([, , o]) => o.pressed)).toHaveLength(2);
    t.panel.pop();
    expect((document.activeElement as HTMLElement).dataset.act).toBe('pressed');
  });

  it('can be asked for the book directly, even an empty one', () => {
    const t = setup();
    t.host.open('progress', { view: 'pressed' });
    expect(t.one('[data-view="pressed"] .ui:not(.progress)').textContent).toBe('Plants you replace are pressed and kept here.');
  });
});

describe('showPlant', () => {
  function stage(scenery: string) {
    let opening: Opening | null = null;
    const subs = new Set<() => void>();
    const say = (next: Opening | null) => {
      opening = next;
      for (const fn of [...subs]) fn();
    };
    const state = { scenery };
    const calls: string[] = [];
    const deps = {
      store: { get: () => state },
      controller: {
        showScenery: (id: string) => {
          state.scenery = id;
          say({ id: id as Opening['id'], phase: 'opening' });
        },
      },
      opening: { get: () => opening, subscribe: (fn: () => void) => (subs.add(fn), () => void subs.delete(fn)) },
    };
    const show = showPlant({ deps: deps as never, close: () => calls.push('close'), openCard: (id) => (calls.push(id), true) });
    return { show, say, calls, subs, state };
  }

  it('in the garden on view: the panel leaves and the card opens', () => {
    const t = stage('waterfall');
    t.show({ id: 'a', sceneryId: 'waterfall' });
    expect(t.calls).toEqual(['close', 'a']);
  });

  it('in another garden: once it is there', () => {
    const t = stage('japanese-garden');
    t.show({ id: 'a', sceneryId: 'waterfall' });
    expect(t.calls).toEqual(['close']);
    t.say(null);
    expect([t.calls, t.subs.size]).toEqual([['close', 'a'], 0]);
  });

  it('not when that garden cannot be painted, or another plant was asked for meanwhile', () => {
    const t = stage('japanese-garden');
    t.show({ id: 'a', sceneryId: 'waterfall' });
    t.state.scenery = 'japanese-garden';
    t.say({ id: 'waterfall', phase: 'failed' });
    expect(t.calls).toEqual(['close']);
    t.show({ id: 'a', sceneryId: 'waterfall' });
    t.show({ id: 'b', sceneryId: 'waterfall' });
    t.say(null);
    expect(t.calls.filter((c) => c !== 'close')).toEqual(['b']);
  });
});
