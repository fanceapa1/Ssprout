// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Opening } from '../scenery/opening';
import { createOpeningNotice, FAILED_STAYS_MS, OPENED_STAYS_MS, OPENING_DELAY_MS, openingLine } from './opening';

function setup() {
  let value: Opening | null = null;
  let tell = () => {};
  const source = { get: () => value, subscribe: (fn: () => void) => ((tell = fn), () => {}) };
  const said: string[] = [];
  const card: Array<[string | null, boolean]> = [];
  const opened: string[] = [];
  const gone = vi.fn();
  const notice = createOpeningNotice(source, {
    nameOf: (id) => (id === 'coast' ? 'Greek coast' : 'Ksar oasis'),
    onChange: (p, shown) => card.push([p && `${p.id}:${p.phase}`, shown]),
    onOpened: (id) => opened.push(id),
    onGone: gone,
    announce: (t) => said.push(t),
    delay: (ms) => ms,
  });
  const set = (next: Opening | null) => ((value = next), tell());
  gone.mockClear();
  return { el: notice.el, said, card, opened, gone, set };
}

describe('opening a garden (ADR 0429)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('says nothing when the garden opens sooner than the delay', () => {
    const { el, said, card, opened, set } = setup();
    set({ id: 'coast', phase: 'opening' });
    expect(card.at(-1)).toEqual(['coast:opening', false]);
    expect(opened).toEqual([]);
    vi.advanceTimersByTime(OPENING_DELAY_MS - 1);
    set(null);
    vi.advanceTimersByTime(1000);
    expect(el.hidden).toBe(true);
    expect(said).toEqual([]);
    expect(card.at(-1)).toEqual([null, false]);
    expect(opened).toEqual(['coast']);
  });

  it('shows and announces the wait, moves to a second choice at once, and says when it is open', () => {
    const { el, said, opened, gone, set } = setup();
    set({ id: 'coast', phase: 'opening' });
    vi.advanceTimersByTime(OPENING_DELAY_MS);
    expect(el.hidden).toBe(false);
    expect(el.textContent).toBe('Opening the Greek coast…');
    set({ id: 'oasis', phase: 'opening' });
    expect(el.textContent).toBe('Opening the ksar oasis…');
    set(null);
    expect(el.textContent).toBe('The ksar oasis is open.');
    expect(el.querySelector<HTMLElement>('.opening-ring')!.hidden).toBe(true);
    expect(opened).toEqual(['oasis']);
    // whatever waits for its place is told once, when the last message has left
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(OPENED_STAYS_MS);
    expect(el.hidden).toBe(true);
    expect(gone).toHaveBeenCalledOnce();
    expect(said).toEqual(['Opening the Greek coast…', 'Opening the ksar oasis…', 'The ksar oasis is open.']);
  });

  it('shows a failure at once, without the ring, and takes it off the stage later', () => {
    const { el, said, card, opened, set } = setup();
    set({ id: 'coast', phase: 'opening' });
    set({ id: 'coast', phase: 'offline' });
    expect(el.textContent).toBe(openingLine('offline', 'Greek coast'));
    expect(el.querySelector<HTMLElement>('.opening-ring')!.hidden).toBe(true);
    expect(said).toEqual([el.textContent]);
    vi.advanceTimersByTime(FAILED_STAYS_MS);
    expect(el.hidden).toBe(true);
    expect(card.at(-1)).toEqual(['coast:offline', true]);
    expect(opened).toEqual([]);
  });
});
