// @vitest-environment jsdom
import { APP_NAME } from '../../core/app-name';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayKey } from '../../core/session-log';
import { MINUTE_MS } from '../../core/session';
import type { GuestGarden } from '../context';
import { createSessionPage, NOW, type SessionPage, type SessionPageOptions } from './testing-page';
import { studiedToday } from './timer';

/** The timer block on a real controller: what is on the page, and what its buttons do. */
let page: SessionPage | null = null;
function open(o?: SessionPageOptions): SessionPage {
  page?.dispose();
  page = createSessionPage(o);
  document.body.replaceChildren(page.root);
  return page;
}
const button = (act: string, p = page!): HTMLButtonElement => p.timer.el.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
const acts = (p = page!): string[] => [...p.timer.el.querySelectorAll<HTMLElement>('.timer-acts button')].map((b) => b.getAttribute('aria-label') ?? b.textContent!);
/** the words of the block, top to bottom */
const words = (p = page!): string =>
  [...p.timer.el.querySelectorAll('.timer-label, .timer-detail, .timer-task, .timer-digits, .timer-total, .timer-note > span')]
    .filter((x) => !x.closest('[hidden]') && x.textContent)
    .map((x) => x.textContent)
    .join(' | ');
const key = (k: string): void => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const plan = (name: string, p = page!) => {
  p.schedules.add({ name, date: dayKey(NOW), time: '14:35', repeat: 'none', lengthMinutes: 50, planId: 'pomodoro' });
  p.render();
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  page?.dispose();
  page = null;
  vi.useRealTimers();
});

describe('the next plan', () => {
  it('is named at rest once it is within a day, and goes when its time has come', () => {
    const p = open();
    let tick = (): void => undefined;
    p.schedules.setTicker({ start: (fn) => ((tick = fn), () => undefined) });
    const line = p.timer.el.querySelector<HTMLElement>('.timer-next')!;
    p.schedules.add({ name: 'Statistics ch. 5', date: '2026-12-25', time: '15:00' });
    p.render();
    expect(line.hidden).toBe(true);
    p.clock.advance(30 * MINUTE_MS);
    tick();
    expect(line.hidden).toBe(false);
    expect(line.textContent).toMatch(/^Next: Statistics ch\. 5, tomorrow (3|15):00/);
    p.clock.advance(9 * 60 * MINUTE_MS);
    tick();
    expect(line.textContent).not.toContain('tomorrow');
    p.advance(15 * 60);
    expect([p.timer.state(), line.hidden]).toEqual(['due', true]);
  });
});

