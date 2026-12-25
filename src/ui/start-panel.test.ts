// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UIContext } from './context';
import type { Layout, LayoutMode } from './shell/layout';
import { createPanels } from './shell/panels';
import { breaksLine, createStartPanel, PLANT_VIEW } from './start-panel';
import type { PreviewCache, PreviewOptions } from './previews';
import type { PlantingDraft, UIDeps } from './types';

/**
 * The start panel opens at once (ADR 0222): building its cards draws no species preview the
 * old way (`paint`/`get` paint on the main thread). A card shows the waiting plot until its
 * preview is ready, cards on screen are hurried first and the rest once those have landed, and
 * `previewsReady` resolves when every card shows its preview. The preview cache is a spy.
 */

const SPECIES = ['violet', 'clover', 'iris', 'camellia', 'peony'].map((id, i) => ({
  species: { id, name: id, tier: 1, description: `${id} line`, habitats: ['meadow'] },
  locked: i === 4,
  earned: true,
  requiredMinutes: 10,
}));

/** a deferred promise per hurried preview, resolved by the test */
function spyPreviews(drawnAtOnce: ReadonlySet<string> = new Set()) {
  const hurried: Array<{ id: string; resolve: (ok: boolean) => void }> = [];
  const ready = new Set(drawnAtOnce);
  const cache = {
    get: vi.fn(() => null),
    paint: vi.fn(() => true),
    prewarm: vi.fn((_id: string, _opts: PreviewOptions) => Promise.resolve(true)),
    paintReady: vi.fn((_t: HTMLCanvasElement, id: string) => ready.has(id)),
    paintPlot: vi.fn(() => true),
    whenReady: vi.fn(
      (id: string) =>
        new Promise<boolean>((resolve) =>
          hurried.push({
            id,
            resolve: (ok) => {
              ready.add(id);
              resolve(ok);
            },
          }),
        ),
    ),
    frame: vi.fn(() => null),
    size: 0,
    clear: vi.fn(),
  };
  return { cache: cache as unknown as PreviewCache & typeof cache, hurried };
}

interface Over {
  species?: unknown[];
  slots?: unknown[];
  habitatWords?: () => unknown;
  scenery?: string;
  plans?: unknown[];
  mode?: LayoutMode;
  /** no spot for these species */
  full?: string[];
}

function makePanel(previews: PreviewCache, over: Over = {}) {
  const controller = {
    recommendPlans: () => over.plans ?? [{ id: 'p1', name: 'Steady', blocks: [{ kind: 'focus', minutes: 25 }] }],
    selectableSpecies: vi.fn((_minutes: number) => over.species ?? SPECIES),
    placementOptions: (id: string) => (over.full?.includes(id) ? [] : [{ slotId: 's1' }]),
    retireTip: () => {},
    updateSettings: vi.fn(),
  };
  const slots = over.slots ?? [{ id: 's1', habitat: 'meadow' }];
  const store = { get: () => ({ scenery: over.scenery ?? 'japanese-garden', log: [], schedules: [] }) };
  const deps = { controller, store, slots: () => slots, habitatWords: over.habitatWords } as unknown as UIDeps;
  const ctx = { deps, previews, changed: () => {} } as unknown as UIContext;
  const draft: PlantingDraft = { taskName: '', goalMinutes: 25, planId: null, speciesId: null, slotId: null };
  const root = document.createElement('div');
  document.body.append(root);
  let mode = over.mode ?? 'desk';
  const listeners = new Set<(m: LayoutMode) => void>();
  const layout: Layout = { mode: () => mode, onChange: (fn) => (listeners.add(fn), () => void listeners.delete(fn)), dispose: () => {} };
  const panels = createPanels({ root, layout });
  const chooseSpot = vi.fn();
  const closed = vi.fn();
  const start = createStartPanel(ctx, draft, layout, { chooseSpot, closed });
  const el = panels.add(start.def).el;
  return {
    ...start,
    el,
    draft,
    controller,
    chooseSpot,
    closed,
    panels,
    open: (view?: string) => panels.open('start', { view }),
    main: () => el.querySelector<HTMLButtonElement>('.shell-foot .btn-main')!,
    foot: () => el.querySelector('.shell-foot .start-foot-text')?.textContent,
    turn(next: LayoutMode) {
      mode = next;
      for (const fn of [...listeners]) fn(next);
    },
  };
}

