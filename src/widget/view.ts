import { formatClock, MINUTE_MS } from '../core/session';
import type { LineIconName } from '../ui/icons';
import { durationText } from '../ui/session/timer-view';
import type { BlockKind, WidgetSession, WidgetStatus } from './contract';

/** What the floating timer shows, derived purely from the controller's status. */

export type WidgetMode = 'idle' | 'focus' | 'break' | 'paused' | 'complete';
export type WidgetActionKind = 'pause' | 'resume' | 'skip' | 'open' | 'switch';

export interface WidgetButton {
  kind: WidgetActionKind;
  label: string;
  /** the one green button */
  primary: boolean;
}

/** One block of the plan. */
export interface PlanSegment {
  kind: BlockKind;
  minutes: number;
  /** how much of it is over, 0 to 1 */
  filled: number;
}

export interface WidgetView {
  mode: WidgetMode;
  icon: LineIconName | null;
  /** the state in a word ('' when idle) */
  word: string;
  /** the task ('' when idle); stands in for the word on hover */
  task: string;
  /** the digits: time left in the current block ('' when nothing runs) */
  time: string;
  /** a sentence in place of the digits ('' while a session runs) */
  note: string;
  segments: PlanSegment[];
  /** the segments in words */
  planLabel: string;
  /** plant growth 0..1 (focused time ÷ total focus) */
  growth: number;
  buttons: WidgetButton[];
  speciesId: string | null;
  seed: number;
  /** the session the 'switch' button makes active (ADR 0157), or null */
  switchTo: string | null;
}

export const IDLE_TEXT = 'No session running';

export const LABEL: Record<WidgetActionKind, string> = {
  pause: 'Pause',
  resume: 'Resume',
  skip: 'Skip break',
  open: 'Open garden',
  switch: 'Switch',
};

const button = (kind: WidgetActionKind, primary = false, label = LABEL[kind]): WidgetButton => ({ kind, label, primary });

/** The idle card's line when sessions wait. */
export const waitingText = (tasks: readonly string[]): string =>
  tasks.length === 1 ? `“${tasks[0]}” is waiting` : `${tasks.length} sessions waiting`;

/**
 * Which session the card's switch goes to: with one active, the next one in progress after it
 * (cycling through all of them in start order); with none active, the one left last.
 */
export function switchTarget(st: WidgetStatus): string | null {
  const list = st.sessions ?? [];
  if (list.length === 0) return null;
  const i = list.findIndex((x) => x.active);
  if (i < 0) return (list.find((x) => x.lastLeft) ?? list[list.length - 1]!).session.id;
  return list.length > 1 ? list[(i + 1) % list.length]!.session.id : null;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

export interface WidgetViewOptions {
  /** the session that just completed (shown in bloom until a new one starts) */
  completed?: WidgetSession | null;
  /** its plant had no spot in the garden (ADR 0424) */
  pressed?: boolean;
  /** display name of a species (default: "plant") */
  speciesName?: (id: string) => string | undefined;
  /** the controller can switch sessions (default true) */
  canSwitch?: boolean;
}

export function widgetView(st: WidgetStatus, opts: WidgetViewOptions = {}): WidgetView {
  const s = st.session;
  const tl = st.timeline;
  const target = opts.canSwitch === false ? null : switchTarget(st);
  const quiet = { word: '', task: '', time: '', note: '', segments: [], planLabel: '', growth: 0, speciesId: null, seed: 0, switchTo: target };

  if (st.phase === 'idle' || !s || !tl) {
    const done = st.phase === 'idle' ? opts.completed : null;
    // others wait (none active): offer to resume the one left last, never on its own (ADR 0152)
    const resume = target ? [button('switch', !done, LABEL.resume)] : [];
    if (done) {
      return {
        ...quiet,
        mode: 'complete',
        icon: 'check',
        word: 'Done',
        task: done.taskName,
        note: `Your ${opts.speciesName?.(done.speciesId) ?? 'plant'} ${opts.pressed ? 'was pressed and kept' : 'has bloomed'}`,
        segments: done.plan.blocks.map((b) => ({ ...b, filled: 1 })),
        growth: 1,
        buttons: [button('open', true), ...resume],
        speciesId: done.speciesId,
        seed: done.seed,
      };
    }
    const waiting = (st.sessions ?? []).map((x) => x.session.taskName);
    return { ...quiet, mode: 'idle', icon: null, note: waiting.length > 0 ? waitingText(waiting) : IDLE_TEXT, buttons: [...resume, button('open')] };
  }

  const left = `${durationText(Math.ceil(tl.totalRemainingMs / MINUTE_MS))} left in all.`;
  const base = {
    ...quiet,
    task: s.taskName,
    time: formatClock(tl.blockRemainingMs),
    segments: s.plan.blocks.map((b, i) => ({
      kind: b.kind,
      minutes: b.minutes,
      filled: i < tl.blockIndex ? 1 : i > tl.blockIndex ? 0 : clamp01(1 - tl.blockRemainingMs / (b.minutes * MINUTE_MS)),
    })),
    planLabel: tl.block.kind === 'break' ? `Break. ${left}` : left,
    growth: clamp01(tl.growth),
    speciesId: s.speciesId,
    seed: s.seed,
  };
  const others = target ? [button('switch')] : [];
  switch (st.phase) {
    case 'break':
      return { ...base, mode: 'break', icon: 'drop', word: 'Break', buttons: [button('skip'), button('pause'), button('open')] };
    case 'paused':
      return { ...base, mode: 'paused', icon: 'pause', word: 'Paused', buttons: [button('resume', true), ...others, button('open')] };
    default:
      return { ...base, mode: 'focus', icon: 'sprout', word: 'Focus', buttons: [button('pause'), ...others, button('open')] };
  }
}
