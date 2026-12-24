// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createManualClock } from '../../core/clock';
import { createEventBus } from '../../core/events';
import { createDefaultState, createStore, reducer, type GardenState } from '../../core/state';
import { T0, makePlant, makeSession } from '../../core/testing';
import type { AccountShell } from '../account/shell';
import type { GuestGarden, UIContext } from '../context';
import { createDock } from '../dock';
import type { VisitDriver } from './driver';
import { attachVisit } from './index';

/** Going to a friend's garden and home again, against a scripted engine; the real one is in the e2e spec. */

const MIKA = { id: 'mika-id', displayName: 'Mika' };
const TOM = { id: 'tom-id', displayName: 'Tom' };
const SNAPSHOT = { v: 1 as const, gardens: [] };
const ok = { kind: 'ok' as const, status: 200, value: SNAPSHOT };
const settle = () => new Promise((r) => setTimeout(r, 30));

function setup(opts: { own?: Partial<GardenState>; gardens?: ReturnType<VisitDriver['gardens']> } = {}) {
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.innerHTML =
    '<section class="stage" aria-label="Your garden"><canvas aria-label="Your garden. Click."></canvas></section>' +
    '<div data-ui="account"><button data-anchor="account">Account</button></div><dialog data-dialog="friends"></dialog>';
  document.body.append(root);
  const account = root.querySelector('button')!;
  account.getClientRects = () => [{}] as unknown as DOMRectList; // jsdom has no layout
  const dialog = root.querySelector('dialog')!;
  const dock = createDock();
  root.append(dock.el);
  for (const id of ['session', 'plant', 'calendar', 'tools']) dock.addSection({ id, title: id, mount: () => {} });
  dock.addSection({ id: 'later', title: 'nothing yet' });

  const store = createStore({ ...createDefaultState(T0), ...opts.own }, reducer);
  const bus = createEventBus();
  const said: string[] = [];
  const toasts: Array<{ text: string; action?: { label: string; run(): void } }> = [];
  let guest: GuestGarden | null = null;
  const ctx = {
    deps: { root, store, bus, clock: createManualClock(T0), getSpecies: (id: string) => ({ name: id === 'maple' ? 'Maple' : 'Violet' }), sceneries: [{ id: 'coast', name: 'Greek coast', blurb: '' }, { id: 'oasis', name: 'Oasis', blurb: '' }], drawOverview: () => false },
    mode: () => 'garden',
    announce: (t: string) => said.push(t),
    openDialogs: () => (dialog.open ? ['friends'] : []),
    closeDialog: () => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    },
    changed: () => {},
    get guest() {
      return guest;
    },
    setGuest: (g: GuestGarden | null) => (guest = g),
  } as unknown as UIContext;

  const theirs = { ...createDefaultState(T0), scenery: 'coast' as GardenState['scenery'] };
  let changed!: (visiting: boolean) => void;
  const driver = {
    load: vi.fn<VisitDriver['load']>(async () => ok),
    enter: vi.fn(async () => {}),
    leave: vi.fn(async () => {}),
    gardens: () => opts.gardens ?? [{ sceneryId: 'coast', plants: 3 }, { sceneryId: 'oasis', plants: 1 }],
    show: vi.fn(async (id: GardenState['scenery']) => void (theirs.scenery = id)),
    state: () => theirs,
    draw: () => true,
    onChange: (fn: (visiting: boolean) => void) => ((changed = fn), () => {}),
  } satisfies VisitDriver;
  let signedIn = true;
  const watchers: Array<() => void> = [];
  const shell = {
    host: { ctx, root, dock },
    toast: (t: (typeof toasts)[number]) => toasts.push(t),
    user: () => ({ signedIn }),
    onUser: (fn: () => void) => watchers.push(fn),
    visit: { register: vi.fn(), current: () => null },
  } as unknown as AccountShell;
  const visits = attachVisit(shell, driver);
  const bar = root.querySelector<HTMLElement>('[data-ui="visit-bar"]')!;
  const shown = () => dock.sections().filter((s) => s.visible).map((s) => s.id);
  const logOut = () => {
    signedIn = false;
    for (const fn of watchers) fn();
  };
  return { changed: (visiting: boolean) => changed(visiting), root, account, dialog, dock, store, bus, said, toasts, ctx, driver, visits, bar, shown, logOut };
}

