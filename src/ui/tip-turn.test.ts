import { describe, expect, it } from 'vitest';
import { createManualClock } from '../core/clock';
import { createTipTurn, TIP_FOCUS_MS, type TipMoment } from './tip-turn';

/** How long a note may stay in focus, and which (ADR 0457). */
function setup(from: Partial<TipMoment> = {}) {
  const clock = createManualClock(0);
  const moment: TipMoment = { phase: 'idle', session: null, block: 0, ...from };
  const turn = createTipTurn({ now: clock.now, moment: () => moment });
  const go = (m: Partial<TipMoment>) => void Object.assign(moment, m);
  /** the bell's note stands for `ms`; true when its time is up */
  const stand = (ms: number, held = false) => {
    if (!turn.allows('bell')) return true;
    turn.take('bell');
    turn.count('bell', held);
    clock.advance(ms);
    return turn.count('bell', held);
  };
  return { turn, go, stand };
}
const FOCUS: TipMoment = { phase: 'focus', session: 'a', block: 0 };

describe('a note’s time in focus', () => {
  it('has no say outside focus', () => {
    const t = setup();
    for (const phase of ['idle', 'break', 'paused'] as const) {
      t.go({ phase });
      expect(t.stand(10 * TIP_FOCUS_MS)).toBe(false);
      expect(t.turn.allows('widget')).toBe(true);
    }
  });

  it('is one note in a block: no other takes its place, also when the first was dismissed', () => {
    const t = setup();
    t.go(FOCUS);
    expect(t.stand(1000)).toBe(false);
    expect(t.turn.allows('widget')).toBe(false);
    expect(t.stand(TIP_FOCUS_MS)).toBe(true);
    expect([t.turn.allows('bell'), t.turn.allows('widget')]).toEqual([false, false]);
  });

  it('a pause and a switch go on with the same turn; the break gives the next one', () => {
    const t = setup();
    t.go(FOCUS);
    t.stand(15_000);
    t.go({ phase: 'paused' });
    expect(t.stand(600_000)).toBe(false);
    t.go(FOCUS);
    expect(t.stand(4000)).toBe(false);
    t.go({ session: 'b', block: 2 });
    expect(t.stand(2000)).toBe(true);
    t.go(FOCUS);
    expect(t.turn.allows('bell')).toBe(false);
    t.go({ phase: 'break', block: 1 });
    expect(t.turn.allows('widget')).toBe(true);
    t.go({ ...FOCUS, block: 2 });
    expect(t.stand(TIP_FOCUS_MS - 1)).toBe(false);
  });

  it('a break nobody saw still gives the next one', () => {
    const t = setup();
    t.go(FOCUS);
    expect(t.stand(TIP_FOCUS_MS)).toBe(true);
    t.go({ block: 2 });
    expect(t.turn.allows('widget')).toBe(true);
  });

  it.each(['focus', 'paused'] as const)('a page opened in the middle of a block (%s) keeps quiet until the break', (phase) => {
    const t = setup({ ...FOCUS, phase });
    t.go(FOCUS);
    expect(t.turn.allows('bell')).toBe(false);
    t.go({ phase: 'break', block: 1 });
    expect(t.turn.allows('bell')).toBe(true);
  });
});
