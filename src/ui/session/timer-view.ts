import { APP_NAME } from '../../core/app-name';
import { planMinutes, findPlan } from '../../core/plans';
import type { OccurrenceView } from '../../core/schedule';
import { MINUTE_MS } from '../../core/session';
import { dayKey, dayRange } from '../../core/session-log';
import { MAX_SESSIONS } from '../../core/state';
import { formatTimer, inGarden, inSentence, spokenMinutes } from '../format';
import type { IconName } from '../icons';
import type { LayoutMode } from '../shell/layout';
import type { PlanBlockLike } from '../plan-line';
import { timerPhase, type SessionView } from '../session-view';

/**
 * What the one timer block says and offers in every state (docs/research/ui-revamp.md §6, §13).
 * Pure: facts in, words out. `timer.ts` draws it; see docs/systems/ui.md › The timer block.
 */
export type TimerState = 'first' | 'idle' | 'waiting' | 'due' | 'focus' | 'break' | 'paused' | 'still' | 'ending' | 'done';

export type TimerAction =
  | 'start'
  | 'start-due'
  | 'dismiss-due'
  | 'another'
  | 'sessions'
  | 'pause'
  | 'resume'
  | 'skip'
  | 'end'
  | 'end-session'
  | 'keep'
  | 'widget'
  | 'go'
  | 'close';

export interface PlanSegment {
  kind: 'focus' | 'break';
  minutes: number;
  /** how much of the block is over, 0 to 1 */
  filled: number;
}

export interface TimerButton {
  id: TimerAction;
  label: string;
  icon?: IconName;
  /** layouts that show the icon alone; the label is then its accessible name */
  iconOnly?: LayoutMode[];
  /** the only layouts that have this button (default: all) */
  modes?: LayoutMode[];
  primary?: boolean;
}

/** From top to bottom: icon, label and detail; the digits or the total; the segments; the note. */
export interface TimerView {
  state: TimerState;
  icon: IconName | null;
  /** '' when the block opens with its total */
  label: string;
  detail: string | null;
  /** "until 21:01": the clock time the whole session ends */
  until: string | null;
  digits: string | null;
  /** stands in place of the digits */
  total: string | null;
  segments: PlanSegment[] | null;
  /** the segments in words */
  planLabel: string | null;
  note: string | null;
  /** at rest: the next plan, when it is within a day */
  next: string | null;
  actions: TimerButton[];
}

export interface TimerInput {
  /** the active session (`sessionView`) */
  session: SessionView | null;
  /** End was pressed and not answered yet */
  confirming?: boolean;
  /** the first seconds of a break whose watering is still to be seen */
  watering?: boolean;
  /** the other sessions in progress, the one left last first: *Resume* means that one */
  waiting: readonly { taskName: string; totalRemainingMs: number }[];
  /** the planned session whose time has come */
  due: Pick<OccurrenceView, 'name' | 'at' | 'lengthMinutes' | 'planId'> | null;
  /** the next planned session, within a day (default: none) */
  next?: Pick<OccurrenceView, 'name' | 'at'> | null;
  /** the session that finished and has not been closed */
  done: {
    taskName: string;
    blocks: readonly PlanBlockLike[];
    plantName: string;
    placed: boolean;
    replaced: string | null;
    /** when it ended, if nobody was looking */
    endedAt: number | null;
    /** minutes studied today, if there was more than this session */
    today: number | null;
  } | null;
  /** no session was ever started */
  firstVisit: boolean;
  today: { minutes: number; plants: number };
  /** finished plants in the garden on view */
  plants: number;
  /** this browser can open the floating timer */
  widget: boolean;
  now: number;
  /** a time of day in words (default: the browser's locale) */
  time?(at: number): string;
}

const clockTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const EVERYWHERE: LayoutMode[] = ['desk', 'phone', 'rail'];

/** "25 min", "1 h", "1 h 40 min" */
export function durationText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const parts = [m >= 60 ? `${Math.floor(m / 60)} h` : '', m % 60 || m < 60 ? `${m % 60} min` : ''];
  return parts.filter(Boolean).join(' ');
}

/** The end question's note: the minutes stay in the log, only the plant is lost. */
export function endingLine(minutes: number, plantName: string): string {
  const plant = inSentence(plantName);
  if (minutes < 1) return `Your ${plant} won’t bloom this time.`;
  return `Your ${durationText(minutes)} still ${minutes === 1 || minutes === 60 ? 'counts' : 'count'}. The ${plant} won’t bloom this time.`;
}