describe('the states', () => {
  it('first visit, focus, break, paused, a long pause and done, each in its words', () => {
    const p = open();
    expect([p.timer.state(), p.timer.el.dataset.kind, words()]).toEqual(['first', 'home', `${APP_NAME} | Start a session and put this aside. A plant grows here while you study.`]);
    expect(acts()).toEqual(['Start studying']);

    p.begin();
    expect([p.timer.state(), p.timer.el.dataset.kind, words()]).toEqual(['focus', 'session', 'Focus | Biology ch. 4 | 35:00']);
    expect(acts()).toEqual(['Pause', 'End', 'Another subject']);
    const line = p.timer.el.querySelector('.plan-bar')!;
    expect(line.getAttribute('aria-label')).toBe('Block 1 of 2. 1 h 15 min left in all.');
    p.advance(17.5);
    expect([...line.querySelectorAll('i')].map((i) => i.style.width)).toEqual(['50%', '0%', '0%']);
    expect(p.timer.el.querySelector('[role="timer"]')!.getAttribute('aria-label')).toBe('18 minutes left');

    p.advance(17.5);
    expect([p.timer.state(), p.timer.el.dataset.look]).toEqual(['break', 'break']);
    expect(words()).toBe('Break | Your Japanese iris is being watered | 5:00');
    p.advance(0.1);
    expect(words()).toMatch(/^Break \| Focus resumes at .*15.* \| 4:54$/);
    expect(acts()).toEqual(['Skip break', 'Pause', 'End']);

    button('pause').click();
    expect([p.timer.state(), p.timer.el.dataset.look, words()]).toEqual(['paused', 'paused', 'Paused | Break | 4:54']);
    expect(p.timer.veil.hasAttribute('data-on')).toBe(true);
    p.advance(30);
    expect([p.timer.state(), p.timer.phase()]).toEqual(['still', 'longPause']);
    expect(words()).toBe('Still with us? | 4:54 | Paused for 30 minutes. Your Japanese iris keeps its growth.');
    button('resume').click();
    expect(p.timer.veil.hasAttribute('data-on')).toBe(false);

    button('skip').click();
    p.advance(35);
    expect([p.timer.state(), p.timer.phase(), words()]).toEqual(['done', 'done', 'Biology ch. 4 | 1 h 15 min | Done | Your Japanese Iris has bloomed.']);
    expect(p.said.at(-1)).toBe('Done. Your Japanese Iris has bloomed.');
    button('close').click();
    expect([p.timer.state(), words()]).toEqual(['idle', '1 h 10 min | studied today, 1 plant grown']);
  });

  it('done names the plant that made room', () => {
    const p = open();
    p.begin('Kanji', 25, 'camellia', 'a');
    p.advance(25);
    p.begin('Biology ch. 4', 25, 'japanese-iris', 'a');
    p.advance(25);
    expect(words()).toContain('Your Japanese Iris has bloomed. Camellia was pressed and kept.');
  });

  it('from an hour up the digits are set smaller', () => {
    const p = open();
    p.begin('Reading', 90);
    const digits = p.timer.el.querySelector('.timer-digits')!;
    expect([digits.textContent, digits.classList.contains('is-long')]).toEqual(['1:30:00', true]);
    p.advance(31);
    expect([digits.textContent, digits.classList.contains('is-long')]).toEqual(['59:00', false]);
  });

  it('a planned session: Start hands it over, Not this time lets it pass', () => {
    const p = open();
    plan('Organic chemistry');
    expect(p.timer.state()).toBe('due');
    expect(words()).toMatch(/^Planned for .* \| Organic chemistry \| 50 min/);
    button('start-due').click();
    expect(p.starts).toEqual(['Organic chemistry']);
    button('dismiss-due').click();
    expect([p.timer.state(), p.said.at(-1)]).toEqual(['first', 'Organic chemistry will wait for another day.']);
  });

  it('one waiting session is resumed here, two are chosen in the panel', () => {
    const p = open();
    p.begin('Essay draft', 50);
    p.begin('Statistics', 50);
    button('end').click();
    button('end-session').click();
    expect([p.timer.state(), words()]).toEqual(['waiting', 'Essay draft | Waiting, 50 min left']);
    button('resume').click();
    expect([p.timer.state(), p.store.get().session?.taskName]).toEqual(['focus', 'Essay draft']);
    p.begin('Statistics', 50);
    p.begin('Biology ch. 4', 50);
    button('end').click();
    button('end-session').click();
    button('sessions').click();
    expect(p.panels.current()?.id).toBe('sessions');
  });

  it('visiting: a running session stays, everything else of yours goes', () => {
    const p = open();
    p.page.guest = {} as GuestGarden;
    p.render();
    expect(p.timer.el.hidden).toBe(true);
    p.begin();
    expect(p.timer.el.hidden).toBe(false);
    button('pause').click();
    expect(p.timer.veil.hasAttribute('data-on')).toBe(false);
  });

  it('steps aside while a spot is chosen', () => {
    const p = open();
    p.page.mode = 'placement';
    p.render();
    expect(p.timer.el.hidden).toBe(true);
  });
});

describe('until', () => {
  const until = (): string | null => page!.timer.el.querySelector('.timer-until:not([hidden])')?.textContent ?? null;
  const clockAt = (minutes: number): string => `until ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(NOW + minutes * MINUTE_MS)}`;

  it('stands still while you study and moves while paused', () => {
    const p = open();
    p.begin();
    expect(until()).toBe(clockAt(75));
    p.advance(10);
    expect(until()).toBe(clockAt(75));
    button('pause').click();
    p.advance(5);
    expect(until()).toBe(clockAt(80));
    button('resume').click();
    p.advance(25.1);
    expect([p.timer.state(), until()]).toEqual(['break', null]);
  });
});

describe('done after a reload', () => {
  const log = (p: SessionPage) => ({ state: p.store.get() });

  it('is told when the session ended while the app was closed', () => {
    const p = open();
    p.begin('Reading', 25);
    const closed = log(p);
    page = null; // closed with the session running
    const ended = createSessionPage(closed);
    ended.advance(26);
    const state = ended.store.get();
    ended.dispose();
    localStorage.setItem('studysprout:running', state.log[0]!.id);
    expect(open({ state }).timer.state()).toBe('done');
    // and once: it was seen
    expect(open({ state }).timer.state()).toBe('idle');
    p.dispose();
  });

  it('says when it ended, and what the day adds up to', () => {
    const p = open();
    p.begin('Kanji', 25);
    p.advance(25);
    expect(words()).toContain('Your Japanese Iris has bloomed.');
    expect(words()).not.toMatch(/Ended|today/);
    p.begin('Reading', 25, 'japanese-iris', 'b');
    p.advance(25);
    expect(words()).toContain('Your Japanese Iris has bloomed.\n50 min today.');
    expect(p.said.at(-1)).toBe('Done. Your Japanese Iris has bloomed. 50 minutes today.');
    // out of view, or asleep
    p.begin('Reading', 25, 'japanese-iris', 'c');
    p.advance(60);
    expect(words()).toMatch(/bloomed\.\nEnded at .*50.*\. 1 h 15 min today\.$/);
    localStorage.setItem('studysprout:running', p.store.get().log.at(-1)!.id);
    expect(words(open(log(p)))).toMatch(/Ended/);
  });

  it('is not told again after it was seen live', () => {
    const p = open();
    p.begin('Reading', 25);
    expect(localStorage.getItem('studysprout:running')).toBe(p.store.get().session!.id);
    p.advance(26);
    expect(p.timer.state()).toBe('done');
    expect(open(log(p)).timer.state()).toBe('idle');
  });
});

