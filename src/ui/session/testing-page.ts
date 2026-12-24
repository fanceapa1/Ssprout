import { createManualClock } from '../../core/clock';
import { createSessionController } from '../../core/controller';
import { createEventBus } from '../../core/events';
import { createScheduler } from '../../core/schedule-controller';
import { MINUTE_MS } from '../../core/session';
import { createDefaultState, createReducer, createStore, type GardenState } from '../../core/state';
import { EVERYWHERE } from '../../plants/biomes';
import type { SpeciesDef } from '../../plants/types';
import type { Slot } from '../../scene/geometry';
import type { GuestGarden, UIContext } from '../context';
import { h } from '../dom';
import type { Layout, LayoutMode } from '../shell/layout';
import { createPanels } from '../shell/panels';
import type { UIDeps, UIMode } from '../types';
import { createSessions } from './sessions';
import { createTimer, type RunningNote } from './timer';

/** The timer block and the Sessions panel on a real controller and a hand-set clock, for tests and the studio. */
export const NOW = new Date(2026, 11, 24, 14, 35).getTime();

const plant = (id: string, name: string): SpeciesDef => ({
  id,
  name,
  range: EVERYWHERE,
  tier: 1,
  habitats: ['meadow'],
  sizeClass: 'small',
  size: { w: 10, h: 10 },
  anchor: { x: 0.5, y: 1 },
  description: '',
  bloomColor: '#fff',
  pollinators: true,
  draw: () => {},
});
const SPECIES = [plant('japanese-iris', 'Japanese Iris'), plant('camellia', 'Camellia')];
const SLOTS: Slot[] = ['a', 'b', 'c', 'd'].map((id) => ({ id, x: 0, y: 0, habitat: 'meadow', maxSize: 'large', scale: 1 }));
const idle = { start: () => () => undefined };

export interface SessionPageOptions {
  mode?: LayoutMode;
  state?: Partial<GardenState>;
  widget?: UIDeps['widget'];
  running?: RunningNote;
  /** a UI delay in ms (default: as asked) */
  delay?(ms: number): number;
}

export function createSessionPage(o: SessionPageOptions = {}) {
  const clock = createManualClock(NOW);
  const bus = createEventBus();
  const getSpecies = (id: string) => SPECIES.find((s) => s.id === id);
  const reducer = createReducer({ getSpecies, getSlot: (_, id) => SLOTS.find((s) => s.id === id) });
  const store = createStore({ ...createDefaultState(NOW), ...o.state }, reducer);
  const controller = createSessionController({ store, clock, bus, species: SPECIES, slots: SLOTS, ticker: idle, seed: 1 });
  const schedules = createScheduler({ store, clock, bus, ticker: idle, seed: 1 });

  let mode = o.mode ?? 'desk';
  const modes = new Set<(m: LayoutMode) => void>();
  const layout: Layout = { mode: () => mode, onChange: (fn) => (modes.add(fn), () => void modes.delete(fn)), dispose: () => undefined };
  const root = h('div', { id: 'ui', 'data-layout': mode, 'data-tone': 'day' });
  const said: string[] = [];
  const starts: (string | null)[] = [];
  const page = { mode: 'garden' as UIMode, guest: null as GuestGarden | null };
  const ctx = {
    deps: { root, controller, store, bus, clock, getSpecies, schedules, widget: o.widget },
    announce: (text: string) => void said.push(text),
    mode: () => page.mode,
    changed: () => undefined,
    delay: o.delay ?? ((ms: number) => ms),
    openDialogs: () => [],
    get guest() {
      return page.guest;
    },
  } as unknown as UIContext;

  const panels = createPanels({ root, layout, garden: () => [timer.el], bars: () => [...root.querySelectorAll<HTMLElement>('[data-ui="nav"]')] });
  const start = (_: HTMLElement, from?: { name: string }): void => void starts.push(from?.name ?? null);
  const sessions = createSessions(ctx, { panels, start });
  panels.add(sessions.def);
  panels.add({ id: 'progress', title: 'Progress', size: 'narrow', mount: () => undefined });
  const timer = createTimer(ctx, { layout, panels, start, running: o.running, sessions: (opener) => panels.open('sessions', { opener }) });
  root.prepend(timer.veil, timer.el, timer.strip);

  function render(): void {
    timer.render();
    sessions.render();
  }
  return {
    root,
    ctx,
    clock,
    bus,
    store,
    controller,
    schedules,
    layout,
    panels,
    timer,
    sessions,
    page,
    said,
    /** the names Start was pressed for; null: a new session */
    starts,
    render,
    setLayout(next: LayoutMode): void {
      mode = next;
      root.dataset.layout = next;
      for (const fn of modes) fn(next);
    },
    /** start a session in the next free spot; 75 min are 35, break 5, 35 */
    begin(taskName = 'Biology ch. 4', goalMinutes = 75, speciesId = 'japanese-iris', slotId?: string): boolean {
      const state = store.get();
      const taken = [state.session, ...state.waiting].map((s) => s?.slotId);
      const ok = controller.start({ taskName, goalMinutes, planId: goalMinutes === 75 ? 'pomodoro' : 'unbroken', speciesId, slotId: slotId ?? SLOTS.find((s) => !taken.includes(s.id))!.id });
      render();
      return ok;
    },
    advance(minutes: number): void {
      clock.advance(minutes * MINUTE_MS);
      controller.check();
      render();
    },
    dispose(): void {
      timer.dispose();
      panels.dispose();
      schedules.dispose();
      controller.dispose();
    },
  };
}
export type SessionPage = ReturnType<typeof createSessionPage>;
