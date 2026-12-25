import { describe, expect, it } from 'vitest';
import { loadState, saveState, STORAGE_KEY, validateState, type StorageLike } from './persistence';
import { createDefaultState, reducer, type Action, type GardenState } from './state';
import { makePlant, makePressed, makeSession, MIN, plan, T0 } from './testing';
import { activeTips, allTips, getTip, grownEnoughToName, isRetired, NAME_TIP_MINUTES, NAME_TIP_SESSIONS, TIP_IDS, TIPS, tipsRetiredBy } from './tips';

const ids = (state: GardenState, ctx?: Parameters<typeof activeTips>[1]) => activeTips(state, ctx).map((t) => t.id);
const run = (s: GardenState, ...a: Action[]) => a.reduce(reducer, s);

const idle = () => createDefaultState(T0);
const POMODORO = plan([25, -5, 25]);
/** one session done before */
const studied = (s: GardenState): GardenState => ({ ...s, stats: { ...s.stats, completed: 1 } });
const inSession = (over = {}) => ({ ...idle(), session: makeSession({ plan: POMODORO, ...over }) });
const startAction = (over: Partial<Extract<Action, { type: 'session/start' }>> = {}): Action => ({
  type: 'session/start',
  id: 's',
  taskName: 'Task',
  goalMinutes: 25,
  plan: plan([25]),
  speciesId: 'violet',
  slotId: 'meadow-1',
  seed: 1,
  now: T0,
  weather: 'sun',
  ...over,
});

describe('tip registry', () => {
  it('has the contract ids with short, kind copy', () => {
    expect(TIP_IDS).toEqual([
      'task',
      'duration',
      'plan',
      'placement',
      'swap',
      'notifications',
      'keep-open',
      'widget',
      'bell',
      'switch',
      'pressed',
      'schedule',
      'sound',
      'name-garden',
    ]);
    for (const t of TIPS) {
      expect(t.copy.length).toBeGreaterThan(10);
      expect(t.copy.length).toBeLessThan(110);
      expect(t.copy).not.toMatch(/!/); // calm: no exclamation marks
    }
    expect(getTip('duration')!.copy).toBe('Longer sessions can grow more kinds of plants.');
    expect(getTip('plan')!.copy).toBe('Breaks start and end by themselves. Your plant is watered for you.');
    // “they start off” can also be read as “they begin”
    expect(getTip('sound')!.copy).toBe('Garden sounds are off at first.');
    expect(getTip('nope')).toBeUndefined();
  });
});