/** what a screen reader reads after the card's name */
const descOf = (card: HTMLElement) => document.getElementById(card.getAttribute('aria-describedby')!)?.textContent;
const flush = () => new Promise((r) => setTimeout(r, 0));
const states = (el: HTMLElement) => Object.fromEntries([...el.querySelectorAll<HTMLElement>('.start-art')].map((a) => [a.closest<HTMLElement>('.start-plant')!.dataset.speciesId, a.dataset.preview]));

/** IntersectionObserver stand-in: the test says which cards are on screen */
function fakeIntersections() {
  const observers: Array<{ cb: IntersectionObserverCallback; targets: Element[] }> = [];
  class FakeIO {
    targets: Element[] = [];
    constructor(public cb: IntersectionObserverCallback) {
      observers.push(this);
    }
    observe(t: Element) {
      this.targets.push(t);
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', FakeIO);
  return {
    /** report the cards with these species ids as on screen, the rest as off */
    show(ids: string[]) {
      const o = observers[observers.length - 1]!;
      const entries = o.targets.map((t) => ({ target: t, isIntersecting: ids.includes(t.closest<HTMLElement>('.start-plant')!.dataset.speciesId!) }));
      o.cb(entries as unknown as IntersectionObserverEntry[], o as unknown as IntersectionObserver);
    },
  };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the start panel’s previews', () => {
  it('opening draws no preview on the main thread: waiting cards show the plot and fill in as they land', async () => {
    const { cache, hurried } = spyPreviews(new Set(['clover']));
    const sheet = makePanel(cache);
    sheet.open();
    expect(cache.paint).not.toHaveBeenCalled();
    expect(cache.get).not.toHaveBeenCalled();
    expect(cache.paintReady).toHaveBeenCalledTimes(SPECIES.length);
    // the one already painted ahead is drawn in the open; the others wait on a plot
    expect(states(sheet.el)).toEqual({ violet: 'pending', clover: 'painted', iris: 'pending', camellia: 'pending', peony: 'pending' });
    expect(cache.paintPlot).toHaveBeenCalledTimes(4);

    // no IntersectionObserver here: every waiting card is hurried at once
    expect(hurried.map((x) => x.id).sort()).toEqual(['camellia', 'iris', 'peony', 'violet']);
    const done = sheet.previewsReady();
    for (const x of hurried) x.resolve(true);
    await done;
    expect(states(sheet.el)).toEqual({ violet: 'landed', clover: 'painted', iris: 'landed', camellia: 'landed', peony: 'landed' });
    expect(cache.paint).not.toHaveBeenCalled();
  });

  it('cards on screen are hurried first, the rest once those have landed', async () => {
    const io = fakeIntersections();
    const { cache, hurried } = spyPreviews();
    const sheet = makePanel(cache);
    sheet.open();
    expect(hurried).toHaveLength(0); // nothing until the observer says what is on screen
    io.show(['violet', 'clover']);
    expect(hurried.map((x) => x.id)).toEqual(['violet', 'clover']);
    for (const x of hurried) x.resolve(true);
    await flush();
    expect(hurried.map((x) => x.id)).toEqual(['violet', 'clover', 'iris', 'camellia', 'peony']);
    expect(states(sheet.el)).toMatchObject({ violet: 'landed', clover: 'landed', iris: 'pending' });
  });

  it('a change of time keeps every card and its painting, and changes only what differs (ADR 0428)', async () => {
    const { cache } = spyPreviews(new Set(SPECIES.map((x) => x.species.id)));
    let minutes = 25;
    const at = (m: number) => SPECIES.map((x) => ({ ...x, locked: x.species.id === 'peony' && m < 90, earned: x.species.id === 'peony' ? m >= 90 : true }));
    const sheet = makePanel(cache);
    sheet.controller.selectableSpecies.mockImplementation(() => at(minutes));
    sheet.prewarm(); // the cards are built ahead of the click
    expect(cache.paintReady).toHaveBeenCalledTimes(SPECIES.length);
    sheet.open();
    expect(cache.paintReady).toHaveBeenCalledTimes(SPECIES.length);
    const cards = [...sheet.el.querySelectorAll('.start-plant')];
    expect(cards).toHaveLength(SPECIES.length);
    const peony = sheet.el.querySelector<HTMLElement>('[data-species-id="peony"]')!;
    expect([peony.dataset.locked, peony.getAttribute('aria-disabled'), descOf(peony)]).toEqual(['true', 'true', 'Needs 10 min or more.']);
    peony.click();
    expect(peony.getAttribute('aria-pressed')).toBe('false');
    const painted = cache.paintReady.mock.calls.length;
    minutes = 90;
    sheet.refill();
    expect([...sheet.el.querySelectorAll('.start-plant')].every((c) => cards.includes(c))).toBe(true);
    expect(cache.paintReady).toHaveBeenCalledTimes(painted);
    expect([peony.dataset.locked, peony.getAttribute('aria-disabled'), descOf(peony)]).toEqual(['false', null, 'peony line Grows in the meadow.']);
    peony.click();
    expect(peony.getAttribute('aria-pressed')).toBe('true');
  });

  it('prewarm paints every selectable preview ahead, in card order', () => {
    const { cache } = spyPreviews();
    const sheet = makePanel(cache);
    sheet.prewarm();
    expect(cache.prewarm.mock.calls.map((c) => c[0])).toEqual(['violet', 'clover', 'iris', 'camellia', 'peony']);
    // the options key the prewarm: the card's pixel size and seed
    expect(cache.prewarm.mock.calls[0]![1]).toMatchObject({ w: 132, h: 116, seed: 'preview:violet' });
    expect(cache.paint).not.toHaveBeenCalled();
  });
});

describe('the start panel: the garden’s flora (ADR 0250)', () => {
  const card = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`.start-plant[data-species-id="${id}"]`)!;
  const offer = (id: string, habitats: string[], native?: { name: string; lang?: string }) => ({
    species: { id, name: id, tier: 1, description: `${id} line`, habitats, ...(native ? { nativeName: native.name, nativeLang: native.lang } : {}) },
    locked: false,
    earned: true,
    requiredMinutes: 10,
  });

  it('lists the species the controller offers for the garden on view', () => {
    const sheet = makePanel(spyPreviews().cache, { species: [offer('fern', ['rock']), offer('maple', ['back'])] });
    sheet.open();
    expect([...sheet.el.querySelectorAll<HTMLElement>('.start-plant')].map((c) => c.dataset.speciesId)).toEqual(['fern', 'maple']);
  });

  it('names only the habitats this garden’s slots have, in its own words', () => {
    const words = { water: 'in the pool', shore: 'by the pool', meadow: 'on the banks', path: 'by the trail', back: 'atop the cliff', rock: 'on the ledges' };
    const sheet = makePanel(spyPreviews().cache, {
      species: [offer('fern', ['water', 'rock', 'meadow'])],
      slots: [{ id: 'l1', habitat: 'rock' }, { id: 'm1', habitat: 'meadow' }],
      habitatWords: () => words,
    });
    sheet.open();
    expect(descOf(card(sheet.el, 'fern'))).toBe('fern line Grows on the ledges or on the banks.');
  });

  it('leaves out a habitat whose slots all have a site the species does not list (ADR 0383)', () => {
    const words = { water: 'in the shallows', shore: 'on the beach', meadow: 'in the beds', path: 'by the path', back: 'in the scrub', rock: 'on the rocks' };
    const sheet = makePanel(spyPreviews().cache, {
      species: [{ ...offer('fern', ['rock', 'shore']), species: { ...offer('fern', ['rock', 'shore']).species, sites: ['wall'] } }, offer('moss', ['rock', 'shore'])],
      slots: [{ id: 'w1', habitat: 'rock', site: 'wall' }, { id: 'b1', habitat: 'shore', site: 'beach' }],
      habitatWords: () => words,
    });
    sheet.open();
    expect(descOf(card(sheet.el, 'fern'))).toBe('fern line Grows on the rocks.');
    expect(descOf(card(sheet.el, 'moss'))).toBe('moss line');
  });

  it('a shared species shows the native name and line of the garden on view (ADR 0385)', () => {
    const vine = offer('vine', ['meadow'], { name: 'Dalia', lang: 'ary-Latn' });
    const shared = { ...vine, species: { ...vine.species, in: { coast: { nativeName: 'Ampeli', nativeLang: 'el-Latn', description: 'A terrace roof.' } } } };
    const read = (scenery: string) => {
      const sheet = makePanel(spyPreviews().cache, { species: [shared], scenery });
      sheet.open();
      const c = card(sheet.el, 'vine');
      const native = c.querySelector('.start-plant-native')!;
      const out = [native.textContent, native.getAttribute('lang'), descOf(c)];
      document.body.replaceChildren();
      return out;
    };
    expect(read('coast')).toEqual(['Ampeli', 'el-Latn', 'A terrace roof. Grows in the meadow.']);
    expect(read('oasis')).toEqual(['Dalia', 'ary-Latn', 'vine line Grows in the meadow.']);
  });

  it('marks the native name with the species’ language (default romanised Japanese)', () => {
    const sheet = makePanel(spyPreviews().cache, {
      species: [offer('fern', ['meadow'], { name: 'Kujakushida' }), offer('heather', ['meadow'], { name: 'Fraoch', lang: 'gd' })],
    });
    sheet.open();
    expect(card(sheet.el, 'fern').querySelector('.start-plant-native')!.getAttribute('lang')).toBe('ja-Latn');
    expect(card(sheet.el, 'heather').querySelector('.start-plant-native')!.getAttribute('lang')).toBe('gd');
  });
});

