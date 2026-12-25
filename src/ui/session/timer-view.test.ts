import { APP_NAME } from '../../core/app-name';
import { describe, expect, it } from 'vitest';
import { MINUTE_MS } from '../../core/session';
import { POMODORO, viewAt } from './testing';
import { durationText, endedLine, endingLine, timerView, type TimerInput, type TimerView } from './timer-view';

/** Every state of the timer block and every count of sessions (docs/research/ui-revamp.md §6). */
const NOW = Date.UTC(2026, 11, 24, 14, 35);
const essay = { taskName: 'Essay draft', totalRemainingMs: 41 * MINUTE_MS };
const reading = { taskName: 'Reading', totalRemainingMs: 20 * MINUTE_MS };
const maths = { taskName: 'Maths', totalRemainingMs: 9 * MINUTE_MS };
const chemistry = { name: 'Organic chemistry', at: Date.UTC(2026, 11, 24, 15), lengthMinutes: 50, planId: 'pomodoro' };
const bloomed = { taskName: 'Biology ch. 4', blocks: POMODORO, plantName: 'Japanese Iris', placed: true, replaced: null, endedAt: null, today: null };

const view = (over: Partial<TimerInput> = {}): TimerView =>
  timerView({
    session: null,
    waiting: [],
    due: null,
    done: null,
    firstVisit: false,
    today: { minutes: 0, plants: 0 },
    plants: 16,
    widget: true,
    now: NOW,
    time: (at) => new Date(at).toISOString().slice(11, 16),
    ...over,
  });
const labels = (v: TimerView) => v.actions.map((a) => (a.primary ? `*${a.label}` : a.label));
const said = (v: TimerView) => [v.label, v.detail, v.digits ?? v.total, v.note];
const inMode = (v: TimerView, mode: 'desk' | 'phone' | 'rail') =>
  v.actions.filter((a) => a.modes?.includes(mode) ?? true).map((a) => (a.iconOnly?.includes(mode) ? `(${a.icon})` : a.label));

describe('durationText', () => {
  it('minutes under an hour, then hours', () => {
    expect([0, 25, 60, 100, 119.6].map(durationText)).toEqual(['0 min', '25 min', '1 h', '1 h 40 min', '2 h']);
  });
});

describe('endingLine', () => {
  it('first what is kept, then what is not', () => {
    expect([0, 1, 38, 60, 70].map((m) => endingLine(m, 'Azalea'))).toEqual([
      'Your azalea won’t bloom this time.',
      'Your 1 min still counts. The azalea won’t bloom this time.',
      'Your 38 min still count. The azalea won’t bloom this time.',
      'Your 1 h still counts. The azalea won’t bloom this time.',
      'Your 1 h 10 min still count. The azalea won’t bloom this time.',
    ]);
  });
});

describe('without a session', () => {
  it('first visit: one sentence and Start studying', () => {
    const v = view({ firstVisit: true, plants: 0 });
    expect(v.state).toBe('first');
    expect(said(v)).toEqual(['', null, APP_NAME, 'Start a session and put this aside. A plant grows here while you study.']);
    expect(labels(v)).toEqual(['*Start studying']);
    expect([v.icon, v.digits, v.segments]).toEqual([null, null, null]);
  });

  it('idle: what today added up to, else the garden', () => {
    expect(view({ today: { minutes: 100, plants: 3 } })).toMatchObject({ state: 'idle', total: '1 h 40 min', note: 'studied today, 3 plants grown' });
    expect(view({ today: { minutes: 25, plants: 1 } }).note).toBe('studied today, 1 plant grown');
    expect(view()).toMatchObject({ state: 'idle', total: '16 plants', note: 'grown in this garden' });
    expect(view({ plants: 1 }).total).toBe('1 plant');
    expect(labels(view())).toEqual(['*Start studying']);
  });

  it('idle: never a zero', () => {
    for (const v of [view({ plants: 0 }), view({ today: { minutes: 12, plants: 0 } }), view({ today: { minutes: 0.3, plants: 0 } })]) {
      expect(`${v.total} ${v.note}`).not.toMatch(/\b0\b/);
    }
  });

  it('at rest: the next plan, today or tomorrow; nothing of it while something else is offered', () => {
    const local = new Date(2026, 11, 24, 14, 35).getTime();
    const time = (at: number) => `${new Date(at).getHours()}:00`;
    const papers = { name: 'Past papers', at: new Date(2026, 11, 24, 20).getTime() };
    const at = (over: Partial<TimerInput>) => view({ now: local, time, next: papers, ...over });
    expect([at({}).next, at({}).note]).toEqual(['Next: Past papers, 20:00', 'grown in this garden']);
    expect(at({ firstVisit: true, plants: 0 }).next).toBe('Next: Past papers, 20:00');
    expect(at({ next: { name: 'Statistics ch. 5', at: new Date(2026, 11, 25, 9).getTime() } }).next).toBe('Next: Statistics ch. 5, tomorrow 9:00');
    expect([view().next, at({ waiting: [essay] }).next, at({ due: chemistry }).next, at({ done: bloomed }).next, at({ session: viewAt(10) }).next]).toEqual([null, null, null, null, null]);
  });

  it('one waits: Resume it, or start another', () => {
    const v = view({ waiting: [essay] });
    expect(v.state).toBe('waiting');
    expect(said(v)).toEqual(['', null, 'Essay draft', 'Waiting, 41 min left']);
    expect(labels(v)).toEqual(['*Resume', 'Start another']);
  });

  it.each([2, 3])('%i wait: choose one', (n) => {
    const v = view({ waiting: [essay, reading, maths].slice(0, n) });
    expect([v.state, v.total]).toEqual(['waiting', `${n} sessions waiting`]);
    expect(v.actions).toEqual([{ id: 'sessions', label: 'Choose one', primary: true }]);
  });
});

