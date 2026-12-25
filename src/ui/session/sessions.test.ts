// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compareSessionRows, LIMIT_NOTE } from './sessions';
import { createSessionPage, type SessionPage } from './testing-page';

vi.mock('../../plants/view', () => ({ drawPlantView: vi.fn(() => ({ state: 'drawn' })) }));

let page: SessionPage;
const panel = (): HTMLElement => page.panels.get('sessions')!.el;
const rows = (): HTMLElement[] => [...panel().querySelectorAll<HTMLElement>('[data-session-id]')];
const text = (r: HTMLElement): string => [...r.querySelectorAll('.session-task, .list-line, .session-switch:not([hidden])')].map((x) => x.textContent).join(' | ');
const press = (r: HTMLElement, name: string): void => {
  const b = [...r.querySelectorAll('button')].find((x) => !x.closest('[hidden]') && (x.getAttribute('aria-label') ?? x.textContent) === name);
  if (!b) throw new Error(`no button "${name}"`);
  b.click();
};
const another = (): HTMLButtonElement => panel().querySelector('.session-another')!;

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  page = createSessionPage();
  document.body.replaceChildren(page.root);
  page.begin('Biology ch. 4', 50);
  page.advance(9);
  page.begin('Essay draft', 50);
  page.advance(26);
});
afterEach(() => page.dispose());

describe('the Sessions panel', () => {
  it('lists every session in the order they started; the waiting one can be switched to', () => {
    page.panels.open('sessions');
    expect(rows().map(text)).toEqual(['Biology ch. 4 | Waiting, 41 min left | Switch', 'Essay draft | Growing now, 24 min left']);
    page.controller.pause();
    page.render();
    expect(text(rows()[1]!)).toBe('Essay draft | Paused, 24 min left');
    expect(page.sessions.state()).toMatchObject({ visible: true, limit: false, rows: [{ taskName: 'Biology ch. 4', action: 'switch' }, { active: true, action: null }] });
  });

  it('Switch goes there, says so and closes; no row moves', () => {
    page.panels.open('sessions');
    press(rows()[0]!, 'Switch to Biology ch. 4');
    expect([page.panels.current(), page.store.get().session?.taskName, page.said.at(-1)]).toEqual([null, 'Biology ch. 4', 'Now growing: Biology ch. 4.']);
    page.panels.open('sessions');
    expect(rows().map(text)).toEqual(['Biology ch. 4 | Growing now, 41 min left', 'Essay draft | Waiting, 24 min left | Switch']);
  });

  it('Another subject starts one; at three a line says why not', () => {
    page.panels.open('sessions');
    another().click();
    expect(page.starts).toEqual([null]);
    page.begin('Statistics', 50);
    expect([another().hidden, panel().querySelector<HTMLElement>('.session-limit')!.hidden]).toEqual([true, false]);
    expect(panel().textContent).toContain(LIMIT_NOTE);
  });

  it('a waiting session is renamed and ended from its menu, with a question first', () => {
    page.panels.open('sessions');
    const row = rows()[0]!;
    press(row, 'More for Biology ch. 4');
    press(row, 'Rename');
    row.querySelector('input')!.value = 'Biology ch. 5';
    row.querySelector('form')!.requestSubmit();
    expect([page.store.get().waiting[0]?.taskName, text(row)]).toEqual(['Biology ch. 5', 'Biology ch. 5 | Waiting, 41 min left | Switch']);
    press(row, 'More for Biology ch. 5');
    press(row, 'End session');
    expect(row.textContent).toContain('Your 9 min still count. The Japanese iris won’t bloom this time.');
    press(row, 'Cancel');
    expect(page.store.get().waiting).toHaveLength(1);
    press(row, 'More for Biology ch. 5');
    press(row, 'End session');
    press(row, 'End session');
    expect([page.store.get().waiting.length, rows().length, page.store.get().session?.taskName]).toEqual([0, 1, 'Essay draft']);
  });

  it('with none active each is resumed; ending the last closes the panel', () => {
    page.controller.cancel();
    page.render();
    page.panels.open('sessions');
    expect(rows().map(text)).toEqual(['Biology ch. 4 | Waiting, 41 min left | Resume']);
    expect(another().textContent).toBe('Start another');
    page.controller.cancel(page.store.get().waiting[0]!.id);
    page.render();
    expect(page.panels.current()).toBeNull();
  });

  it('draws nothing while it is closed', () => {
    page.advance(1);
    expect(panel().querySelector('.session-rows')).toBeNull();
  });
});

describe('compareSessionRows', () => {
  const row = (id: string, taskName: string, startedAt = 1000) => ({ id, taskName, startedAt });

  it('oldest start first; in the same instant by name, numbers in order; then by id', () => {
    const sorted = (list: ReturnType<typeof row>[]) => list.sort(compareSessionRows).map((r) => `${r.taskName}/${r.id}`);
    expect(sorted([row('a', 'Essay', 3000), row('b', 'Biology', 1000), row('c', 'Art', 2000)])).toEqual(['Biology/b', 'Art/c', 'Essay/a']);
    expect(sorted([row('b', 'Task 10'), row('z', 'Task 2'), row('a', 'Task 2')])).toEqual(['Task 2/a', 'Task 2/z', 'Task 10/b']);
  });
});