describe('the start panel: choosing', () => {
  const tier = (id: string, name: string, requiredMinutes: number, minutes: number) => ({
    species: { id, name, tier: 1, description: `${name} line.`, habitats: ['meadow'] },
    locked: requiredMinutes > minutes,
    earned: false,
    requiredMinutes,
  });
  const flora = (minutes: number) => [tier('peony', 'Tree Peony', 50, minutes), tier('iris', 'Japanese Iris', 25, minutes), tier('violet', 'Violet', 10, minutes), tier('cherry', 'Weeping Cherry', 90, minutes)];
  const make = (over: Over = {}) => {
    const p = makePanel(spyPreviews(new Set(['peony', 'iris', 'violet', 'cherry'])).cache, over);
    p.controller.selectableSpecies.mockImplementation(flora);
    return p;
  };
  const slide = (el: HTMLElement, minutes: number) => {
    const slider = el.querySelector<HTMLInputElement>('input.duration')!;
    slider.value = String(minutes);
    slider.dispatchEvent(new Event('input'));
  };
  const heads = (el: HTMLElement) => [...el.querySelectorAll('.start-group > h3')].map((x) => x.textContent);
  const plant = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`.start-plant[data-species-id="${id}"]`)!;

  it('groups the plants by the time they need, the best this session can grow first, and regroups with the slider', () => {
    const p = make();
    p.open();
    expect(heads(p.el)).toEqual(['25 min or more', '10 min or more', 'Needs 50 min or more', 'Needs 90 min or more']);
    slide(p.el, 60);
    expect(heads(p.el)).toEqual(['50 min or more', '25 min or more', '10 min or more', 'Needs 90 min or more']);
  });

  it('the button goes on only once a plant is chosen, and stays focusable before', () => {
    const p = make();
    p.open();
    expect(p.foot()).toBe('Choose a plant to go on');
    expect([p.main().getAttribute('aria-disabled'), p.main().disabled]).toEqual(['true', false]);
    p.main().click();
    expect(p.chooseSpot).not.toHaveBeenCalled();
    plant(p.el, 'iris').click();
    expect(p.foot()).toBe('Japanese IrisJapanese Iris line. Grows in the meadow.');
    p.main().click();
    expect(p.chooseSpot).toHaveBeenCalledOnce();
  });

  it('a plant that needs longer says so and offers the time it needs', () => {
    const p = make();
    p.open();
    plant(p.el, 'cherry').click();
    expect(p.draft.speciesId).toBeNull();
    expect([p.foot(), p.main().textContent]).toEqual(['Weeping Cherry needs 90 min or more.', 'Make it 90 min']);
    p.main().click();
    expect([p.draft.goalMinutes, p.draft.speciesId, p.main().textContent]).toEqual([90, 'cherry', 'Choose a spot']);
    expect(p.controller.updateSettings).toHaveBeenLastCalledWith({ lastGoalMinutes: 90 });
    expect(p.chooseSpot).not.toHaveBeenCalled();
  });

  it('a time too short for the chosen plant says so; long enough again, it is chosen again', () => {
    const p = make();
    p.open();
    plant(p.el, 'iris').click();
    slide(p.el, 15);
    expect([p.draft.speciesId, p.foot()]).toEqual([null, 'Japanese Iris needs 25 min or more.']);
    slide(p.el, 30);
    expect([p.draft.speciesId, p.main().getAttribute('aria-disabled')]).toEqual(['iris', null]);
  });

  it('a plant whose spots are all taken is greyed and says why (ADR 0205)', () => {
    const p = make({ full: ['iris'] });
    p.open();
    expect([plant(p.el, 'iris').getAttribute('aria-disabled'), descOf(plant(p.el, 'iris'))]).toEqual(['true', 'All its spots are taken by growing plants.']);
    plant(p.el, 'iris').click();
    expect(p.draft.speciesId).toBeNull();
    expect(p.foot()).toBe('Japanese IrisAll its spots are taken by growing plants.');
    expect(p.main().getAttribute('aria-disabled')).toBe('true');
  });

  it('breaks: a card per plan with arrow keys; a single plan is text', () => {
    const plans = [
      { id: 'unbroken', name: 'Unbroken', blocks: [{ kind: 'focus', minutes: 75 }] },
      { id: 'pomodoro', name: 'Pomodoro', blocks: [{ kind: 'focus', minutes: 35 }, { kind: 'break', minutes: 5 }, { kind: 'focus', minutes: 35 }] },
    ];
    const p = make({ plans });
    p.open();
    const all = [...p.el.querySelectorAll<HTMLElement>('.start-plan')];
    expect(all.map((c) => [c.getAttribute('aria-checked'), c.tabIndex])).toEqual([['true', 0], ['false', -1]]);
    all[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect([p.draft.planId, document.activeElement]).toEqual(['pomodoro', all[1]]);
    const one = make({ plans: plans.slice(0, 1) });
    one.open();
    expect(one.el.querySelector('.start-plans')!.textContent).toBe('Unbroken, no breaks');
  });

  it('minus and plus move the time by five minutes, stop at the ends and keep the choice', () => {
    const p = make();
    p.open();
    const button = (by: number) => p.el.querySelector<HTMLButtonElement>(`[data-step="${by}"]`)!;
    button(-5).click();
    expect([p.draft.goalMinutes, p.el.querySelector('.goal-value')!.textContent]).toEqual([20, '20']);
    expect(p.controller.updateSettings).toHaveBeenLastCalledWith({ lastGoalMinutes: 20 });
    expect(p.el.querySelector('.goal-row [aria-live]')!.textContent).toBe('20 minutes');
    slide(p.el, 10);
    expect([button(-5).getAttribute('aria-disabled'), button(5).getAttribute('aria-disabled')]).toEqual(['true', 'false']);
    button(-5).click();
    expect(p.draft.goalMinutes).toBe(10);
    slide(p.el, 180);
    button(5).click();
    expect([p.draft.goalMinutes, button(5).getAttribute('aria-disabled')]).toEqual([180, 'true']);
  });

  it('from 50 min a plan with breaks is chosen, until the person chooses Unbroken', () => {
    const plans = [
      { id: 'unbroken', name: 'Unbroken', blocks: [{ kind: 'focus', minutes: 75 }] },
      { id: 'pomodoro', name: 'Pomodoro', blocks: [{ kind: 'focus', minutes: 35 }, { kind: 'break', minutes: 5 }, { kind: 'focus', minutes: 35 }] },
    ];
    const p = make({ plans });
    p.open();
    const chosen: (string | null)[] = [];
    for (const m of [45, 50, 90, 25]) {
      slide(p.el, m);
      chosen.push(p.draft.planId);
    }
    expect(chosen).toEqual(['unbroken', 'pomodoro', 'pomodoro', 'unbroken']);
    p.el.querySelector<HTMLElement>('[data-plan-id="unbroken"]')!.click();
    slide(p.el, 90);
    expect(p.draft.planId).toBe('unbroken');
    p.panels.close();
    p.open();
    expect(p.el.querySelector('[aria-checked="true"]')!.textContent).toContain('Unbroken');
  });

  it('says each plan’s breaks in a few words', () => {
    const f = (minutes: number) => ({ kind: 'focus' as const, minutes });
    const b = (minutes: number) => ({ kind: 'break' as const, minutes });
    expect(breaksLine([f(75)])).toBe('No breaks');
    expect(breaksLine([f(35), b(5), f(35)])).toBe('35, break 5, 35');
    expect(breaksLine([f(30), b(5), f(30), b(5), f(30)])).toBe('2 breaks of 5 min');
  });

  it('focuses the name on opening, but not where the keyboard would pop up', () => {
    const p = make();
    p.open();
    expect((document.activeElement as HTMLElement).dataset.anchor).toBe('task');
    p.panels.close();
    expect(p.closed).toHaveBeenCalledOnce();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    p.open();
    expect(document.activeElement).toBe(p.panels.get('start')!.heading);
  });
});