describe('a planned session is due', () => {
  it('says when, what and how long; Start or Not this time', () => {
    const v = view({ due: chemistry, waiting: [essay] });
    expect([v.state, v.icon]).toEqual(['due', 'calendar']);
    expect(said(v)).toEqual(['Planned for 15:00', null, 'Organic chemistry', '50 min, Pomodoro']);
    expect(v.actions.map((a) => a.id)).toEqual(['start-due', 'dismiss-due']);
    expect(labels(v)).toEqual(['*Start', 'Not this time']);
  });

  it('without a length, or without a plan', () => {
    expect(view({ due: { ...chemistry, lengthMinutes: null, planId: null } }).note).toBe('You choose the time when you start');
    expect(view({ due: { ...chemistry, planId: null } }).note).toBe('50 min');
  });

  it('three are growing: it says so and leads to them', () => {
    const v = view({ due: chemistry, waiting: [essay, reading, maths] });
    expect([v.state, v.note]).toEqual(['due', 'Three plants are growing. Finish one to start this.']);
    expect(labels(v)).toEqual(['See sessions']);
  });

  it('waits behind a running session', () => {
    expect(view({ due: chemistry, session: viewAt(10) }).state).toBe('focus');
  });

  it('is offered in Done, before a waiting session', () => {
    const v = view({ due: chemistry, done: bloomed, waiting: [essay] });
    expect([v.state, v.note]).toEqual(['done', 'Your Japanese Iris has bloomed.\nOrganic chemistry was planned for 15:00.']);
    expect(labels(v)).toEqual(['*Start Organic chemistry', 'Close']);
    expect(v.actions[0]!.id).toBe('start-due');
    expect(labels(view({ due: chemistry, done: bloomed, waiting: [essay, reading, maths] }))).toEqual(['*Resume Essay draft', 'Close']);
  });
});

describe('focus', () => {
  it('task, time left in the block, the plan filling', () => {
    const v = view({ session: viewAt(50.75) });
    expect([v.state, v.icon]).toEqual(['focus', 'sprout']);
    expect(said(v)).toEqual(['Focus', 'Biology ch. 4', '24:15', null]);
    expect(v.planLabel).toBe('Block 2 of 2. 25 min left in all.');
    expect(v.segments!.map((s) => [s.kind, s.minutes, Number(s.filled.toFixed(2))])).toEqual([
      ['focus', 35, 1],
      ['break', 5, 1],
      ['focus', 35, 0.31],
    ]);
  });

  it('says until when, for the whole session; a pause moves it, a break has its own line', () => {
    expect(view({ session: viewAt(10) }).until).toBe('until 15:40');
    const session = viewAt(10, { paused: true });
    expect(view({ session }).until).toBe('until 15:40');
    expect(view({ session, now: NOW + 20 * MINUTE_MS }).until).toBe('until 16:00');
    for (const v of [view({ session: viewAt(36) }), view({ session: viewAt(36, { paused: true }) }), view({ session: viewAt(10), confirming: true }), view()]) expect(v.until).toBeNull();
  });

  it('the buttons of each layout; no button is the primary', () => {
    const v = view({ session: viewAt(10) });
    expect(inMode(v, 'desk')).toEqual(['Pause', 'End', '(floating)', 'Another subject']);
    expect(inMode(v, 'phone')).toEqual(['Pause', 'End', 'Another subject']);
    expect(inMode(v, 'rail')).toEqual(['(pause)', 'End', 'Another subject']);
    expect(v.actions.some((a) => a.primary)).toBe(false);
    expect(labels(view({ session: viewAt(10), widget: false }))).toEqual(['Pause', 'End', 'Another subject']);
  });

  it.each([1, 2])('%i other sessions wait', (n) => {
    const v = view({ session: viewAt(10), waiting: [essay, reading].slice(0, n) });
    expect(v.actions.at(-1)).toEqual({ id: 'sessions', label: `${n} waiting` });
    expect(v.actions.some((a) => a.id === 'another')).toBe(false);
  });

  it('a plan of one block only says what is left', () => {
    expect(view({ session: viewAt(10, { blocks: [{ kind: 'focus', minutes: 25 }] }) }).planLabel).toBe('15 min left in all.');
  });

  it('the plant grows in another garden', () => {
    const v = view({ session: viewAt(10, { away: { id: 'waterfall', name: 'Rocky waterfall' } }) });
    expect(v.note).toBe('Growing in the rocky waterfall');
    expect(v.actions.at(-1)).toEqual({ id: 'go', label: 'Go there' });
  });
});

