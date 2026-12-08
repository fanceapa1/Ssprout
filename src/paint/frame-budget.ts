/**
 * The sharpening budget (ADR 0396): the painting that follows a zoom (the scene's detail, the
 * light plates' detail, the creatures' sharper sprites) shares a few ms of main-thread time per
 * frame, so that two kinds landing in one frame no longer add up to a 35-50 ms frame.
 */

export type SharpKind = 'scene' | 'light' | 'fauna';

/** What one kind of sharpening work sees of the ledger. */
export interface FrameShare {
  /** ms this kind may spend right now; 0 or less: wait for the next frame */
  left(): number;
  spend(ms: number): void;
  /** resolves just after the next frame has been drawn (or soon, when no frame comes) */
  nextFrame(): Promise<void>;
}

export interface FrameBudgetOptions {
  /** ms of sharpening per frame, all kinds together */
  frameMs: number;
  /** ms a kind keeps for itself while it has work, so a busier kind cannot starve it */
  shares: Record<SharpKind, number>;
  now?: () => number;
  /** call back at the start of the next frame (default: requestAnimationFrame, if any) */
  onFrame?: (cb: () => void) => void;
  /** call back after the current task and the frame's drawing (default: a macrotask) */
  later?: (cb: () => void) => void;
  /** a frame that never comes (a hidden tab, no animation frames) is assumed after this many ms */
  fallbackMs?: number;
  /** a kind that has not asked for this long (ms) has no work to keep a share for */
  idleMs?: number;
}

export interface FrameBudget {
  share(kind: SharpKind): FrameShare;
  /** ms spent in the current frame, debt of a frame that overran included */
  spent(): number;
}

export function createFrameBudget(opts: FrameBudgetOptions): FrameBudget {
  const now = opts.now ?? (() => performance.now());
  const raf = opts.onFrame ?? (typeof requestAnimationFrame === 'function' ? (cb: () => void) => void requestAnimationFrame(cb) : undefined);
  const later = opts.later ?? ((cb: () => void) => void setTimeout(cb, 0));
  const fallbackMs = opts.fallbackMs ?? 40;
  const idleMs = opts.idleMs ?? 120;
  const kinds: SharpKind[] = ['scene', 'light', 'fauna'];
  let spent = 0;
  const served = new Set<SharpKind>();
  const asked = new Map<SharpKind, number>();
  let waiters: Array<() => void> = [];
  let armed = false;

  const frame = (): void => {
    armed = false;
    spent = Math.max(0, spent - opts.frameMs);
    served.clear();
    const w = waiters;
    waiters = [];
    for (const r of w) later(r);
  };

  const arm = (): void => {
    if (armed) return;
    armed = true;
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      clearTimeout(timer);
      frame();
    };
    const timer = setTimeout(fire, fallbackMs);
    raf?.(fire);
  };

  const reserved = (kind: SharpKind): number => {
    const t = now();
    let sum = 0;
    for (const k of kinds) if (k !== kind && !served.has(k) && t - (asked.get(k) ?? -Infinity) < idleMs) sum += opts.shares[k];
    return sum;
  };

  return {
    spent: () => spent,
    share(kind) {
      return {
        left() {
          asked.set(kind, now());
          return opts.frameMs - spent - reserved(kind);
        },
        spend(ms) {
          served.add(kind);
          if (ms <= 0) return;
          spent += ms;
          arm();
        },
        nextFrame() {
          arm();
          return new Promise<void>((r) => waiters.push(r));
        },
      };
    },
  };
}

/** Per-frame numbers (ADR 0396): 15 ms in all, of which a kind with work keeps its share. */
export const SHARPEN_FRAME_MS = 15;
export const SHARPEN_SHARES: Record<SharpKind, number> = { scene: 6, light: 4, fauna: 4 };

let shared: FrameBudget | null | undefined;

/** The app's budget, or null where there are no animation frames (unit tests): work then runs as before. */
export function sharpenShare(kind: SharpKind): FrameShare | null {
  if (shared === undefined) shared = typeof requestAnimationFrame === 'function' ? createFrameBudget({ frameMs: SHARPEN_FRAME_MS, shares: SHARPEN_SHARES }) : null;
  return shared?.share(kind) ?? null;
}
