import { MINUTE_MS } from '../core/session';
import type { SceneryId } from '../scenery/ids';
import type { UIContext } from './context';
import type { PlanBlockLike } from './plan-line';

/**
 * Everything the timer shows about the running session, read from `controller.status()`
 * in one place (so the panel never re-derives session maths).
 */
export interface SessionView {
  id: string;
  taskName: string;
  speciesId: string;
  plantName: string;
  blocks: PlanBlockLike[];
  blockIndex: number;
  block: PlanBlockLike;
  blockRemainingMs: number;
  totalRemainingMs: number;
  totalMinutes: number;
  /** 1-based index of the current (or upcoming) focus block, and how many there are */
  focusIndex: number;
  focusCount: number;
  /** indices of watered break blocks */
  wateredBlocks: number[];
  paused: boolean;
  longPause: boolean;
  pausedForMs: number;
  growth: number;
  /** focus studied so far, in whole minutes: what the log keeps if it ends now */
  focusedMinutes: number;
  /** the garden the plant grows in, when that is not the one on view (ADR 0244) */
  away: { id: SceneryId; name: string } | null;
}

/** What the session is doing, as every timer surface tells it. */
export type TimerPhase = 'idle' | 'focus' | 'break' | 'paused' | 'longPause';

export function timerPhase(v: Pick<SessionView, 'paused' | 'longPause' | 'block'> | null): TimerPhase {
  if (!v) return 'idle';
  if (v.paused) return v.longPause ? 'longPause' : 'paused';
  return v.block.kind;
}

export function sessionView(ctx: UIContext): SessionView | null {
  const st = ctx.deps.controller.status();
  const s = st.session;
  const t = st.timeline;
  if (!s || !t) return null;
  const blocks = s.plan.blocks;
  const focusBefore = blocks.slice(0, t.blockIndex + 1).filter((b) => b.kind === 'focus').length;
  const def = ctx.deps.getSpecies(s.speciesId);
  const elsewhere = !s.unplaced && s.sceneryId !== ctx.deps.store.get().scenery;
  const garden = elsewhere ? ctx.deps.sceneries?.find((g) => g.id === s.sceneryId) : undefined;
  return {
    id: s.id,
    taskName: s.taskName,
    speciesId: s.speciesId,
    plantName: def?.name ?? 'seedling',
    blocks,
    blockIndex: t.blockIndex,
    block: t.block,
    blockRemainingMs: t.blockRemainingMs,
    totalRemainingMs: t.totalRemainingMs,
    totalMinutes: blocks.reduce((sum, b) => sum + b.minutes, 0),
    focusIndex: Math.max(1, t.block.kind === 'focus' ? focusBefore : focusBefore + 1),
    focusCount: blocks.filter((b) => b.kind === 'focus').length,
    wateredBlocks: s.waterings,
    paused: st.phase === 'paused',
    longPause: st.longPause,
    pausedForMs: st.pausedForMs,
    growth: t.growth,
    focusedMinutes: Math.round(t.focusDoneMs / MINUTE_MS),
    away: garden ? { id: garden.id, name: garden.name } : null,
  };
}