describe('break', () => {
  it('the watering first, then when focus resumes', () => {
    expect(said(view({ session: viewAt(35), watering: true }))).toEqual(['Break', 'Your Japanese iris is being watered', '5:00', null]);
    const v = view({ session: viewAt(35) });
    expect([v.state, v.icon, v.detail]).toEqual(['break', 'drops', 'Focus resumes at 14:40']);
    expect(v.planLabel).toBe('Break. 40 min left in all.');
  });

  it('Skip break leads; on a phone on its side it is alone', () => {
    const v = view({ session: viewAt(35) });
    expect(inMode(v, 'desk')).toEqual(['Skip break', '(pause)', 'End']);
    expect(inMode(v, 'phone')).toEqual(['Skip break', '(pause)', 'End']);
    expect(inMode(v, 'rail')).toEqual(['Skip break', '(pause)', 'End']);
    expect(inMode(view({ session: viewAt(35), waiting: [essay] }), 'rail')).toEqual(['Skip break', '(pause)', 'End', '1 waiting']);
  });
});

describe('paused and asked', () => {
  it('paused: grey digits, Resume or End', () => {
    const v = view({ session: viewAt(10, { paused: true }) });
    expect([v.state, v.icon, ...said(v)]).toEqual(['paused', 'pause', 'Paused', 'Biology ch. 4', '25:00', null]);
    expect(labels(v)).toEqual(['*Resume', 'End']);
    expect(view({ session: viewAt(36, { paused: true }) }).detail).toBe('Break');
    expect(labels(view({ session: viewAt(10, { paused: true }), waiting: [essay, reading] }))).toEqual(['*Resume', 'End', '2 waiting']);
  });

  it('"Still with us?" wins over the end question', () => {
    const session = viewAt(10, { paused: true, longPause: true, pausedForMs: 30.4 * MINUTE_MS });
    const v = view({ session, confirming: true });
    expect([v.state, v.label, v.note]).toEqual(['still', 'Still with us?', 'Paused for 30 minutes. Your Japanese iris keeps its growth.']);
    expect(v.actions.map((a) => a.id)).toEqual(['resume', 'end-session']);
  });

  it('the end question keeps the timer and offers to go on first', () => {
    const v = view({ session: viewAt(10), confirming: true });
    expect([v.state, ...said(v)]).toEqual(['ending', 'End this session?', null, '25:00', 'Your 10 min still count. The Japanese iris won’t bloom this time.']);
    expect(labels(v)).toEqual(['*Keep studying', 'End session']);
    expect(v.segments).toHaveLength(3);
  });
});

describe('done', () => {
  it('the task, Done, a full line and the bloom', () => {
    const v = view({ done: bloomed });
    expect([v.state, v.icon, ...said(v)]).toEqual(['done', 'tick', 'Biology ch. 4', '1 h 15 min', 'Done', 'Your Japanese Iris has bloomed.']);
    expect(v.segments!.every((s) => s.filled === 1)).toBe(true);
    expect(labels(v)).toEqual(['*Start another', 'Close']);
  });

  it('with sessions waiting it offers the one left last', () => {
    expect(labels(view({ done: bloomed, waiting: [essay] }))).toEqual(['*Resume Essay draft', 'Close']);
    expect(labels(view({ done: bloomed, waiting: [essay, reading] }))).toEqual(['*Resume Essay draft', 'Close']);
  });

  it('says what became of a replaced plant, and of one with no spot', () => {
    expect(view({ done: { ...bloomed, replaced: 'Camellia' } }).note).toBe('Your Japanese Iris has bloomed. Camellia was pressed and kept.');
    expect(view({ done: { ...bloomed, placed: false } }).note).toBe('Your Japanese Iris was pressed and kept.');
  });

  it('says when it ended if nobody was looking, and what today adds up to', () => {
    const at = (h: number, day = 24) => new Date(2026, 11, day, h, 54).getTime();
    const now = new Date(2026, 11, 24, 22, 30).getTime();
    const time = (t: number) => `${new Date(t).getHours()}:54`;
    const note = (over: object, t = now) => view({ now: t, time, done: { ...bloomed, ...over } }).note;
    expect(note({ endedAt: at(21) })).toBe('Your Japanese Iris has bloomed.\nEnded at 21:54.');
    expect(note({ endedAt: at(21), today: 100 })).toBe('Your Japanese Iris has bloomed.\nEnded at 21:54. 1 h 40 min today.');
    expect(note({ today: 100 })).toBe('Your Japanese Iris has bloomed.\n1 h 40 min today.');
    expect(endedLine(at(21, 23), now, time)).toBe('Ended yesterday at 21:54.');
    expect(endedLine(at(21, 21), now, time)).toBe('Ended on 21 December at 21:54.');
  });

  it('a session that runs again takes its place', () => {
    expect(view({ done: bloomed, session: viewAt(1) }).state).toBe('focus');
  });
});
