// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GardenState } from '../core/state';
import { h } from './dom';
import { createRecentNames, recentNames } from './recent-names';

type Named = Pick<GardenState, 'log' | 'schedules'>;
const garden = (studied: [string, number][], planned: [string, number][] = []): Named =>
  ({ log: studied.map(([taskName, startedAt]) => ({ taskName, startedAt })), schedules: planned.map(([name, createdAt]) => ({ name, createdAt })) }) as unknown as Named;

describe('the last names', () => {
  it('are the last three different ones, studied or planned, as they were last written', () => {
    const s = garden([['Kanji', 1], ['statistics', 2], ['Essay', 3], ['Study session', 9], ['Statistics', 5]], [['Biology', 4]]);
    expect(recentNames(s)).toEqual(['Statistics', 'Biology', 'Essay']);
    expect(recentNames(garden([]))).toEqual([]);
  });

  it('stand under an empty field; one press fills it and moves on, and the row keeps its room', () => {
    const field = h('input', { type: 'text' });
    const onPick = vi.fn();
    const heard = vi.fn();
    field.addEventListener('input', heard);
    const r = createRecentNames(field, () => garden([['Kanji', 1], ['Essay', 2]]), onPick);
    r.open();
    expect([...r.el.children].map((b) => b.textContent)).toEqual(['Essay', 'Kanji']);
    (r.el.lastElementChild as HTMLElement).click();
    expect([field.value, r.el.hidden, r.el.dataset.away]).toEqual(['Kanji', false, 'true']);
    expect([onPick.mock.calls.length, heard.mock.calls.length]).toEqual([1, 1]);
    field.value = '';
    field.dispatchEvent(new Event('input'));
    expect(r.el.dataset.away).toBe('false');
  });

  it('are not there when the form opens with a name, or before there are any', () => {
    const field = h('input', { type: 'text', value: 'Kanji' });
    const r = createRecentNames(field, () => garden([['Essay', 2]]), () => undefined);
    r.open();
    expect(r.el.hidden).toBe(true);
    field.value = '';
    const none = createRecentNames(field, () => garden([]), () => undefined);
    none.open();
    expect(none.el.hidden).toBe(true);
  });
});