describe('activeTips', () => {
  it('idle: the start-flow tips and notifications; sound only once a session is done', () => {
    expect(ids(idle())).toEqual(['task', 'duration', 'plan', 'placement', 'notifications']);
    expect(ids(studied(idle()))).toEqual(['task', 'duration', 'plan', 'placement', 'notifications', 'sound']);
  });

  it('the breaks tip needs a chosen plan that has breaks', () => {
    expect(ids(idle(), { breaks: false })).not.toContain('plan');
    expect(ids(idle(), { breaks: true })).toContain('plan');
  });

  it('swap appears once there are plants to replace (or when the UI says so)', () => {
    expect(ids({ ...idle(), plants: [makePlant()] })).toContain('swap');
    expect(ids({ ...idle(), plants: [makePlant()] }, { swapAvailable: false })).not.toContain('swap');
  });

  it('notifications tip disappears once permission was asked', () => {
    const s = run(idle(), { type: 'settings/update', patch: { notifications: 'denied' } });
    expect(ids(s)).not.toContain('notifications');
  });

  it('a browser without notifications is promised none', () => {
    const s = ids(idle(), { notificationsSupported: false });
    expect(s).toContain('keep-open');
    expect(s).not.toContain('notifications');
    expect(ids(idle())).not.toContain('keep-open');
  });

  it('during focus: widget (when supported) and the bell', () => {
    expect(ids(inSession())).toEqual(['widget', 'bell']);
    expect(ids(inSession(), { widgetSupported: false })).toEqual(['bell']);
  });

  it('the bell is offered in the first session only, while it is off (ADR 0453)', () => {
    expect(ids(idle())).not.toContain('bell');
    expect(getTip('bell')!.action).toBe('Turn it on');
    expect(ids(run(inSession(), { type: 'settings/update', patch: { bell: true } }))).not.toContain('bell');
    const ended = { id: 'a', outcome: 'cancelled', taskName: 't', speciesId: 'violet', sceneryId: 'japanese-garden', slotId: 'meadow-1', seed: 1, plan: null, goalMinutes: 25, focusedMinutes: 5, startedAt: T0, endedAt: T0 + 5 * MIN } as const;
    expect(ids({ ...inSession(), log: [ended] })).not.toContain('bell');
  });

  it('a garden that learnt the old watering tip still loads, and the tip is gone (ADR 0441)', () => {
    const r = validateState({ ...idle(), tips: { water: 'seen', sound: 'seen' } });
    if (!r.ok) throw new Error('did not load');
    expect(r.value.state.tips).toEqual({ water: 'seen', sound: 'seen' });
    expect(getTip('water')).toBeUndefined();
    expect(allTips(r.value.state).map((t) => t.id)).not.toContain('water');
  });

  it('pressed appears once the herbarium has something in it', () => {
    expect(ids({ ...idle(), pressed: [makePressed()] })).toContain('pressed');
  });

  it('retired tips are never active', () => {
    const s = run(idle(), { type: 'tip/retire', id: 'duration' }, { type: 'tip/retire', id: 'sound' });
    expect(ids(s)).toEqual(['task', 'plan', 'placement', 'notifications']);
    expect(isRetired(s, 'duration')).toBe(true);
  });

  it('allTips lists every tip with its retired flag', () => {
    const list = allTips(run(idle(), { type: 'tip/retire', id: 'swap' }));
    expect(list.map((t) => t.id)).toEqual(TIP_IDS.filter((id) => id !== 'name-garden' && id !== 'keep-open'));
    expect(list.filter((t) => t.retired).map((t) => t.id)).toEqual(['swap']);
    expect(allTips(idle(), { accounts: true }).map((t) => t.id)).toEqual(TIP_IDS.filter((id) => id !== 'keep-open'));
  });
});

describe('the naming tip (accounts only, plan §2.4)', () => {
  const finished = (completed: number, totalMinutes: number): GardenState => ({ ...idle(), stats: { ...idle().stats, completed, totalMinutes } });
  const on = { accounts: true, naming: true };

  it('waits for the third finished session or 60 focused minutes, whichever comes first', () => {
    expect(ids(finished(2, 50), on)).not.toContain('name-garden');
    expect(ids(finished(3, 30), on)).toContain('name-garden');
    expect(ids(finished(1, 60), on)).toContain('name-garden');
    expect(grownEnoughToName(finished(NAME_TIP_SESSIONS, 0))).toBe(true);
    expect(grownEnoughToName(finished(0, NAME_TIP_MINUTES - 1))).toBe(false);
  });

  it('never without the account layer, nor when it does not offer naming (named, or this device only)', () => {
    expect(ids(finished(5, 200))).not.toContain('name-garden');
    expect(ids(finished(5, 200), { naming: true })).not.toContain('name-garden');
    expect(ids(finished(5, 200), { accounts: true })).not.toContain('name-garden');
    expect(ids(finished(5, 200), { accounts: true, naming: false })).not.toContain('name-garden');
  });

  it('never while a session grows, and never once retired', () => {
    expect(ids({ ...finished(5, 200), session: makeSession({ plan: POMODORO }) }, on)).not.toContain('name-garden');
    expect(ids(run(finished(5, 200), { type: 'tip/retire', id: 'name-garden' }), on)).not.toContain('name-garden');
  });

  it('points at the account button, with its one line', () => {
    expect(getTip('name-garden')).toMatchObject({ anchor: 'account', copy: 'Sign up to save your garden and open it on any device.' });
  });

  it('no action retires it by itself: the account layer does (ADR 0414)', () => {
    const s = finished(5, 200);
    expect(tipsRetiredBy(startAction(), s, reducer(s, startAction()))).not.toContain('name-garden');
  });
});