/** "Ended at 21:54.", "Ended yesterday at 21:54.", "Ended on 21 December at 21:54." */
export function endedLine(at: number, now: number, time: (at: number) => string): string {
  const today = dayRange(now).from;
  if (at >= today) return `Ended at ${time(at)}.`;
  if (at >= dayRange(today - 1).from) return `Ended yesterday at ${time(at)}.`;
  return `Ended on ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} at ${time(at)}.`;
}

export const plantCount = (n: number): string => `${n} plant${n === 1 ? '' : 's'}`;
const minutesLeft = (ms: number): number => Math.ceil(ms / MINUTE_MS);

export function timerState(i: TimerInput): TimerState {
  const phase = timerPhase(i.session);
  if (phase === 'longPause') return 'still';
  if (phase !== 'idle') return i.confirming ? 'ending' : phase;
  if (i.done) return 'done';
  if (i.due) return 'due';
  if (i.waiting.length > 0) return 'waiting';
  return i.firstVisit ? 'first' : 'idle';
}

function planSegments(blocks: readonly PlanBlockLike[], elapsedMinutes: number): PlanSegment[] {
  let start = 0;
  return blocks.map((b) => {
    const filled = b.minutes > 0 ? Math.min(1, Math.max(0, (elapsedMinutes - start) / b.minutes)) : 1;
    start += b.minutes;
    return { kind: b.kind, minutes: b.minutes, filled };
  });
}

function planLabel(v: SessionView): string {
  const left = `${durationText(minutesLeft(v.totalRemainingMs))} left in all.`;
  if (v.block.kind === 'break') return `Break. ${left}`;
  return v.focusCount > 1 ? `Block ${v.focusIndex} of ${v.focusCount}. ${left}` : left;
}

const RESUME: TimerButton = { id: 'resume', label: 'Resume', icon: 'play', primary: true };
const END: TimerButton = { id: 'end', label: 'End' };
const END_SESSION: TimerButton = { id: 'end-session', label: 'End session' };

const timeOf = (i: TimerInput) => i.time ?? ((at: number): string => clockTime.format(at));

/** The rows of a running session; `timerView` adds what its state changes. */
function sessionRows(i: TimerInput, v: SessionView, state: TimerState): TimerView {
  const plant = inSentence(v.plantName);
  const others: TimerButton[] = i.waiting.length > 0 ? [{ id: 'sessions', label: `${i.waiting.length} waiting` }] : [];
  const base = {
    state,
    detail: null,
    until: null,
    digits: formatTimer(v.blockRemainingMs),
    total: null,
    segments: planSegments(v.blocks, v.totalMinutes - v.totalRemainingMs / MINUTE_MS),
    planLabel: planLabel(v),
    note: v.away ? `Growing ${inGarden(v.away.name)}` : null,
    next: null,
  };
  const until = v.block.kind === 'focus' ? `until ${timeOf(i)(i.now + v.totalRemainingMs)}` : null;
  const go: TimerButton[] = v.away ? [{ id: 'go', label: 'Go there' }] : [];
  switch (state) {
    case 'still':
      return {
        ...base,
        icon: 'pause',
        label: 'Still with us?',
        note: `Paused for ${spokenMinutes(Math.floor(v.pausedForMs / MINUTE_MS))}. Your ${plant} keeps its growth.`,
        actions: [RESUME, END_SESSION],
      };
    case 'ending':
      return {
        ...base,
        icon: v.paused ? 'pause' : v.block.kind === 'break' ? 'drops' : 'sprout',
        label: 'End this session?',
        note: endingLine(v.focusedMinutes, v.plantName),
        actions: [{ id: 'keep', label: 'Keep studying', primary: true }, END_SESSION],
      };
    case 'paused':
      return { ...base, icon: 'pause', label: 'Paused', detail: v.block.kind === 'break' ? 'Break' : v.taskName, until, actions: [RESUME, END, ...others, ...go] };
    case 'break':
      return {
        ...base,
        icon: 'drops',
        label: 'Break',
        detail: i.watering ? `Your ${plant} is being watered` : `Focus resumes at ${timeOf(i)(i.now + v.blockRemainingMs)}`,
        actions: [
          { id: 'skip', label: 'Skip break' },
          { id: 'pause', label: 'Pause', icon: 'pause', iconOnly: EVERYWHERE },
          END,
          ...others,
          ...go,
        ],
      };
    default:
      return {
        ...base,
        icon: 'sprout',
        label: 'Focus',
        detail: v.taskName,
        until,
        actions: [
          { id: 'pause', label: 'Pause', icon: 'pause', iconOnly: ['rail'] },
          END,
          ...(i.widget ? [{ id: 'widget', label: 'Floating timer', icon: 'floating', iconOnly: ['desk'], modes: ['desk'] } satisfies TimerButton] : []),
          ...(others.length > 0 ? others : [{ id: 'another', label: 'Another subject' } satisfies TimerButton]),
          ...go,
        ],
      };
  }
}