beforeEach(() => {
  window.scrollTo = vi.fn() as never;
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
  } as never;
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

describe('arriving', () => {
  it('waits for the garden, then closes the list, puts the bar up and takes the focus there', async () => {
    const t = setup();
    t.dialog.open = true;
    let answer!: (r: typeof ok) => void;
    t.driver.load.mockReturnValue(new Promise((r) => (answer = r)));
    const going = t.visits.visit(MIKA);
    await settle();
    expect([t.dialog.open, t.bar.hidden, t.visits.active()]).toEqual([true, true, false]);
    answer(ok);
    expect(await going).toEqual({ ok: true });
    await settle();
    expect([t.dialog.open, t.bar.hidden, t.visits.active()]).toEqual([false, false, true]);
    expect(t.bar.textContent).toContain("You're visiting Mika's garden");
    expect(document.activeElement).toBe(t.bar);
    expect(t.said).toEqual(["You're visiting Mika's garden."]);
    expect(t.root.querySelector('.stage')!.getAttribute('aria-label')).toBe("Mika's garden");
    await t.visits.leave();
  });

  it('stays home and says why when the garden does not open', async () => {
    const t = setup();
    t.driver.load.mockResolvedValue({ kind: 'error', status: 403, message: '', code: 'resting' } as never);
    expect(await t.visits.visit(MIKA)).toEqual({ ok: false, text: "Mika's garden is private right now." });
    expect([t.visits.active(), t.driver.enter.mock.calls.length, t.ctx.guest]).toEqual([false, 0, null]);
  });

  it('does not go once the list was closed or another friend was asked for', async () => {
    const t = setup();
    t.dialog.open = true;
    const closed = t.visits.visit(MIKA);
    t.dialog.open = false;
    expect(await closed).toEqual({ ok: false, text: '' });
    const [first, second] = await Promise.all([t.visits.visit(MIKA), t.visits.visit(TOM)]);
    expect([first.ok, second.ok]).toEqual([false, true]);
    expect(t.bar.textContent).toContain("Tom's garden");
    await t.visits.leave();
  });

  it("shows their gardens and hides your sections; Study stays only while a session runs", async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    expect(t.shown()).toEqual(['visit']);
    const cards = [...t.dock.get('visit')!.body.querySelectorAll('.garden-card')];
    expect(cards.map((c) => c.querySelector('.garden-blurb')!.textContent)).toEqual(['3 plants', '1 plant']);
    (cards[1] as HTMLElement).click();
    expect(t.driver.show).toHaveBeenCalledWith('oasis');
    expect(cards.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(t.store.get().scenery, 'your own garden on view is yours').toBe('japanese-garden');
    t.store.dispatch({ type: 'state/replace', state: { ...t.store.get(), session: makeSession() } });
    expect(t.shown()).toEqual(['visit', 'session']);
    await t.visits.leave();
    expect(t.shown()).toEqual(['session', 'plant', 'calendar', 'tools']);
  });

  it('says so when nothing grows there', async () => {
    const t = setup({ gardens: [] });
    await t.visits.visit(MIKA);
    expect(t.dock.get('visit')!.body.textContent).toBe('No plants here yet.');
    await t.visits.leave();
  });
});

describe('going home', () => {
  const home = (t: ReturnType<typeof setup>) => {
    expect([t.visits.active(), t.bar.hidden, t.ctx.guest, t.driver.leave.mock.calls.length]).toEqual([false, true, null, 1]);
    expect(t.root.querySelector('canvas')!.getAttribute('aria-label')).toBe('Your garden. Click.');
    expect(document.activeElement).toBe(t.account);
    expect(t.said.at(-1)).toBe("You're back in your garden.");
  };
  const esc = (target: EventTarget = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  it('by the button, which also drops the history entry', async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    expect(history.state).toEqual({ visit: true });
    t.bar.querySelector('button')!.click();
    await settle();
    home(t);
    expect(history.state).toBeNull();
  });

  it('by the browser’s Back', async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    history.back();
    await settle();
    home(t);
  });

  it('by Esc, once nothing else wants it', async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    t.root.classList.add('has-plant-story');
    esc();
    t.root.classList.remove('has-plant-story');
    const field = t.root.appendChild(document.createElement('input'));
    field.addEventListener('keydown', (e) => e.preventDefault());
    esc(field);
    await settle();
    expect(t.visits.active()).toBe(true);
    esc();
    await settle();
    home(t);
  });

  it('and out again at once, with one history entry per visit', async () => {
    const t = setup();
    const entries = vi.spyOn(history, 'pushState');
    await t.visits.visit(MIKA);
    await t.visits.visit(TOM);
    expect(entries).toHaveBeenCalledTimes(1);
    void t.visits.leave();
    expect(await t.visits.visit(MIKA)).toEqual({ ok: true });
    await settle();
    expect(t.visits.active(), 'the old entry leaving does not end the new visit').toBe(true);
    await t.visits.leave();
  });

  it('when the engine could not paint their garden', async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    t.changed(false);
    await settle();
    expect([t.visits.active(), t.bar.hidden, t.ctx.guest]).toEqual([false, true, null]);
  });

  it('when the account leaves this device', async () => {
    const t = setup();
    await t.visits.visit(MIKA);
    t.logOut();
    await settle();
    expect(t.visits.active()).toBe(false);
  });
});

it('a session of yours that ends meanwhile is told by a toast with the way home', async () => {
  const t = setup();
  const done = () => t.bus.emit('session:complete', { session: makeSession(), plant: makePlant({ speciesId: 'maple' }), pressed: null } as never);
  done();
  expect(t.toasts).toEqual([]);
  await t.visits.visit(MIKA);
  done();
  expect(t.toasts).toMatchObject([{ text: 'Your maple has bloomed.', action: { label: 'Back to my garden' } }]);
  t.toasts[0]!.action!.run();
  await settle();
  expect(t.visits.active()).toBe(false);
});

it('a guest card tells the month and nothing of the study', () => {
  const t = setup();
  void t.visits.visit(MIKA);
  return settle().then(() => {
    const at = new Date(2026, 2, 15).getTime();
    expect(t.ctx.guest!.facts({ completedAt: at } as never)).toEqual([expect.stringMatching(/^Bloomed in March/)]);
    return t.visits.leave();
  });
});
