// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKeepAwake, type KeepAwake } from './keep-awake';

/** The screen's lock on a browser that counts how many are held. */
let awake: KeepAwake | null = null;
let shown: DocumentVisibilityState = 'visible';
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function setup(o: { refuse?: boolean } = {}) {
  const state = { running: false, held: 0, asked: 0, refuse: o.refuse ?? false, takeBack: (): void => undefined };
  const source = {
    async request() {
      state.asked++;
      if (state.refuse) throw new Error('NotAllowedError');
      state.held++;
      let live = true;
      let told = (): void => undefined;
      const free = (): void => {
        if (!live) return;
        live = false;
        state.held--;
        told();
      };
      state.takeBack = free;
      return { release: async () => free(), addEventListener: (_: 'release', fn: () => void) => void (told = fn) };
    },
  };
  awake = createKeepAwake({ running: () => state.running, source });
  const step = async (running = state.running): Promise<number> => {
    state.running = running;
    awake!.sync();
    await flush();
    return state.held;
  };
  const show = async (next: DocumentVisibilityState): Promise<number> => {
    shown = next;
    if (next === 'hidden') state.takeBack();
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    return state.held;
  };
  return { state, step, show };
}

beforeEach(() => {
  localStorage.clear();
  shown = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => shown);
});
afterEach(() => {
  awake?.dispose();
  vi.restoreAllMocks();
});

describe('the screen stays on', () => {
  it('while a session runs, once, and not when paused or done', async () => {
    const { state, step } = setup();
    expect(await step(false)).toBe(0);
    expect(await step(true)).toBe(1);
    await step();
    expect([await step(), state.asked]).toEqual([1, 1]);
    expect(await step(false)).toBe(0);
    expect(await step(true)).toBe(1);
  });

  it('lets go when the page is hidden and takes it again on return', async () => {
    const { state, step, show } = setup();
    await step(true);
    expect(await show('hidden')).toBe(0);
    expect([await step(), state.asked]).toEqual([0, 1]);
    expect(await show('visible')).toBe(1);
  });

  it('a pause while the browser still answers leaves nothing held', async () => {
    const { state } = setup();
    state.running = true;
    awake!.sync();
    state.running = false;
    awake!.sync();
    await flush();
    expect(state.held).toBe(0);
  });

  it('refused: asks again on the next tap, not on every tick', async () => {
    const { state, step } = setup({ refuse: true });
    await step(true);
    await step();
    expect([await step(), state.asked]).toEqual([0, 1]);
    state.refuse = false;
    document.dispatchEvent(new Event('click'));
    await flush();
    expect([state.held, state.asked]).toEqual([1, 2]);
  });

  it('is on until turned off, and this device remembers', async () => {
    const { state, step } = setup();
    expect(awake!.on()).toBe(true);
    await step(true);
    awake!.set(false);
    await flush();
    expect(state.held).toBe(0);
    awake!.dispose();
    const next = setup();
    expect([awake!.on(), await next.step(true)]).toEqual([false, 0]);
    awake!.set(true);
    await flush();
    expect([next.state.held, localStorage.length]).toEqual([1, 0]);
  });

  it('without the API there is nothing to offer', () => {
    const k = createKeepAwake({ running: () => true, source: null });
    k.sync();
    expect(k.supported).toBe(false);
    k.dispose();
  });
});