describe('tipsRetiredBy', () => {
  const step = (prev: GardenState, a: Action) => tipsRetiredBy(a, prev, reducer(prev, a));

  it('starting retires task, duration and placement', () => {
    expect(step(idle(), startAction())).toEqual(['task', 'duration', 'placement']);
  });

  it('starting with breaks also retires plan; into an occupied slot also swap', () => {
    expect(step(idle(), startAction({ plan: POMODORO, goalMinutes: 55 }))).toContain('plan');
    expect(step({ ...idle(), plants: [makePlant({ id: 'old' })] }, startAction())).toContain('swap');
  });

  it('watering in a break retires nothing: it happens by itself', () => {
    expect(step(inSession(), { type: 'session/water', blockIndex: 1, now: T0 + 26 * MIN })).toEqual([]);
  });

  it('toggling sound retires sound; answering permission retires notifications', () => {
    expect(step(idle(), { type: 'settings/update', patch: { muted: false } })).toEqual(['sound']);
    expect(step(inSession(), { type: 'settings/update', patch: { bell: true } })).toEqual(['bell']);
    expect(step(idle(), { type: 'settings/update', patch: { notifications: 'granted' } })).toEqual(['notifications']);
  });

  it('planning a session retires schedule', () => {
    const s: GardenState = {
      ...idle(),
      log: [{ id: 'a', outcome: 'completed', taskName: 't', speciesId: 'violet', sceneryId: 'japanese-garden', slotId: 'meadow-1', seed: 1, plan: null, goalMinutes: 25, focusedMinutes: 25, startedAt: T0, endedAt: T0 + 25 * MIN }],
    };
    expect(ids(idle())).not.toContain('schedule'); // not before a first bloom
    expect(ids(s)).toContain('schedule');
    const add: Action = {
      type: 'schedule/add',
      schedule: { id: 'x', name: 'n', date: '2026-10-23', time: '09:00', lengthMinutes: null, planId: null, repeat: 'none', until: null, notes: {}, createdAt: 0 },
    };
    expect(step(s, add)).toEqual(['schedule']);
    expect(ids(reducer(s, add))).not.toContain('schedule');
  });

  it('nothing for no-op actions, already retired tips or unrelated actions', () => {
    expect(step(inSession(), startAction({ id: 't' }))).toEqual([]);
    const retired = run(idle(), { type: 'tip/retire', id: 'duration' });
    expect(step(retired, startAction())).toEqual(['task', 'placement']);
    expect(step(idle(), { type: 'fauna/seen', id: 'koi-1' })).toEqual([]);
  });
});

describe('dismissing a tip (ADR 0211)', () => {
  const dismiss = (id: string): Action => ({ type: 'tip/retire', id, reason: 'dismissed' });

  it('retires the tip exactly like using it: never active again, listed as retired', () => {
    const s = run(studied(idle()), dismiss('notifications'));
    expect(s.tips).toEqual({ notifications: 'seen' });
    expect(isRetired(s, 'notifications')).toBe(true);
    expect(ids(s)).not.toContain('notifications');
    expect(allTips(s).find((t) => t.id === 'notifications')?.retired).toBe(true);
    // the next waiting tip is still there to take its turn
    expect(ids(s)).toContain('sound');
  });

  it('is a no-op for a tip already retired (used or dismissed) and for an empty id', () => {
    const used = run(idle(), { type: 'tip/retire', id: 'sound' });
    expect(reducer(used, dismiss('sound'))).toBe(used);
    const dismissed = run(idle(), dismiss('sound'));
    expect(reducer(dismissed, dismiss('sound'))).toBe(dismissed);
    expect(reducer(dismissed, { type: 'tip/retire', id: 'sound' })).toBe(dismissed);
    expect(reducer(idle(), dismiss(''))).toEqual(idle());
  });

  it('persists: a dismissed tip stays retired after a save and a load', () => {
    const map = new Map<string, string>();
    const storage: StorageLike = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
    expect(saveState(storage, run(idle(), dismiss('sound'))).ok).toBe(true);
    expect(JSON.parse(map.get(STORAGE_KEY)!).tips).toEqual({ sound: 'seen' });
    const loaded = loadState(storage, T0);
    expect(loaded.status).toBe('loaded');
    expect(isRetired(loaded.state, 'sound')).toBe(true);
    expect(ids(loaded.state)).not.toContain('sound');
  });

  it('dismissing does not count as using a mechanism', () => {
    expect(tipsRetiredBy(dismiss('sound'), idle(), reducer(idle(), dismiss('sound')))).toEqual([]);
  });
});
