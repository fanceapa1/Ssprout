import { dayKey, dayRange, monthRange, weekRange, type TimeRange } from '../../core/session-log';
import { normalizeTaskName } from '../../core/session';
import type { GardenState, SessionLogEntry } from '../../core/state';
import { shiftAnchor } from '../calendar-model';
import { durationText } from '../session/timer-view';

/** What studying added up to, as pure data (docs/systems/progress.md). No DOM; `index.ts` draws it. */

export type ProgressRange = 'week' | 'month' | 'all';

/** One column of the chart: a day (week), a week inside the month (month) or a month (all time). */
export interface ProgressBar extends TimeRange {
  /** the first local day, `YYYY-MM-DD` */
  key: string;
  /** under the bar: "Wed", "7–13", "Dec" */
  label: string;
  /** under that: the year where a new one begins (all time) */
  year: string | null;
  /** the accessible name: "Wednesday 23 December, 2 h 5 min, 3 plants" */
  name: string;
  minutes: number;
  plants: number;
  /** the sessions that started in it, oldest first */
  entries: SessionLogEntry[];
  /** holds `now` */
  current: boolean;
}

export interface ProgressTask {
  name: string;
  minutes: number;
}

export interface ProgressModel extends TimeRange {
  range: ProgressRange;
  /** "21 to 27 December", "December", "Since 3 October" */
  title: string;
  minutes: number;
  plants: number;
  bars: ProgressBar[];
  /** same name, any case or spacing, added together; most time first */
  tasks: ProgressTask[];
  /** there is something to see one step back; one step on is not past the present */
  earlier: boolean;
  later: boolean;
}

export interface ProgressQuery {
  range: ProgressRange;
  /** any moment inside the week or month to show */
  at: number;
  now: number;
  /** 0 = Sunday, 1 = Monday (default) */
  weekStartsOn?: number;
}

