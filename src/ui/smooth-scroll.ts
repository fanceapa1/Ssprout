import {
  approach,
  clampScroll,
  glideAt,
  glideDuration,
  keyScroll,
  smoothWheel,
  wheelPixels,
} from './scroll-math';

/**
 * The page's own smooth scrolling (ADR 0131). The document scrolls natively underneath; this only
 * decides *how* wheel, keyboard and in-page jumps move it:
 * - a notched wheel (anywhere on the page, the garden canvas included) and arrow keys: an eased approach to
 *   a target that each further input pushes on;
 * - trackpads (`smoothWheel`): untouched, the browser scrolls them off the main thread (ADR 0428);
 * - PgUp/PgDn/Space/Home/End and `scrollTo`/`scrollToElement` (in-page jumps, the timer pill):
 *   a timed glide that breathes in and out;
 * - touch: untouched (native momentum); scrollbar drags and any other native scroll (find in page,
 *   focus moving, test tools) are adopted at once — the next input starts from wherever the page is;
 * - `prefers-reduced-motion: reduce`: every input lands at once, no smoothing.
 * ctrl/⌘ + wheel (trackpad pinch) is never turned into page scrolling (the stage's zoom hook).
 * Inner scrollers (an open sheet, a long list) keep their own native wheel scrolling.
 */
export interface ScrollState {
  /** current scroll position (px) */
  y: number;
  /** furthest scroll position (px) */
  max: number;
  /** where an animation is heading (= y when idle) */
  target: number;
  animating: boolean;
  /** false under reduced motion */
  smooth: boolean;
}

export interface ScrollOptions {
  /** land at once (no glide) */
  instant?: boolean;
}

export interface SmoothScroll {
  state(): ScrollState;
  /** `state().target` without reading layout (no `scrollHeight`) */
  target(): number;
  /** glide to `y`; resolves when it arrives (or is interrupted by other scrolling) */
  scrollTo(y: number, opts?: ScrollOptions): Promise<void>;
  /** glide so `el` sits `offset` px below the top of the viewport */
  scrollToElement(el: Element, opts?: ScrollOptions & { offset?: number }): Promise<void>;
  /** called after every scroll position change, native or ours (for the scrollbar) */
  onChange(fn: (s: ScrollState) => void): () => void;
  dispose(): void;
}

