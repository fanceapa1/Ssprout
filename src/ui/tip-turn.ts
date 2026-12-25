import type { SessionPhase } from '../core/session';
import type { TipId } from '../core/tips';

/**
 * How long a note may stay while someone focuses (ADR 0457): one note in a block of focus, for
 * twenty seconds on screen, then none until the break. Outside focus it has no say. Pure.
 */
export const TIP_FOCUS_MS = 20_000;
/** what a note has left at least once the pointer or the focus leaves it */
export const TIP_LINGER_MS = 2_000;

/** what the active session is doing: `block` is the block of its plan it is in */
export interface TipMoment {
  phase: SessionPhase;
  session: string | null;
  block: number;
}

export interface TipTurn {
  /** may this note stand now? */
  allows(id: TipId): boolean;
  /** this note stands: in focus it is the block's one */
  take(id: TipId): void;
  /**
   * Count the time since the last call, if the note was free to go then and is now. `shown` is the
   * note somebody can see, `held` that they point at it or are in it. True once its time is up.
   */
  count(shown: TipId | null, held: boolean): boolean;
}

export function createTipTurn(deps: { now(): number; moment(): TipMoment }): TipTurn {
  const first = deps.moment();
  // a page opened in the middle of a block keeps quiet until the break
  let turn: { session: string | null; block: number; tip: TipId | null; left: number } | null =
    first.phase === 'focus' || first.phase === 'paused' ? { session: first.session, block: first.block, tip: null, left: 0 } : null;
  let at = deps.now();
  let wasFree = false;

  /** the turn of this block of focus; null outside focus. A pause and a switch go on with the same one. */
  function current(): typeof turn {
    const { phase, session, block } = deps.moment();
    if (phase === 'paused') return null;
    if (phase !== 'focus') return (turn = null);
    if (!turn || (turn.session === session && turn.block !== block)) turn = { session, block, tip: null, left: TIP_FOCUS_MS };
    else Object.assign(turn, { session, block });
    return turn;
  }

  return {
    allows(id) {
      const t = current();
      return !t || (t.left > 0 && (t.tip ?? id) === id);
    },
    take(id) {
      const t = current();
      if (t) t.tip ??= id;
    },
    count(shown, held) {
      const now = deps.now();
      const passed = now - at;
      at = now;
      const t = current();
      const mine = t !== null && shown !== null && t.tip === shown;
      if (mine && held) t.left = Math.max(t.left, TIP_LINGER_MS);
      const free = mine && !held;
      if (free && wasFree) t.left -= passed;
      wasFree = free;
      return free && t.left <= 0;
    },
  };
}