describe('ending', () => {
  it('asks first; Keep studying, Esc and 15 s without an answer go back', () => {
    const p = open();
    p.begin();
    const ways: (() => void)[] = [() => button('keep').click(), () => key('Escape'), () => vi.advanceTimersByTime(15_000)];
    for (const back of ways) {
      button('end').focus();
      button('end').click();
      expect([p.timer.state(), p.timer.phase(), p.timer.confirming()]).toEqual(['ending', 'focus', true]);
      expect(document.activeElement).toBe(button('keep'));
      expect(words()).toBe('End this session? | 35:00 | Your Japanese iris won’t bloom this time.');
      expect(acts()).toEqual(['Keep studying', 'End session']);
      back();
      expect([p.timer.state(), p.timer.confirming()]).toEqual(['focus', false]);
      expect(document.activeElement).toBe(button('end'));
    }
    expect(p.store.get().session).not.toBeNull();
    button('end').click();
    button('end-session').click();
    expect([p.store.get().session, p.said.at(-1)]).toEqual([null, 'Session ended.']);
  });

  it('an open panel takes Esc before the question', () => {
    const p = open();
    p.begin();
    button('end').click();
    p.panels.open('progress');
    key('Escape');
    expect([p.panels.current(), p.timer.state()]).toEqual([null, 'ending']);
    key('Escape');
    expect(p.timer.state()).toBe('focus');
  });

  it('the question goes with its session', () => {
    const p = open();
    p.begin('Reading', 25);
    button('end').click();
    p.advance(26);
    expect([p.timer.state(), p.timer.confirming()]).toEqual(['done', false]);
  });
});

describe('the buttons', () => {
  it('keep the keyboard’s place: the same button if it stays, else the main one', () => {
    const p = open();
    p.begin();
    button('pause').focus();
    button('pause').click();
    expect(document.activeElement).toBe(button('resume'));
    button('resume').click();
    expect(document.activeElement).toBe(button('pause'));
    p.advance(35.1);
    expect([p.timer.state(), document.activeElement]).toEqual(['break', button('pause')]);
  });

  it('show an icon alone where there is no room, with its name', () => {
    const p = open({ mode: 'rail', widget: { supported: true, open: vi.fn(), isOpen: () => false } });
    p.begin();
    expect(acts()).toEqual(['Pause', 'End', 'Another subject']);
    expect([button('pause').textContent, button('pause').className]).toEqual(['', 'btn btn-icon']);
    p.setLayout('desk');
    expect(acts()).toEqual(['Pause', 'End', 'Floating timer', 'Another subject']);
    expect(button('pause').textContent).toBe('Pause');
    expect(button('pause').hasAttribute('aria-label')).toBe(false);
  });

  it('the floating timer opens at once and retires its tip', () => {
    const show = vi.fn();
    const p = open({ widget: { supported: true, open: show, isOpen: () => true } });
    p.begin();
    button('widget').click();
    expect(show).toHaveBeenCalledOnce();
    expect(button('widget').getAttribute('aria-pressed')).toBe('true');
    expect(p.store.get().tips.widget).toBe('seen');
  });

  it('a plant growing in another garden: where, and the way there', () => {
    const p = open();
    p.begin();
    (p.ctx.deps as { sceneries?: unknown }).sceneries = [{ id: 'japanese-garden', name: 'Japanese garden' }];
    p.controller.showScenery('waterfall');
    p.render();
    expect(words()).toContain('Growing in the Japanese garden');
    button('go').click();
    expect([p.store.get().scenery, button('go').hidden]).toEqual(['japanese-garden', true]);
  });
});