export interface SmoothScrollDeps {
  win?: Window;
  /** start in reduced motion (also follows the media query when `win.matchMedia` exists) */
  reducedMotion?: boolean;
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
/** Controls that use the arrow keys themselves. */
const ARROW_OWNERS = '[role="radio"], [role="radiogroup"], [role="slider"], [role="tab"], [role="tablist"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="spinbutton"], [role="combobox"], [role="grid"], [role="tree"]';
/** Wheel events closer than this belong to one trackpad swipe (ms). */
const SWIPE_GAP_MS = 120;
/** Space activates these instead of scrolling. */
const ACTIVATES = 'button, a[href], summary, label, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"])';

/** Which way a scrolling key moves (1 down, -1 up, 0 not a vertical scrolling key). */
export function keyDirection(key: string, shift = false): -1 | 0 | 1 {
  switch (key) {
    case 'ArrowDown':
    case 'PageDown':
    case 'End':
      return 1;
    case 'ArrowUp':
    case 'PageUp':
    case 'Home':
      return -1;
    case ' ':
    case 'Spacebar':
      return shift ? -1 : 1;
    default:
      return 0;
  }
}

export function createSmoothScroll(deps: SmoothScrollDeps = {}): SmoothScroll {
  const win = deps.win ?? window;
  const doc = win.document;
  const listeners = new Set<(s: ScrollState) => void>();
  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let smooth = !(deps.reducedMotion ?? media?.matches ?? false);

  let mode: 'idle' | 'follow' | 'glide' = 'idle';
  let target = win.scrollY;
  let pos = win.scrollY;
  let lastApplied = win.scrollY;
  let glide = { from: 0, to: 0, start: 0, duration: 0 };
  let raf: number | null = null;
  let lastTs: number | null = null;
  let waiters: Array<() => void> = [];

  const el = () => doc.scrollingElement ?? doc.documentElement;
  const maxScroll = () => Math.max(0, el().scrollHeight - win.innerHeight);
  /** `maxScroll` while the page moves: measured again only once the page's size has changed (ADR 0428) */
  let known: number | null = null;
  const forgetRoom = () => (known = null);
  const pageSize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(forgetRoom);
  pageSize?.observe(doc.body);
  const room = () => (pageSize ? (known ??= maxScroll()) : maxScroll());
  const state = (): ScrollState => ({ y: win.scrollY, max: maxScroll(), target: mode === 'idle' ? win.scrollY : target, animating: mode !== 'idle', smooth });
  /** tell the scrollbar where the page is, from what is known: nothing is measured */
  const emit = (y = pos) => {
    const s: ScrollState = { y, max: room(), target: mode === 'idle' ? y : target, animating: mode !== 'idle', smooth };
    for (const fn of [...listeners]) fn(s);
  };

  const settle = () => {
    mode = 'idle';
    if (raf !== null) win.cancelAnimationFrame(raf);
    raf = null;
    lastTs = null;
    const w = waiters;
    waiters = [];
    for (const fn of w) fn();
  };

  const apply = (y: number) => {
    pos = y;
    lastApplied = y;
    win.scrollTo({ top: y, left: win.scrollX, behavior: 'instant' as ScrollBehavior });
  };

  const frame = (ts: number) => {
    raf = null;
    const dt = lastTs === null ? 16 : Math.min(64, ts - lastTs);
    lastTs = ts;
    const max = room();
    target = clampScroll(target, max);
    let next: number;
    if (mode === 'glide') {
      next = glideAt(glide.from, clampScroll(glide.to, max), ts - glide.start, glide.duration);
      if (ts - glide.start >= glide.duration) next = clampScroll(glide.to, max);
    } else {
      next = approach(pos, target, dt);
    }
    apply(next);
    if (next === target) {
      settle();
      emit();
      return;
    }
    emit(); // after the scroll: writing the scrollbar first would cost a style pass inside it
    raf = win.requestAnimationFrame(frame);
  };

  const run = () => {
    raf ??= win.requestAnimationFrame(frame);
  };

  /** Move toward `y`: eased approach (`follow`), timed `glide`, or at once without smoothing. */
  function go(y: number, how: 'follow' | 'glide', instant = false): Promise<void> {
    const to = clampScroll(y, maxScroll());
    const done = new Promise<void>((resolve) => waiters.push(resolve));
    if (!smooth || instant) {
      target = to;
      apply(to);
      settle();
      emit();
      return done;
    }
    if (mode === 'idle') pos = win.scrollY;
    target = to;
    if (how === 'glide') {
      glide = { from: pos, to, start: win.performance.now(), duration: glideDuration(to - pos) };
      mode = 'glide';
    } else if (mode !== 'glide' || how === 'follow') {
      mode = 'follow';
    }
    if (Math.abs(to - pos) <= 0.5) {
      apply(to);
      settle();
      emit();
      return done;
    }
    run();
    return done;
  }

  // ── inputs ──────────────────────────────────────────────────────────────────────────────
  const modalOpen = () => doc.querySelector('dialog[open]') !== null;

  /** An element between the target and the page that will scroll natively in this direction. */
  function innerScroller(from: EventTarget | null, dy: number): boolean {
    let n = from instanceof Element ? from : null;
    const root = el();
    while (n && n !== root && n !== doc.body) {
      if (n.scrollHeight > n.clientHeight + 1) {
        const oy = win.getComputedStyle(n).overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
          if (dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) return true;
          if (dy < 0 && n.scrollTop > 0) return true;
        }
      }
      n = n.parentElement;
    }
    return false;
  }

