import { MINUTE_MS } from '../../core/session';
import type { PlanBlockLike } from '../plan-line';
import type { SessionView } from '../session-view';

export const POMODORO: PlanBlockLike[] = [
  { kind: 'focus', minutes: 35 },
  { kind: 'break', minutes: 5 },
  { kind: 'focus', minutes: 35 },
];

/** A session `elapsed` minutes into its plan, as `sessionView` would tell it. */
export function viewAt(elapsed: number, over: Partial<SessionView> = {}): SessionView {
  const blocks = over.blocks ?? POMODORO;
  let start = 0;
  let index = 0;
  while (index < blocks.length - 1 && elapsed >= start + blocks[index]!.minutes) start += blocks[index++]!.minutes;
  const block = blocks[index]!;
  const total = blocks.reduce((sum, b) => sum + b.minutes, 0);
  const focus = (list: PlanBlockLike[]) => list.filter((b) => b.kind === 'focus').length;
  return {
    id: 'a',
    taskName: 'Biology ch. 4',
    speciesId: 'japanese-iris',
    plantName: 'Japanese Iris',
    blocks,
    blockIndex: index,
    block,
    blockRemainingMs: (start + block.minutes - elapsed) * MINUTE_MS,
    totalRemainingMs: (total - elapsed) * MINUTE_MS,
    totalMinutes: total,
    focusIndex: focus(blocks.slice(0, index + 1)) + (block.kind === 'break' ? 1 : 0),
    focusCount: focus(blocks),
    wateredBlocks: [],
    paused: false,
    longPause: false,
    pausedForMs: 0,
    growth: elapsed / total,
    focusedMinutes: Math.round(blocks.slice(0, index).reduce((sum, b) => sum + (b.kind === 'focus' ? b.minutes : 0), 0) + (block.kind === 'focus' ? elapsed - start : 0)),
    away: null,
    ...over,
  };
}