describe('renaming', () => {
  it('press the task, type, Enter; Esc leaves it as it was', () => {
    const p = open();
    p.begin();
    const form = p.timer.el.querySelector('form')!;
    const input = form.querySelector('input')!;
    button('rename').click();
    expect([form.hidden, document.activeElement, input.value]).toEqual([false, input, 'Biology ch. 4']);
    input.value = ' Biology   ch. 5 ';
    form.requestSubmit();
    expect([p.store.get().session?.taskName, button('rename').textContent, p.said.at(-1)]).toEqual(['Biology ch. 5', 'Biology ch. 5', 'Renamed.']);
    expect([form.hidden, document.activeElement]).toEqual([true, button('rename')]);
    button('rename').click();
    input.value = 'No';
    key('Escape');
    expect([form.hidden, p.store.get().session?.taskName]).toEqual([true, 'Biology ch. 5']);
  });

  it('a draft survives the ticks and goes with its session', () => {
    const p = open();
    p.begin('Reading', 25);
    button('rename').click();
    const form = p.timer.el.querySelector('form')!;
    form.querySelector('input')!.value = 'Draft';
    p.advance(1);
    expect([form.hidden, form.querySelector('input')!.value]).toEqual([false, 'Draft']);
    p.advance(25);
    expect(form.hidden).toBe(true);
  });
});

describe('the fade', () => {
  const quiet = (p = page!): string | undefined => p.root.dataset.quiet;

  it('focus and a break fade; a pause, a question and the end bring everything back', () => {
    const p = open();
    vi.advanceTimersByTime(60_000);
    expect(quiet()).toBe('shown');
    p.begin();
    vi.advanceTimersByTime(6000);
    expect(quiet()).toBe('faded');
    p.advance(35);
    expect(quiet()).toBe('shown');
    vi.advanceTimersByTime(8000);
    expect(quiet()).toBe('faded');
    p.controller.pause();
    p.render();
    expect(quiet()).toBe('shown');
    vi.advanceTimersByTime(60_000);
    expect(quiet()).toBe('shown');
  });

  it('a tick changes nothing; an open panel and renaming hold the controls', () => {
    const p = open();
    p.begin();
    vi.advanceTimersByTime(6000);
    p.advance(1);
    expect(quiet()).toBe('faded');
    p.panels.open('progress');
    vi.advanceTimersByTime(60_000);
    expect(quiet()).toBe('shown');
    p.panels.close({ restoreFocus: false });
    vi.advanceTimersByTime(4000);
    expect(quiet()).toBe('faded');
    button('rename').click();
    vi.advanceTimersByTime(60_000);
    expect(quiet()).toBe('shown');
  });

  it('faded buttons stay in the page, in the tab order and in the accessibility tree', () => {
    const p = open();
    p.begin();
    vi.advanceTimersByTime(6000);
    expect(quiet()).toBe('faded');
    for (const b of p.timer.el.querySelectorAll<HTMLElement>('.timer-acts button')) {
      expect(b.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull();
      expect(b.tabIndex).toBe(0);
    }
    button('end').focus();
    expect(quiet()).toBe('shown');
  });

  it('Space pauses and resumes when nothing is focused, but not over a question', () => {
    const p = open();
    p.begin();
    key(' ');
    p.render();
    expect(p.timer.state()).toBe('paused');
    key(' ');
    p.render();
    expect(p.timer.state()).toBe('focus');
    button('end').click();
    (document.activeElement as HTMLElement).blur();
    key(' ');
    p.render();
    expect(p.timer.state()).toBe('ending');
  });
});

describe('the strip on a phone’s pages', () => {
  it('shows on a page while a session runs, and leads back to the garden', () => {
    const p = open({ mode: 'phone' });
    p.panels.open('progress');
    expect(p.timer.strip.hidden).toBe(true);
    p.begin();
    expect(p.timer.strip.hidden).toBe(false);
    expect(p.root.style.getPropertyValue('--strip-h')).toBe('52px');
    expect(p.timer.strip.textContent).toBe('35:00Biology ch. 4');
    p.timer.strip.querySelector<HTMLElement>('[data-act="pause"]')!.click();
    p.render();
    expect([p.timer.state(), p.timer.strip.textContent]).toEqual(['paused', '35:00Paused']);
    p.timer.strip.querySelector<HTMLElement>('.strip-open')!.click();
    expect([p.panels.current(), p.timer.strip.hidden, p.root.style.getPropertyValue('--strip-h')]).toEqual([null, true, '']);
  });

  it('not on a sheet, nor in the other layouts', () => {
    const p = open({ mode: 'phone' });
    p.begin();
    p.panels.open('sessions');
    expect(p.timer.strip.hidden).toBe(true);
    p.panels.open('progress');
    p.setLayout('desk');
    expect(p.timer.strip.hidden).toBe(true);
  });
});

describe('studiedToday', () => {
  it('counts the day a session started, ended early included; only finished ones are plants', () => {
    const p = open();
    p.begin('Reading', 25);
    p.advance(25);
    p.begin('Kanji', 50);
    p.advance(20);
    p.controller.cancel();
    const { log } = p.store.get();
    expect(studiedToday(log, p.clock.now())).toEqual({ minutes: 45, plants: 1 });
    expect(studiedToday(log, p.clock.now() + 24 * 60 * MINUTE_MS)).toEqual({ minutes: 0, plants: 0 });
  });
});
