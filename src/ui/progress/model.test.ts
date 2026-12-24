import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import { dayKey, dayRange } from '../../core/session-log';
import type { SessionLogEntry } from '../../core/state';
import { buildHistory } from '../../dev/fill-history';
import { barTime, periodLine, plantLines, progressModel, spanTitle, step, type ProgressRange } from './model';
import { local, NOW, pressedFlower, studied, WEEK } from './testing';

const TZ = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/London'));
afterAll(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

const SPECIES = [
  { id: 'violet', tier: 1 as const },
  { id: 'japanese-iris', tier: 2 as const },
  { id: 'azalea', tier: 3 as const },
];
const GARDENS = [
  ['japanese-garden', 'meadow-1'],
  ['waterfall', 'pool-1'],
  ['oasis', 'palm-1'],
] as const;

/** `days` of history in three gardens at once */
const history = (now: number, days: number, seed = 5): SessionLogEntry[] =>
  GARDENS.flatMap(([sceneryId, slot], i) => buildHistory(createRng(seed + i), SPECIES, { now, days, sceneryId, slotIds: [slot], idPrefix: sceneryId }));

const show = (log: SessionLogEntry[], range: ProgressRange, now: number, at = now, weekStartsOn = 1) => progressModel(log, { range, at, now, weekStartsOn });

/** the same numbers, counted straight from the log by calendar date */
function byHand(log: SessionLogEntry[], from: string, to: string) {
  const inside = log.filter((e) => dayKey(e.startedAt) >= from && dayKey(e.startedAt) <= to);
  return { minutes: inside.reduce((n, e) => n + e.focusedMinutes, 0), plants: inside.filter((e) => e.outcome === 'completed').length };
}

describe('the week in the pictures', () => {
  const m = show(WEEK, 'week', NOW);

  it('adds up the days, the plants and the tasks', () => {
    expect([m.minutes, m.plants, periodLine(m)]).toEqual([370, 9, '21 to 27 December, 9 plants grown']);
    expect(m.bars.map((b) => [b.label, b.minutes, b.plants])).toEqual([
      ['Mon', 95, 2],
      ['Tue', 50, 1],
      ['Wed', 125, 3],
      ['Thu', 100, 3],
      ['Fri', 0, 0],
      ['Sat', 0, 0],
      ['Sun', 0, 0],
    ]);
    expect(m.bars.filter((b) => b.current).map((b) => b.label)).toEqual(['Thu']);
    expect(m.tasks).toEqual([
      { name: 'Biology ch. 4', minutes: 170 },
      { name: 'Organic chemistry', minutes: 110 },
      { name: 'Statistics', minutes: 50 },
      { name: 'Essay draft', minutes: 40 },
    ]);
  });

  it('names a bar in full, and an empty day without a number', () => {
    expect(m.bars[2]!.name).toBe('Wednesday 23 December, 2 h 5 min, 3 plants');
    expect(m.bars[1]!.name).toBe('Tuesday 22 December, 50 min, 1 plant');
    expect(m.bars[4]!.name).toBe('Friday 25 December');
  });

  it('starts on the day the locale starts its week', () => {
    const sunday = show(WEEK, 'week', NOW, NOW, 0);
    expect([sunday.bars[0]!.label, sunday.title]).toEqual(['Sun', '20 to 26 December']);
  });
});

describe('what counts', () => {
  it('a session ended early adds its time and no plant; one without a full minute adds nothing', () => {
    const m = show([studied(local(2026, 12, 23), 25, 'Kanji', { outcome: 'cancelled' }), studied(local(2026, 12, 22), 0, 'Kanji', { outcome: 'cancelled' })], 'week', NOW);
    expect([m.minutes, m.plants, m.title, periodLine(m)]).toEqual([25, 0, '21 to 27 December', '21 to 27 December']);
    expect(m.bars.map((b) => b.entries.length)).toEqual([0, 0, 1, 0, 0, 0, 0]);
    expect(m.bars[2]!.name).toBe('Wednesday 23 December, 25 min');
  });

  it('a session over midnight belongs to the day, week and month it started in', () => {
    const late = studied(local(2026, 11, 30, 23, 40), 50);
    expect(show([late], 'week', NOW, local(2026, 11, 30)).bars.map((b) => b.minutes)).toEqual([50, 0, 0, 0, 0, 0, 0]);
    expect(show([late], 'month', NOW, local(2026, 11, 10)).minutes).toBe(50);
    expect(show([late], 'month', NOW).minutes).toBe(0);
  });

  it('adds tasks with the same name together, whatever the case and the spaces, under the latest spelling', () => {
    const log = [studied(local(2026, 12, 21), 25, 'biology  CH. 4 '), studied(local(2026, 12, 23), 50, 'Biology ch. 4'), studied(local(2026, 12, 22), 60, 'Essay')];
    expect(show(log, 'week', NOW).tasks).toEqual([
      { name: 'Biology ch. 4', minutes: 75 },
      { name: 'Essay', minutes: 60 },
    ]);
  });
});

describe('against the dev history, in three gardens', () => {
  it('every week, month and all time add up to what the log holds', () => {
    const now = local(2026, 12, 24, 23, 30);
    const log = history(now, 120);
    expect(new Set(log.map((e) => e.sceneryId)).size).toBe(3);
    const all = show(log, 'all', now);
    expect([all.minutes, all.plants]).toEqual(Object.values(byHand(log, '0', '9')));
    for (const range of ['week', 'month'] as const) {
      let sum = 0;
      let at = now;
      for (let m = show(log, range, now, at); ; m = show(log, range, now, at)) {
        expect({ minutes: m.minutes, plants: m.plants }).toEqual(byHand(log, dayKey(m.from), dayKey(m.to - 1)));
        expect(m.bars.reduce((n, b) => n + b.minutes, 0)).toBe(m.minutes);
        expect(m.tasks.reduce((n, t) => n + t.minutes, 0)).toBe(m.minutes);
        sum += m.minutes;
        if (!m.earlier) break;
        at = step(range, at, -1);
      }
      expect(sum).toBe(all.minutes);
    }
  });

  it.each([
    ['spring forward', local(2026, 3, 29, 12), 23],
    ['fall back', local(2026, 10, 25, 12), 25],
  ])('a day of %s is one column of its own length', (_, noon, hours) => {
    const now = noon + 3 * 86_400_000;
    const log = [...history(now, 10), studied(dayRange(noon).from, 25), studied(dayRange(noon).to - 60_000, 25)];
    const m = show(log, 'week', now, noon);
    expect(m.bars).toHaveLength(7);
    expect(new Set(m.bars.map((b) => b.key)).size).toBe(7);
    const sunday = m.bars[6]!;
    expect((sunday.to - sunday.from) / 3_600_000).toBe(hours);
    expect({ minutes: sunday.minutes, plants: sunday.plants }).toEqual(byHand(log, sunday.key, sunday.key));
    expect({ minutes: m.minutes, plants: m.plants }).toEqual(byHand(log, m.bars[0]!.key, sunday.key));
  });

  it('a month’s weeks are cut at its ends, so its first and last days are its own', () => {
    const now = local(2026, 12, 24);
    const log = [...history(now, 60), studied(local(2026, 11, 30, 23), 50), studied(local(2026, 12, 1, 0, 5), 25)];
    const november = show(log, 'month', now, local(2026, 11, 15));
    expect(november.bars.map((b) => b.label)).toEqual(['1', '2–8', '9–15', '16–22', '23–29', '30']);
    expect(november.bars[1]!.name).toMatch(/^2 to 8 November, /);
    expect(november.minutes).toBe(byHand(log, '2026-11-01', '2026-11-30').minutes);
    expect(show(log, 'month', now).minutes).toBe(byHand(log, '2026-12-01', '2026-12-31').minutes);
  });
});

describe('moving through time', () => {
  it('goes back as far as there is something to see and no further on than the present', () => {
    const log = [studied(local(2026, 12, 9), 25)];
    const at = (n: number) => show(log, 'week', NOW, step('week', NOW, -1) - n * 7 * 86_400_000);
    expect([show(log, 'week', NOW).earlier, show(log, 'week', NOW).later]).toEqual([true, false]);
    expect([at(0).earlier, at(0).later]).toEqual([true, true]);
    expect([at(1).earlier, at(1).later]).toEqual([false, true]);
    expect(step('month', local(2026, 3, 31), -1)).toBe(local(2026, 2, 1));
  });

  it('all time has every month since the first session, the year where one begins', () => {
    const m = show([studied(local(2025, 11, 3), 25), studied(local(2026, 1, 9), 50)], 'all', local(2026, 2, 1));
    expect(m.bars.map((b) => [b.label, b.year, b.minutes])).toEqual([
      ['Nov', '2025', 25],
      ['Dec', null, 0],
      ['Jan', '2026', 50],
      ['Feb', null, 0],
    ]);
    expect([m.title, m.earlier, m.later, m.bars[2]!.name]).toEqual(['Since 3 November 2025', false, false, 'January 2026, 50 min, 1 plant']);
  });

  it('says a month and a year only where they are needed', () => {
    const span = (from: number, to: number) => spanTitle({ from, to: to + 1 }, NOW);
    expect(span(local(2026, 9, 28), local(2026, 10, 4))).toBe('28 September to 4 October');
    expect(span(local(2025, 12, 29), local(2026, 1, 4))).toBe('29 December 2025 to 4 January 2026');
    expect(span(local(2025, 3, 3), local(2025, 3, 9))).toBe('3 to 9 March 2025');
    expect(span(local(2026, 11, 30, 1), local(2026, 11, 30, 5))).toBe('30 November');
  });
});

describe('words', () => {
  it('stand over a bar as hours and minutes', () => {
    expect([barTime(50), barTime(125), barTime(2465)]).toEqual(['0:50', '2:05', '41:05']);
  });

  it('count the plants grown and the ones replaced, and never say none', () => {
    const none = { log: [], plants: [], pressed: [] };
    expect(plantLines(none)).toEqual({ grown: null, pressed: null });
    expect(plantLines({ ...none, log: WEEK, pressed: [pressedFlower()] })).toEqual({ grown: '9 plants grown', pressed: '1 plant you replaced' });
  });
});