describe('the start panel on a phone', () => {
  const make = (mode: LayoutMode) => makePanel(spyPreviews(new Set(SPECIES.map((x) => x.species.id))).cache, { mode });
  const views = (p: ReturnType<typeof make>) => p.panels.current()!.views;

  it('the plants are a second page; Back keeps what was chosen', () => {
    const p = make('phone');
    p.open();
    expect(p.main().textContent).toBe('Choose a plant');
    p.main().click();
    expect([views(p), p.main().textContent]).toEqual([['plant'], 'Choose a spot']);
    p.el.querySelector<HTMLElement>('.start-page .start-plant[data-species-id="iris"]')!.click();
    p.panels.get('start')!.pop();
    expect([views(p), p.main().textContent, p.draft.speciesId]).toEqual([[], 'Choose a plant', 'iris']);
    expect(p.el.querySelector('.start-page')).toBeNull();
  });

  it('Back from the garden returns to the plants, on the chosen one', () => {
    const p = make('phone');
    p.draft.speciesId = 'iris';
    p.open(PLANT_VIEW);
    expect(views(p)).toEqual(['plant']);
    expect((document.activeElement as HTMLElement).dataset.speciesId).toBe('iris');
  });

  it('turned on its side, both pages become one panel; closing from the second page leaves the first ready', () => {
    const p = make('phone');
    p.open(PLANT_VIEW);
    p.turn('rail');
    expect([views(p), p.main().textContent]).toEqual([[], 'Choose a spot']);
    expect(p.el.querySelectorAll('.start > .start-plants .start-plant')).toHaveLength(SPECIES.length);
    p.turn('phone');
    expect(p.main().textContent).toBe('Choose a plant');
    p.main().click();
    p.panels.close();
    p.open();
    expect([views(p), p.main().textContent]).toEqual([[], 'Choose a plant']);
  });

  it('the time is settled by a pick, a plant or a plan: the note about notifications waits for it', () => {
    const place = (p: ReturnType<typeof make>) => p.el.querySelector<HTMLElement>('.shell-body:not([hidden]) [data-anchor="length"]')?.className ?? null;
    const p = make('phone');
    p.open();
    expect(place(p)).toBeNull();
    p.el.querySelector<HTMLElement>('[data-minutes="50"]')!.click();
    expect(place(p)).toBe('');
    p.panels.close();
    p.open();
    expect(place(p)).toBeNull();
    p.main().click();
    expect(place(p)).toBe('start-plants');
    const desk = make('desk');
    desk.open();
    desk.el.querySelector<HTMLElement>('.start-plant[data-species-id="iris"]')!.click();
    expect(place(desk)).toBe('');
    desk.panels.close();
    desk.draft.link = { scheduleId: 's', date: '2026-12-25' };
    desk.open();
    expect(place(desk)).toBe('');
  });
});