  /** the last wheel event left to the browser: a trackpad's swipe stays native to its end */
  let nativeAt = -Infinity;

  const onWheel = (e: WheelEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return; // zoom gestures are not page scrolling
    if (smoothWheel(e as WheelEvent & { wheelDeltaY?: number }) || (e.deltaMode === 0 && e.timeStamp - nativeAt < SWIPE_GAP_MS)) {
      nativeAt = e.timeStamp;
      if (mode !== 'idle') settle();
      return;
    }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // sideways: native
    if (modalOpen() || innerScroller(e.target, e.deltaY)) return;
    const max = room();
    if (max <= 0) return;
    const dy = wheelPixels(e, win.innerHeight);
    if (dy === 0) return;
    e.preventDefault();
    const from = mode === 'idle' ? win.scrollY : target;
    void go(from + dy, 'follow');
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || modalOpen()) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest(EDITABLE)) return;
    if (e.key.startsWith('Arrow') && t?.closest(ARROW_OWNERS)) return;
    if ((e.key === ' ' || e.key === 'Spacebar') && t && t !== doc.body && t.closest(ACTIVATES)) return;
    // a focused inner scroller (the calendar's hours, a plant card's long story) scrolls itself
    const dir = keyDirection(e.key, e.shiftKey);
    if (dir !== 0 && t && t !== doc.body && innerScroller(t, dir)) return;
    const from = mode === 'idle' ? win.scrollY : target;
    const next = keyScroll(e.key, e.shiftKey, from, maxScroll(), win.innerHeight);
    if (!next) return;
    e.preventDefault();
    void go(next.target, next.kind === 'step' ? 'follow' : 'glide');
  };

  /** In-page anchors (`<a href="#id">`) glide instead of jumping. */
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    const id = a?.getAttribute('href')?.slice(1);
    if (!a || !id) return;
    const dest = doc.getElementById(decodeURIComponent(id));
    if (!dest) return;
    e.preventDefault();
    win.history?.replaceState?.(null, '', `#${id}`);
    void scrollToElement(dest).then(() => {
      if (dest.matches('[tabindex], a[href], button, input, select, textarea')) dest.focus({ preventScroll: true });
    });
  };

  /** Any scroll we did not make (scrollbar drag, focus, find in page, touch) is adopted. */
  const onScroll = () => {
    const y = win.scrollY;
    // our own step coming back: its frame has told the scrollbar already
    if (mode !== 'idle' && Math.abs(y - lastApplied) <= 2) return;
    if (Math.abs(y - lastApplied) > 2) {
      if (mode !== 'idle') settle();
      target = lastApplied = y;
    }
    pos = y;
    emit();
  };

  const onMotion = () => {
    smooth = !media?.matches;
    if (!smooth && mode !== 'idle') void go(target, 'follow', true);
  };

  function scrollToElement(dest: Element, opts: ScrollOptions & { offset?: number } = {}): Promise<void> {
    const top = dest.getBoundingClientRect().top + win.scrollY - (opts.offset ?? 16);
    return go(top, 'glide', opts.instant);
  }

  win.addEventListener('resize', forgetRoom);
  win.addEventListener('wheel', onWheel, { passive: false });
  win.addEventListener('keydown', onKey);
  win.addEventListener('scroll', onScroll, { passive: true });
  doc.addEventListener('click', onClick);
  media?.addEventListener?.('change', onMotion);

  return {
    state,
    target: () => (mode === 'idle' ? win.scrollY : target),
    scrollTo: (y, opts = {}) => go(y, 'glide', opts.instant),
    scrollToElement,
    onChange(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    dispose() {
      settle();
      listeners.clear();
      pageSize?.disconnect();
      win.removeEventListener('resize', forgetRoom);
      win.removeEventListener('wheel', onWheel);
      win.removeEventListener('keydown', onKey);
      win.removeEventListener('scroll', onScroll);
      doc.removeEventListener('click', onClick);
      media?.removeEventListener?.('change', onMotion);
    },
  };
}
