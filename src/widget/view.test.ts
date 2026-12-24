import { describe, expect, it } from 'vitest';
import { session, status } from './test-helpers';
import { switchTarget, widgetView } from './view';

const speciesName = (id: string) => (id === 'japanese-iris' ? 'Japanese Iris' : undefined);

describe('widgetView', () => {
  it('idle: "No session running" and Open garden', () => {
    expect(widgetView(status())).toEqual({
      mode: 'idle',
      icon: null,
      word: '',
      task: '',
      time: '',
      note: 'No session running',
      segments: [],
      planLabel: '',
      growth: 0,
      buttons: [{ kind: 'open', label: 'Open garden', primary: false }],
      speciesId: null,
      seed: 0,
      switchTo: null,
    });
  });

  it('focus: icon, word, digits, the plan so far, growth from the timeline', () => {
    const v = widgetView(status('focus', { blockIndex: 2, blockRemainingMs: 20 * 60_000, totalRemainingMs: 20 * 60_000, growth: 0.6 }), { speciesName });
    expect(v).toMatchObject({ mode: 'focus', icon: 'sprout', word: 'Focus', task: 'Biology ch. 4', time: '20:00', note: '', growth: 0.6, seed: 7 });
    expect(v.segments.map((s) => [s.kind, s.minutes, Math.round(s.filled * 100)])).toEqual([
      ['focus', 25, 100],
      ['break', 10, 100],
      ['focus', 25, 20],
    ]);
    expect(v.planLabel).toBe('20 min left in all.');
    expect(v.buttons.map((b) => b.kind)).toEqual(['pause', 'open']);
  });

  it('break: says so plainly and asks for nothing', () => {
    const v = widgetView(status('break', { blockIndex: 1, block: { kind: 'break', minutes: 10 }, blockRemainingMs: 252_000, totalRemainingMs: 29.2 * 60_000 }));
    expect(v).toMatchObject({ mode: 'break', icon: 'drop', word: 'Break', time: '4:12', planLabel: 'Break. 30 min left in all.' });
    expect(v.buttons.map((b) => [b.kind, b.primary])).toEqual([
      ['skip', false],
      ['pause', false],
      ['open', false],
    ]);
  });

  it('paused: the digits stand, Resume is the main button', () => {
    const v = widgetView(status('paused', { blockRemainingMs: 600_000, growth: 0.6 }));
    expect(v).toMatchObject({ mode: 'paused', icon: 'pause', word: 'Paused', time: '10:00', growth: 0.6 });
    expect(v.buttons.map((b) => [b.kind, b.primary])).toEqual([
      ['resume', true],
      ['open', false],
    ]);
  });

  it('complete: the finished plant in full bloom, the plan full', () => {
    const v = widgetView(status(), { completed: session({ speciesId: 'japanese-iris' }), speciesName });
    expect(v).toMatchObject({ mode: 'complete', icon: 'check', word: 'Done', task: 'Biology ch. 4', time: '', note: 'Your Japanese Iris has bloomed', growth: 1, speciesId: 'japanese-iris' });
    expect(v.segments.every((s) => s.filled === 1)).toBe(true);
    expect(v.buttons).toEqual([{ kind: 'open', label: 'Open garden', primary: true }]);
    // no spot in the garden (ADR 0424)
    expect(widgetView(status(), { completed: session(), pressed: true }).note).toBe('Your plant was pressed and kept');
  });

  it('a running session wins over a remembered completion', () => {
    expect(widgetView(status('focus'), { completed: session() }).mode).toBe('focus');
  });

  it('clamps growth and the block’s share', () => {
    const v = widgetView(status('focus', { growth: 3, blockRemainingMs: 99 * 60_000 }));
    expect(v.growth).toBe(1);
    expect(v.segments[0]!.filled).toBe(0);
  });
});

describe('several sessions in progress (ADR 0157)', () => {
  const summary = (id: string, active: boolean, lastLeft = false) => ({ session: { id, taskName: `Task ${id}` }, active, lastLeft });

  it('follows the active session and offers a Switch to the next one in start order (cycling)', () => {
    const st = { ...status('focus'), sessions: [summary('a', false), summary('session-test', true), summary('c', false, true)] };
    const v = widgetView(st);
    expect(v.task).toBe('Biology ch. 4');
    expect(v.buttons.map((b) => b.kind)).toEqual(['pause', 'switch', 'open']);
    expect(switchTarget(st)).toBe('c');
    expect(switchTarget({ ...st, sessions: [summary('a', false), summary('c', false), summary('session-test', true)] })).toBe('a');
    expect(widgetView({ ...status('paused'), sessions: st.sessions }).buttons.map((b) => b.kind)).toEqual(['resume', 'switch', 'open']);
  });

  it('no Switch alone, in a break (the buttons stay few), or without a controller that can switch', () => {
    expect(widgetView({ ...status('focus'), sessions: [summary('session-test', true)] }).buttons.map((b) => b.kind)).toEqual(['pause', 'open']);
    const two = [summary('a', false), summary('session-test', true)];
    expect(widgetView({ ...status('break', { block: { kind: 'break', minutes: 5 } }), sessions: two }).buttons.map((b) => b.kind)).toEqual(['skip', 'pause', 'open']);
    expect(widgetView({ ...status('focus'), sessions: two }, { canSwitch: false }).buttons.map((b) => b.kind)).toEqual(['pause', 'open']);
  });

  it('none active: says who is waiting and offers Resume on the one left last — never resumes on its own', () => {
    const st = { ...status(), sessions: [summary('a', false), summary('b', false, true)] };
    const v = widgetView(st);
    expect(v.mode).toBe('idle');
    expect(v.note).toBe('2 sessions waiting');
    expect(v.buttons).toEqual([
      { kind: 'switch', label: 'Resume', primary: true },
      { kind: 'open', label: 'Open garden', primary: false },
    ]);
    expect(v.switchTo).toBe('b');
    expect(widgetView({ ...status(), sessions: [summary('a', false, true)] }).note).toBe('“Task a” is waiting');
    // right after a bloom the bloom keeps the stage; Resume waits beside "Open garden"
    const done = widgetView(st, { completed: session() });
    expect(done.mode).toBe('complete');
    expect(done.buttons.map((b) => [b.kind, b.primary])).toEqual([
      ['open', true],
      ['switch', false],
    ]);
  });
});