/** "Next: Past papers, 20:00", "Next: Statistics ch. 5, tomorrow 9:00" */
export function nextLine(i: Pick<TimerInput, 'next' | 'now' | 'time'>): string | null {
  if (!i.next) return null;
  const at = (i.time ?? ((t: number) => clockTime.format(t)))(i.next.at);
  return `Next: ${i.next.name}, ${dayKey(i.next.at) === dayKey(i.now) ? '' : 'tomorrow '}${at}`;
}

export function timerView(i: TimerInput): TimerView {
  const state = timerState(i);
  if (i.session) return sessionRows(i, i.session, state);

  const quiet = { state, icon: null, label: '', detail: null, until: null, digits: null, segments: null, planLabel: null, next: null };
  const resting = { ...quiet, next: nextLine(i) };
  const start: TimerButton = { id: 'start', label: 'Start studying', primary: true };
  const next = i.waiting[0];

  if (state === 'done' && i.done) {
    const d = i.done;
    const time = timeOf(i);
    const grown = d.placed ? `Your ${d.plantName} has bloomed.` : `Your ${d.plantName} was pressed and kept.`;
    // a plan whose time has come is offered here, so it does not pass unseen behind Done
    const due = i.waiting.length < MAX_SESSIONS ? i.due : null;
    const planned = due ? `${due.name} was planned for ${time(due.at)}.` : null;
    const ended = d.endedAt !== null ? endedLine(d.endedAt, i.now, time) : null;
    const today = d.today !== null ? `${durationText(d.today)} today.` : null;
    const lines = [[grown, d.replaced ? `${d.replaced} was pressed and kept.` : null], [ended, today, planned]];
    const first: TimerButton = due
      ? { id: 'start-due', label: `Start ${due.name}`, primary: true }
      : next
        ? { id: 'resume', label: `Resume ${next.taskName}`, primary: true }
        : { id: 'another', label: 'Start another', primary: true };
    return {
      ...quiet,
      icon: 'tick',
      label: d.taskName,
      detail: durationText(planMinutes({ blocks: [...d.blocks] })),
      total: 'Done',
      segments: d.blocks.map((b) => ({ ...b, filled: 1 })),
      note: lines.map((l) => l.filter(Boolean).join(' ')).filter(Boolean).join('\n'),
      actions: [first, { id: 'close', label: 'Close' }],
    };
  }

  if (state === 'due' && i.due) {
    const o = i.due;
    const full = i.waiting.length >= MAX_SESSIONS;
    const plan = o.lengthMinutes !== null && o.planId ? findPlan(o.lengthMinutes, o.planId)?.name : undefined;
    const length = o.lengthMinutes === null ? 'You choose the time when you start' : [durationText(o.lengthMinutes), plan].filter(Boolean).join(', ');
    return {
      ...quiet,
      icon: 'calendar',
      label: `Planned for ${timeOf(i)(o.at)}`,
      total: o.name,
      note: full ? 'Three plants are growing. Finish one to start this.' : length,
      actions: full
        ? [{ id: 'sessions', label: 'See sessions' }]
        : [
            { id: 'start-due', label: 'Start', primary: true },
            { id: 'dismiss-due', label: 'Not this time' },
          ],
    };
  }

  if (next) {
    if (i.waiting.length > 1) {
      return { ...quiet, total: `${i.waiting.length} sessions waiting`, note: null, actions: [{ id: 'sessions', label: 'Choose one', primary: true }] };
    }
    return {
      ...quiet,
      total: next.taskName,
      note: `Waiting, ${durationText(minutesLeft(next.totalRemainingMs))} left`,
      actions: [RESUME, { id: 'another', label: 'Start another' }],
    };
  }

  if (state === 'first') {
    return { ...resting, total: APP_NAME, note: 'Start a session and put this aside. A plant grows here while you study.', actions: [start] };
  }
  if (Math.round(i.today.minutes) > 0) {
    const grown = i.today.plants > 0 ? `, ${plantCount(i.today.plants)} grown` : '';
    return { ...resting, total: durationText(i.today.minutes), note: `studied today${grown}`, actions: [start] };
  }
  if (i.plants > 0) return { ...resting, total: plantCount(i.plants), note: 'grown in this garden', actions: [start] };
  // nothing today and nothing here: a zero would read as a reproach
  return { ...resting, total: APP_NAME, note: 'A plant grows here while you study.', actions: [start] };
}
