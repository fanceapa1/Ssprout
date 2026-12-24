import { createManualClock, type ManualClock } from '../core/clock';
import { createEventBus } from '../core/events';
import { focusMinutes, recommendPlans } from '../core/plans';
import { createScheduler, type Scheduler } from '../core/schedule-controller';
import { createDefaultState, createStore, reducer, type ActiveSession, type SessionLogEntry, type Store } from '../core/state';
import { createCalendarPanel, type CalendarPanel } from './calendar-panel';
import type { UIContext } from './context';
import type { PreviewCache } from './previews';
import type { Layout } from './shell/layout';

/**
 * A made-up week for the calendar's studio and tests: Monday 21 to Sunday 27 December 2026, seen on
 * Thursday at 14:24, with one session growing, one ended early, one plan passed and two to come.
 */
export const FIXTURE_NOW = new Date(2026, 11, 24, 14, 24).getTime();
const MIN = 60_000;

const at = (day: number, hour: number, minute: number): number => new Date(2026, 11, day, hour, minute).getTime();
let serial = 0;

function entry(day: number, hour: number, minute: number, minutes: number, taskName: string, speciesId: string, over: Partial<SessionLogEntry> = {}): SessionLogEntry {
  const plan = recommendPlans(minutes)[0] ?? null;
  const startedAt = at(day, hour, minute);
  serial++;
  return {
    id: `fixture-${serial}`,
    outcome: 'completed',
    taskName,
    speciesId,
    sceneryId: 'japanese-garden',
    slotId: 'meadow-1',
    seed: 100 + serial,
    plan,
    goalMinutes: minutes,
    focusedMinutes: plan ? focusMinutes(plan) : minutes,
    startedAt,
    endedAt: startedAt + minutes * MIN,
    ...over,
  };
}

function growing(): ActiveSession {
  const startedAt = at(24, 13, 44);
  return {
    id: 'fixture-growing',
    taskName: 'Biology ch. 4',
    goalMs: 75 * MIN,
    plan: recommendPlans(75)[0]!,
    speciesId: 'japanese-iris',
    sceneryId: 'japanese-garden',
    slotId: 'pond-1',
    seed: 7,
    displacedPlantId: null,
    startedAt,
    pausedAt: null,
    pausedTotalMs: 0,
    skippedMs: 0,
    weather: 'sun',
    waterings: [],
    focusWaterings: 0,
    activeSince: startedAt,
  };
}

export interface CalendarFixture {
  clock: ManualClock;
  store: Store;
  scheduler: Scheduler;
  ctx: UIContext;
  calendar: CalendarPanel;
  said: string[];
  started: string[];
}

export function createCalendarFixture(opts: {
  layout: Layout;
  previews: PreviewCache;
  getSpecies: UIContext['deps']['getSpecies'];
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  empty?: boolean;
}): CalendarFixture {
  serial = 0;
  const clock = createManualClock(FIXTURE_NOW);
  const state = createDefaultState(FIXTURE_NOW);
  const log = [
    entry(2, 9, 0, 50, 'Statistics', 'cosmos'),
    entry(8, 10, 0, 50, 'Biology ch. 1', 'violet'),
    entry(8, 11, 0, 25, 'Vocabulary', 'white-clover'),
    entry(15, 9, 0, 50, 'Biology ch. 2', 'cosmos'),
    entry(15, 10, 0, 50, 'Organic chemistry', 'violet'),
    entry(15, 11, 0, 25, 'Vocabulary', 'white-clover'),
    entry(15, 15, 0, 25, 'Kanji', 'forget-me-not'),
    entry(15, 17, 0, 25, 'Kanji', 'dandelion'),
    entry(21, 10, 0, 50, 'Biology ch. 3', 'japanese-iris'),
    entry(21, 15, 0, 50, 'Statistics', 'cosmos'),
    entry(22, 14, 0, 50, 'Biology ch. 4', 'violet'),
    entry(23, 9, 30, 60, 'Organic chemistry', 'cosmos'),
    entry(23, 16, 0, 60, 'Essay draft', 'hydrangea'),
    entry(23, 18, 0, 50, 'Statistics', 'violet', { outcome: 'cancelled', focusedMinutes: 34, endedAt: at(23, 18, 34) }),
    entry(24, 9, 0, 50, 'Organic chemistry', 'cosmos'),
    entry(24, 11, 20, 10, 'Vocabulary', 'white-clover'),
  ];
  const store = createStore(opts.empty ? state : { ...state, log, session: growing() }, reducer);
  const scheduler = createScheduler({ store, clock, bus: createEventBus(), ticker: { start: () => () => undefined }, seed: 1 });
  if (!opts.empty) {
    scheduler.add({ name: 'Reading', date: '2026-12-22', time: '17:00', lengthMinutes: 50, planId: null, repeat: 'none' });
    scheduler.add({ name: 'Essay draft', date: '2026-12-24', time: '18:00', lengthMinutes: 50, planId: null, repeat: 'none' });
    scheduler.add({ name: 'Organic chemistry', date: '2026-12-25', time: '15:00', lengthMinutes: 50, planId: 'pomodoro', repeat: 'weekly' });
    scheduler.add({ name: 'Essay draft', date: '2026-12-26', time: '10:00', lengthMinutes: 90, planId: null, repeat: 'none' });
  }
  const said: string[] = [];
  const started: string[] = [];
  const ctx = {
    deps: { store, clock, getSpecies: opts.getSpecies, reducedMotion: true },
    previews: opts.previews,
    announce: (t: string) => void said.push(t),
    changed: () => undefined,
  } as unknown as UIContext;
  const calendar = createCalendarPanel(ctx, {
    scheduler,
    layout: opts.layout,
    storage: opts.storage ?? null,
    weekStartsOn: 1,
    startNow: (o) => void started.push(o.name),
  });
  return { clock, store, scheduler, ctx, calendar, said, started };
}