const dates = (o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => new Intl.DateTimeFormat('en-GB', o);
const weekday = dates({ weekday: 'short' });
const weekdayLong = dates({ weekday: 'long' });
const month = dates({ month: 'long' });
const monthShort = dates({ month: 'short' });

const yearOf = (t: number): number => new Date(t).getFullYear();
const dayOf = (t: number): number => new Date(t).getDate();
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const within = (t: number, r: TimeRange): boolean => t >= r.from && t < r.to;

/** "21 to 27 December": a month or a year is said once when both ends share it, this year never. */
export function spanTitle(r: TimeRange, now: number): string {
  const last = r.to - 1;
  const year = (t: number): string => (yearOf(r.from) === yearOf(now) && yearOf(last) === yearOf(now) ? '' : ` ${yearOf(t)}`);
  const end = `${dayOf(last)} ${month.format(last)}${year(last)}`;
  if (dayKey(r.from) === dayKey(last)) return end;
  if (yearOf(r.from) !== yearOf(last)) return `${dayOf(r.from)} ${month.format(r.from)}${year(r.from)} to ${end}`;
  if (month.format(r.from) !== month.format(last)) return `${dayOf(r.from)} ${month.format(r.from)} to ${end}`;
  return `${dayOf(r.from)} to ${end}`;
}

/** "Wednesday 23 December", with the year when it is not this one. */
export function dayTitle(t: number, now: number): string {
  return `${weekdayLong.format(t)} ${dayOf(t)} ${month.format(t)}${yearOf(t) === yearOf(now) ? '' : ` ${yearOf(t)}`}`;
}

const monthTitle = (t: number, now: number): string => `${month.format(t)}${yearOf(t) === yearOf(now) ? '' : ` ${yearOf(t)}`}`;

/** "2:05" over a bar: hours and minutes. */
export function barTime(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** A session ended before its first full minute left nothing to add up. */
export const counted = (log: readonly SessionLogEntry[]): SessionLogEntry[] =>
  log.filter((e) => e.outcome === 'completed' || e.focusedMinutes > 0).sort((a, b) => a.startedAt - b.startedAt);

/** The periods the bars stand for, in order, together exactly the range. */
function periods(q: ProgressQuery, range: TimeRange): TimeRange[] {
  const next = (t: number): number => {
    if (q.range === 'week') return dayRange(t).to;
    if (q.range === 'month') return Math.min(range.to, weekRange(t, q.weekStartsOn).to);
    return monthRange(t).to;
  };
  const out: TimeRange[] = [];
  for (let from = range.from; from < range.to; from = out.at(-1)!.to) out.push({ from, to: next(from) });
  return out;
}

function tasksOf(entries: readonly SessionLogEntry[]): ProgressTask[] {
  const byName = new Map<string, ProgressTask>();
  for (const e of entries) {
    if (e.focusedMinutes <= 0) continue;
    const name = normalizeTaskName(e.taskName);
    const task = byName.get(name.toLowerCase());
    // written differently over time: the latest spelling
    if (task) Object.assign(task, { name, minutes: task.minutes + e.focusedMinutes });
    else byName.set(name.toLowerCase(), { name, minutes: e.focusedMinutes });
  }
  return [...byName.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}

const minutesIn = (entries: readonly SessionLogEntry[]): number => entries.reduce((n, e) => n + e.focusedMinutes, 0);
const plantsIn = (entries: readonly SessionLogEntry[]): number => entries.filter((e) => e.outcome === 'completed').length;

/** The week, the month or all of it, from the whole log: every garden's, by the day a session started. */
export function progressModel(log: readonly SessionLogEntry[], q: ProgressQuery): ProgressModel {
  const all = counted(log);
  const first = all[0]?.startedAt ?? q.now;
  const range: TimeRange =
    q.range === 'week'
      ? weekRange(q.at, q.weekStartsOn)
      : q.range === 'month'
        ? monthRange(q.at)
        : { from: monthRange(Math.min(first, q.now)).from, to: monthRange(Math.max(q.now, all.at(-1)?.startedAt ?? q.now)).to };

  const bars = periods(q, range).map((p, i, list): ProgressBar => {
    const entries = all.filter((e) => within(e.startedAt, p));
    const minutes = minutesIn(entries);
    const plants = plantsIn(entries);
    const title = q.range === 'week' ? dayTitle(p.from, q.now) : q.range === 'month' ? spanTitle(p, q.now) : `${month.format(p.from)} ${yearOf(p.from)}`;
    const days = [dayOf(p.from), dayOf(p.to - 1)];
    return {
      ...p,
      key: dayKey(p.from),
      label: q.range === 'week' ? weekday.format(p.from) : q.range === 'all' ? monthShort.format(p.from).slice(0, 3) : days[0] === days[1] ? String(days[0]) : days.join('–'),
      year: q.range === 'all' && (i === 0 || yearOf(p.from) !== yearOf(list[i - 1]!.from)) ? String(yearOf(p.from)) : null,
      name: [title, minutes > 0 ? durationText(minutes) : '', plants > 0 ? plural(plants, 'plant') : ''].filter(Boolean).join(', '),
      minutes,
      plants,
      entries,
      current: within(q.now, p),
    };
  });
  const inRange = bars.flatMap((b) => b.entries);

  return {
    ...range,
    range: q.range,
    title:
      q.range === 'week'
        ? spanTitle(range, q.now)
        : q.range === 'month'
          ? monthTitle(range.from, q.now)
          : `Since ${dayOf(first)} ${monthTitle(first, q.now)}`,
    minutes: minutesIn(inRange),
    plants: plantsIn(inRange),
    bars,
    tasks: tasksOf(inRange),
    earlier: q.range !== 'all' && all.length > 0 && first < range.from,
    later: q.range !== 'all' && range.to <= q.now,
  };
}

/** One week or month back (−1) or on (+1). */
export const step = (range: ProgressRange, at: number, dir: -1 | 1): number => (range === 'all' ? at : shiftAnchor(range, at, dir));

/** "21 to 27 December, 9 plants grown" */
export const periodLine = (m: Pick<ProgressModel, 'title' | 'plants'>): string => (m.plants > 0 ? `${m.title}, ${plural(m.plants, 'plant')} grown` : m.title);

/** "42 plants grown", "3 plants you replaced", for the plants and the book; null without any. */
export function plantLines(state: Pick<GardenState, 'log' | 'plants' | 'pressed'>): { grown: string | null; pressed: string | null } {
  const grown = Math.max(plantsIn(state.log), state.plants.length);
  return {
    grown: grown > 0 ? `${plural(grown, 'plant')} grown` : null,
    pressed: state.pressed.length > 0 ? `${plural(state.pressed.length, 'plant')} you replaced` : null,
  };
}
