/**
 * Pictures outlive the GPU (ADR 0431, docs/systems/render.md › A lost GPU). What is kept is painted in
 * main memory (`PAINTED_ON`) or is a bitmap made from it. What is only composed on a GPU canvas notes
 * the epoch it was composed in, and is made again, on a new canvas, once `gpuEpoch()` has moved on.
 */
let epoch = 0;

export const gpuEpoch = (): number => epoch;

/** Everything composed on a GPU canvas is gone. */
export function forgetGpu(): void {
  epoch++;
}

export interface GpuWatchOptions {
  /** a canvas on the GPU whose events tell: the stage, the floating timer */
  canvas: EventTarget;
  /** whether what is composed has gone blank without an event (asked once when the page is shown again) */
  blank?: () => boolean;
  /** draw again; frames under way notice the epoch by themselves */
  redraw: () => void;
  doc?: Document;
  win?: Window;
  /** monotonic ms */
  now?: () => number;
  after?: (fn: () => void, ms: number) => unknown;
}

/** Losses within this time count as one run of failures. */
const RUN_MS = 60_000;
/** So many are answered at once; then the wait doubles from a second to at most `MAX_WAIT_MS`. */
const AT_ONCE = 2;
const MAX_WAIT_MS = 30_000;

/** How long to wait before drawing again after `recent` recoveries in the last minute: a GPU that keeps failing is let be. */
export const recoveryWait = (recent: number): number => (recent < AT_ONCE ? 0 : Math.min(MAX_WAIT_MS, 1000 * 2 ** (recent - AT_ONCE)));

/** Draw again when the GPU comes back, or when the page is shown again with blank layers. Returns the end of it. */
export function watchGpu(opts: GpuWatchOptions): () => void {
  const now = opts.now ?? (() => performance.now());
  const after = opts.after ?? ((fn, ms) => setTimeout(fn, ms));
  let recent: number[] = [];
  let waiting = false;
  let ended = false;

  const recover = () => {
    waiting = false;
    if (ended) return;
    recent.push(now());
    forgetGpu();
    opts.redraw();
  };
  const back = () => {
    if (waiting) return;
    recent = recent.filter((t) => now() - t < RUN_MS);
    const wait = recoveryWait(recent.length);
    if (wait === 0) return recover();
    waiting = true;
    after(recover, wait);
  };
  const shown = () => {
    if (opts.doc?.visibilityState !== 'hidden' && opts.blank?.()) back();
  };

  opts.canvas.addEventListener('contextrestored', back);
  opts.doc?.addEventListener('visibilitychange', shown);
  opts.win?.addEventListener('pageshow', shown);
  return () => {
    ended = true;
    opts.canvas.removeEventListener('contextrestored', back);
    opts.doc?.removeEventListener('visibilitychange', shown);
    opts.win?.removeEventListener('pageshow', shown);
  };
}
