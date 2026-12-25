import { describe, expect, it, vi } from 'vitest';
import type { NotificationAnswer, PlantingDraft, UIDeps } from '../types';
import { createStartFlow } from './begin';

/** Starting a session: the draft, the order inside the click, and the one question to the browser. */
const LINK = { scheduleId: 's', date: '2026-12-24' };

function setup(over: { active?: string | null; canStart?: boolean; refuse?: boolean; asked?: 'unasked' | 'granted' | 'denied'; muted?: boolean; bell?: boolean } = {}) {
  const calls: string[] = [];
  let active = over.active ?? null;
  const settings = { notifications: over.asked ?? 'unasked', bell: over.bell };
  const start = vi.fn(() => {
    calls.push('start');
    if (over.refuse) return false;
    active = 'new';
    return true;
  });
  const link = vi.fn();
  const linkByName = vi.fn();
  const notifications = {
    supported: true,
    permission: vi.fn((): NotificationAnswer => 'default'),
    request: vi.fn(async (): Promise<NotificationAnswer> => (calls.push('ask'), 'granted')),
  };
  const deps = {
    controller: {
      status: () => ({ session: active ? { id: active } : null, canStart: over.canStart ?? true }),
      start,
      recommendPlans: () => [{ id: 'unbroken' }, { id: 'pomodoro' }],
      updateSettings: (patch: Partial<typeof settings>) => (Object.assign(settings, patch), true),
    },
    store: { get: () => ({ session: active ? { id: active } : null, settings }) },
    getSpecies: (id: string) => (id === 'iris' ? { name: 'Japanese Iris' } : undefined),
    schedules: { link, linkByName },
    audio: { isMuted: () => over.muted ?? false, unlock: () => calls.push('sound') },
    notifications,
  };
  const draft: PlantingDraft = { taskName: ' Biology ', goalMinutes: 75, planId: 'pomodoro', speciesId: 'iris', slotId: 'shore-1' };
  const flow = createStartFlow(deps as unknown as UIDeps, draft);
  return { flow, draft, calls, start, link, linkByName, notifications, settings, switchTo: (id: string) => (active = id) };
}

describe('prepare', () => {
  it('refuses at three growing and leaves the draft alone', () => {
    const t = setup({ canStart: false });
    expect(t.flow.prepare({ taskName: 'Essay', goalMinutes: 50, planId: null, link: LINK })).toBe(false);
    expect(t.draft.taskName).toBe(' Biology ');
  });

  it('fills the draft from a planned session; a normal start afterwards forgets it', () => {
    const t = setup();
    expect(t.flow.prepare({ taskName: 'Essay', goalMinutes: 50, planId: 'pomodoro', link: LINK })).toBe(true);
    expect(t.draft).toMatchObject({ taskName: 'Essay', goalMinutes: 50, link: LINK });
    t.flow.prepare();
    expect(t.draft).toMatchObject({ taskName: '', link: null });
  });

  it('knows when another session took over meanwhile', () => {
    const t = setup({ active: 'one' });
    t.flow.prepare();
    expect(t.flow.overtaken()).toBe(false);
    t.switchTo('two');
    expect(t.flow.overtaken()).toBe(true);
  });
});

describe('begin', () => {
  it('starts what was chosen and keeps only the time and the plan for next time', () => {
    const t = setup();
    expect(t.flow.begin()).toEqual({ plantName: 'Japanese Iris', minutes: 75 });
    expect(t.start).toHaveBeenCalledWith({ taskName: 'Biology', goalMinutes: 75, planId: 'pomodoro', speciesId: 'iris', slotId: 'shore-1' });
    expect(t.draft).toEqual({ taskName: '', goalMinutes: 75, planId: 'pomodoro', speciesId: null, slotId: null, link: null });
    expect(t.link).not.toHaveBeenCalled();
    expect(t.linkByName).toHaveBeenCalledExactlyOnceWith('new');
  });

  it('an empty name is a Study session; an unknown plant still has words', () => {
    const t = setup();
    Object.assign(t.draft, { taskName: '  ', speciesId: 'x' });
    expect(t.flow.begin()?.plantName).toBe('Your seedling');
    expect(t.start).toHaveBeenCalledWith(expect.objectContaining({ taskName: 'Study session' }));
  });

  it('links a planned session to the one that began; its breaks are not the next one’s', () => {
    const t = setup();
    Object.assign(t.draft, { link: LINK, chosenPlan: 'unbroken' });
    t.flow.begin();
    expect(t.link).toHaveBeenCalledWith(LINK, 'new');
    expect(t.linkByName).not.toHaveBeenCalled();
    expect(t.draft.chosenPlan).toBeNull();
  });

  it('does nothing without a plant, a spot and a plan, and keeps the draft when refused', () => {
    for (const key of ['speciesId', 'slotId', 'planId'] as const) {
      const t = setup();
      t.draft[key] = null;
      expect(t.flow.begin()).toBeNull();
      expect(t.calls).toEqual([]);
    }
    const t = setup({ refuse: true });
    expect(t.flow.begin()).toBeNull();
    expect(t.draft.speciesId).toBe('iris');
  });

  it('wakes the sound and asks for notifications inside the click, before the start', () => {
    const t = setup();
    t.flow.begin();
    expect(t.calls).toEqual(['sound', 'ask', 'start']);
    const muted = setup({ muted: true });
    muted.flow.begin();
    expect(muted.calls).toEqual(['ask', 'start']);
    // the bell alone needs this tap too
    const bell = setup({ muted: true, bell: true });
    bell.flow.begin();
    expect(bell.calls).toEqual(['sound', 'ask', 'start']);
  });
});

describe('the notification question', () => {
  it.each([
    ['granted', 'granted'],
    ['denied', 'denied'],
    ['default', 'denied'],
  ] as const)('the answer %s is kept as %s', async (answer, kept) => {
    const t = setup();
    t.notifications.request.mockResolvedValue(answer);
    t.flow.begin();
    await vi.waitFor(() => expect(t.settings.notifications).toBe(kept));
  });

  it('a request that fails counts as no', async () => {
    const t = setup();
    t.notifications.request.mockRejectedValue(new Error('no'));
    t.flow.begin();
    await vi.waitFor(() => expect(t.settings.notifications).toBe('denied'));
  });

  it('is asked once, and not where the browser has already answered or cannot ask', () => {
    const asked = setup({ asked: 'denied' });
    asked.flow.begin();
    const answered = setup();
    answered.notifications.permission.mockReturnValue('granted');
    answered.flow.begin();
    const cannot = setup();
    cannot.notifications.supported = false;
    cannot.flow.begin();
    expect([asked, answered, cannot].map((t) => t.notifications.request.mock.calls.length)).toEqual([0, 0, 0]);
    expect([answered, cannot].map((t) => t.settings.notifications)).toEqual(['granted', 'denied']);
  });
});
