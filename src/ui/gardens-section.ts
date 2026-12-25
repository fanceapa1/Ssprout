import type { SceneryId } from '../scenery/ids';
import type { Opening } from '../scenery/opening';
import { cacheStore, createThumbnails, type ThumbSource } from '../scenery/thumbnail';
import { paintCache } from '../paint/persist';
import { PAINTED_ON, type AnyCanvas } from '../paint/canvas';
import { createRng } from '../core/rng';
import { focusedMinutes } from '../core/session-log';
import { plantsIn, type GardenState } from '../core/state';
import type { UIContext } from './context';
import { h, setText } from './dom';
import { openingLine } from './opening';
import { durationText, plantCount } from './session/timer-view';
import type { PanelDef } from './shell/panels';
import type { GardenChoice } from './types';

/**
 * The Gardens panel (ADR 0244): a small painting per garden to choose from, the one on view stamped.
 * Choosing dispatches `scenery/view`. Thumbnails are small overviews of each garden
 * (ADR 0285, `scenery/thumbnail.ts`): live, stored, or from the garden's pre-painted overview
 * (ADR 0339), or the garden's shipped still (ADR 0399). docs/systems/ui.md › Gardens.
 */
export interface GardensSection {
  readonly el: HTMLElement;
  /** mark the garden on view (called on every UI refresh) */
  refresh(): void;
  /** the chosen card says it is opening, or that it could not (ADR 0429); `shown` after a short wait */
  setOpening(pending: Opening | null, shown: boolean): void;
  /** take the garden on view's thumbnail soon (once it has settled), then fill the others */
  start(): void;
  /** a phone's page lies over the garden: nothing is drawn for a card nobody sees until it is gone */
  setCovered(covered: boolean): void;
  /** where each garden's thumbnail comes from (dev and tests) */
  thumbs(): Array<{ id: SceneryId; source: ThumbSource }>;
  /** resolves once the garden on view has its live thumbnail and the others theirs (dev and tests) */
  settle(): Promise<void>;
  /** the pre-paint of the gardens not on view (ADR 0339): its state, why it was skipped, what it is on */
  prepaint(): PrepaintState;
  /** resolves once the pre-paint has gone over every garden, or was skipped (dev and tests) */
  prepaintReady(): Promise<void>;
  dispose(): void;
}

export interface PrepaintState {
  /** `waiting`: the garden on view has not settled yet; `paused`: a session, a hidden tab */
  state: 'waiting' | 'running' | 'paused' | 'done' | 'skipped';
  /** why it was skipped: `save-data`, `battery` */
  reason: string | null;
}

/** below this battery level, unplugged, nothing is pre-painted */
const LOW_BATTERY = 0.2;

/** Why the pre-paint should not run on this device, or null (`navigator.connection.saveData`, a low battery). */
export async function prepaintSkip(nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator): Promise<string | null> {
  const n = nav as (Navigator & { connection?: { saveData?: boolean }; getBattery?: () => Promise<{ level: number; charging: boolean }> }) | undefined;
  if (n?.connection?.saveData) return 'save-data';
  try {
    const b = n?.getBattery ? await n.getBattery() : null;
    if (b && !b.charging && b.level <= LOW_BATTERY) return 'battery';
  } catch {
    // no battery information: go on
  }
  return null;
}

/** CSS px of the card's still (8:5, the world's shape); the canvas holds it at up to 2× */
const THUMB_W = 320;
const THUMB_H = 200;
/** after a garden's first paint, or a plant change: let the painting and the sprites settle */
const SETTLE_MS = 1500;
/** the garden on view cannot be drawn yet (switching): try again after this long */
const RETRY_MS = 400;
/** a garden that never gets ready (a system failed): stop trying after about thirty seconds */
const MAX_TRIES = 75;

const idle = (fn: () => void, timeout = 2000) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout });
  else setTimeout(fn, 0);
};
/** between the pre-paint's slices: an idle moment (a busy page still gets a few slices a second) */
const idleSlice = () => new Promise<void>((done) => idle(done, 250));
/** one slice of painting a frame: what a card in the window waits for does not wait for idle time */
const frameSlice = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));
const hidden = () => typeof document !== 'undefined' && document.hidden;

async function loadStill(url: string): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await createImageBitmap(await res.blob()) : null;
  } catch {
    return null;
  }
}

/** Give a small painting the torn edge of its sheet, in the canvas itself: a mask on what scrolls is slow. */
export function tearEdge(g: CanvasRenderingContext2D, W: number, H: number, seed: string): void {
  const rng = createRng(`edge:${seed}`);
  const px = W / THUMB_W;
  const step = 5 * px;
  const deep = (): number => rng.range(0.4, 3.4) * px;
  g.save();
  g.globalCompositeOperation = 'destination-in';
  g.beginPath();
  for (let x = 0; x < W; x += step) g.lineTo(x + deep(), deep());
  for (let y = 0; y < H; y += step) g.lineTo(W - deep(), y + deep());
  for (let x = W; x > 0; x -= step) g.lineTo(x - deep(), H - deep());
  for (let y = H; y > 0; y -= step) g.lineTo(deep(), y - deep());
  g.closePath();
  g.fill();
  g.restore();
}

/** "16 plants, 21 h 40 min": what grows in a garden and the studying that went into it. */
export function gardenLine(state: Pick<GardenState, 'plants' | 'log'>, id: SceneryId): string {
  const plants = plantsIn(state, id).length;
  if (plants === 0) return 'No plants yet';
  const minutes = focusedMinutes(state.log.filter((e) => e.sceneryId === id));
  return minutes > 0 ? `${plantCount(plants)}, ${durationText(minutes)}` : plantCount(plants);
}

/** The panel under the garden's name; on a phone More shows the same cards as a view. */
export function gardensPanel(section: Pick<GardensSection, 'el' | 'refresh'>): PanelDef {
  let body: HTMLElement;
  return {
    id: 'gardens',
    title: 'Gardens',
    size: 'narrow',
    side: 'garden',
    phone: 'full',
    mount: (el) => void (body = el),
    onOpen() {
      section.refresh();
      body.append(section.el);
    },
  };
}

/** Someone else's gardens in the same cards (ADR 0419): their pictures are never stored. */
export interface GardensSource {
  viewed(): SceneryId;
  choose(id: SceneryId): void;
  /** draw the garden on view; false when it cannot be drawn now */
  draw(target: HTMLCanvasElement): boolean;
}

export function createGardensSection(ctx: UIContext, choices: readonly GardenChoice[], other?: GardensSource): GardensSection {
  const { store, controller } = ctx.deps;
  const viewedId = other?.viewed ?? (() => store.get().scenery);
  const nameOf = (id: SceneryId) => choices.find((c) => c.id === id)?.name ?? 'garden';
  const blurbId = (id: SceneryId) => `${other ? 'visit' : 'garden'}-blurb-${id}`;
  const dpr = Math.min(2, Math.max(1, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
  const W = Math.round(THUMB_W * dpr);
  const H = Math.round(THUMB_H * dpr);
  const cards = new Map<SceneryId, { button: HTMLButtonElement; thumb: HTMLCanvasElement; line: HTMLElement; ring: HTMLElement; tick: HTMLElement; mark: HTMLElement }>();
  let opening: { pending: Opening | null; shown: boolean } = { pending: null, shown: false };
  const list = h('ul.gardens.ui', { role: 'list' });

  const fresh = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const cache = cacheStore(paintCache(), W, H);
  /** the cards in the window itself (not only near it) */
  const inView = new Set<SceneryId>();
  const thumbs = createThumbnails<CanvasImageSource>({
    ids: choices.map((c) => c.id),
    viewed: viewedId,
    live: () => {
      const draw = other ? other.draw : ctx.deps.drawOverview;
      if (!draw) return null;
      const c = fresh();
      return draw(c) ? c : null;
    },
    stored: async (id) => (other ? null : cache.stored(id)),
    store: (id, img) => {
      if (other) return;
      // a stored one is already in the cache
      if (typeof ImageBitmap === 'undefined' || !(img instanceof ImageBitmap)) cache.store(id, img as AnyCanvas);
    },
    still: async (id) => {
      const url = choices.find((c) => c.id === id)?.still;
      return url ? loadStill(url) : null;
    },
    onScreen: (id) => inView.has(id),
    paint: async (id, thumb) => {
      if (choices.find((c) => c.id === id)?.prepaint === false) return null;
      const paint = ctx.deps.paintOverview;
      if (!paint || (await skipped) !== null) return null;
      pre.state = 'running';
      return (await paint(id, W, H, background, thumb)) as CanvasImageSource | null;
    },
  });

  // the pre-paint (ADR 0339): skipped on save-data or a low battery, paused during a session or in a hidden tab
  const pre: PrepaintState = { state: 'waiting', reason: null };
  const skipped = prepaintSkip().then((why) => {
    if (why) Object.assign(pre, { state: 'skipped', reason: why });
    return why;
  });
  const pausing = () => hidden() || store.get().session !== null;
  async function background(): Promise<void> {
    const awaited = [...inView].some((id) => thumbs.source(id) === 'waiting');
    await (awaited ? frameSlice() : idleSlice());
    while (pausing() && !disposed) {
      pre.state = 'paused';
      await idleSlice();
    }
    pre.state = 'running';
  }
  let prepainted: () => void = () => {};
  const firstFill = new Promise<void>((done) => (prepainted = done));
  const fillAll = async () => {
    await thumbs.fill();
    if (pre.state !== 'skipped') pre.state = 'done';
    prepainted();
  };

  for (const c of choices) {
    const thumb = h('canvas.garden-thumb', { width: W, height: H, 'aria-hidden': 'true', 'data-still': 'waiting' });
    const mark = h('span.garden-mark-text');
    const ring = h('span.opening-ring', { 'aria-hidden': 'true', hidden: true });
    const tick = h('span.garden-tick', { 'aria-hidden': 'true', hidden: true });
    // someone else's garden has only its count to tell; yours keeps its words for screen readers
    const line = h(other ? 'span.garden-line.garden-blurb' : 'span.garden-line', other ? { id: blurbId(c.id) } : {}, other ? c.blurb : null);
    const button = h(
      'button.garden-card',
      {
        type: 'button',
        'data-scenery': c.id,
        'aria-pressed': 'false',
        'aria-describedby': other ? null : blurbId(c.id),
        onclick: () => choose(c.id),
      },
      thumb,
      h('span.garden-text', {}, h('span.garden-name', {}, c.name), line, h('span.garden-mark', {}, ring, tick, mark)),
    );
    cards.set(c.id, { button, thumb, line, ring, tick, mark });
    list.append(h('li', {}, button, other ? null : h('span.garden-blurb', { id: blurbId(c.id), hidden: true }, c.blurb)));
  }

  const offChange = thumbs.onChange((id) => {
    const card = cards.get(id);
    const img = thumbs.image(id);
    const g = card?.thumb.getContext('2d', PAINTED_ON);
    if (!card || !img || !g) return;
    g.clearRect(0, 0, W, H);
    g.drawImage(img, 0, 0, W, H);
    tearEdge(g, W, H, id);
    card.thumb.dataset.still = thumbs.source(id);
  });

  // the live take waits for the garden to settle; `pending` resolves when it is taken
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Promise<void> = Promise.resolve();
  let taken: (() => void) | null = null;
  let started = false;
  let near: IntersectionObserver | null = null;
  /** the other gardens' thumbnails are being filled in */
  let filling = false;
  let disposed = false;
  let tries = 0;
  let covered = false;
  /** a take waits for the page to go, or for a card to be seen */
  let held = false;
  const release = (ms?: number) => {
    if (!held) return;
    held = false;
    takeSoon(ms);
  };
  const takeSoon = (ms = SETTLE_MS) => {
    if (disposed) return;
    if (ms !== RETRY_MS) tries = 0;
    if (!taken) pending = new Promise<void>((done) => (taken = done));
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const take = () => {
        if (disposed) return;
        held = covered && inView.size === 0;
        if (held) return;
        if (thumbs.takeLive()) {
          taken?.();
          taken = null;
        } else if ((other || ctx.deps.drawOverview) && ++tries < MAX_TRIES) takeSoon(RETRY_MS);
        else {
          taken?.();
          taken = null;
        }
      };
      if (inView.has(viewedId())) void frameSlice().then(take);
      else idle(take);
    }, ms);
  };

  function choose(id: SceneryId): void {
    if (viewedId() === id) return;
    // the garden left keeps how it looks now (never mid-switch: drawOverview refuses then)
    thumbs.takeLive();
    if (!other) {
      controller.showScenery(id);
      return;
    }
    other.choose(id);
    refresh();
    takeSoon();
  }

  // a new garden on view, or its plants changed: take it again once it has settled
  let seen = store.get();
  const offStore = store.subscribe((next) => {
    const prev = seen;
    seen = next;
    if (!started || other) return;
    if (next.scenery !== prev.scenery || next.plants !== prev.plants) takeSoon();
    // a garden left before its live take: from its painting, like one never seen
    if (next.scenery !== prev.scenery && filling) idle(() => void fillAll());
  });

  function start(): void {
    if (started || disposed) return;
    started = true;
    takeSoon();
    // the others are painted and filled in once the cards are about to be seen, never on every visit (ADR 0339)
    if (typeof IntersectionObserver === 'undefined') {
      filling = true;
      return idle(() => void fillAll());
    }
    near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        near?.disconnect();
        near = null;
        filling = true;
        void fillAll();
      },
      { rootMargin: '400px 0px' },
    );
    near.observe(list);
  }

  async function settle(): Promise<void> {
    start();
    filling = true;
    for (let i = 0; i < 3; i++) {
      await pending;
      await fillAll();
      if (!taken) return;
    }
  }

  function refresh(): void {
    const viewed = viewedId();
    const state = store.get();
    for (const [id, c] of cards) {
      const on = id === viewed;
      c.button.setAttribute('aria-pressed', String(on));
      c.button.dataset.viewed = String(on);
      const pending = opening.pending?.id === id ? opening.pending.phase : null;
      const busy = pending === 'opening';
      if (busy) c.button.setAttribute('aria-busy', 'true');
      else c.button.removeAttribute('aria-busy');
      c.ring.hidden = !(busy && opening.shown);
      // until the wait is worth showing the card keeps its words, so a painted garden flashes nothing
      if (busy && !opening.shown) continue;
      const failed = pending !== null && !busy;
      c.tick.hidden = busy || failed || !on;
      c.button.dataset.state = busy ? 'opening' : failed ? 'failed' : on ? 'viewed' : 'closed';
      setText(c.mark, busy ? 'Opening…' : failed ? 'Try again' : on ? 'Open now' : 'Open');
      if (!other) setText(c.line, failed ? openingLine(pending, nameOf(id)) : gardenLine(state, id));
    }
  }

  // a card coming near shows what needs no painting at once, whatever the painting queue is at
  let watching: IntersectionObserver[] = [];
  if (typeof IntersectionObserver !== 'undefined') {
    const idOf = (e: IntersectionObserverEntry) => (e.target as HTMLElement).dataset.scenery as SceneryId;
    const onScreen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) inView.add(idOf(e));
        else inView.delete(idOf(e));
      }
      if (inView.size) release(0);
    });
    const nearby = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) void thumbs.show(idOf(e));
      },
      { rootMargin: '400px 0px' },
    );
    watching = [onScreen, nearby];
    for (const c of cards.values()) for (const o of watching) o.observe(c.button);
  }

  refresh();
  return {
    el: list,
    refresh,
    setOpening(pending, shown) {
      opening = { pending, shown };
      refresh();
    },
    start,
    setCovered(now) {
      covered = now;
      if (!now) release();
    },
    settle,
    prepaint: () => ({ ...pre }),
    async prepaintReady() {
      await Promise.race([firstFill, skipped.then((why) => (why ? undefined : firstFill))]);
      if (pre.state !== 'skipped') await fillAll();
    },
    thumbs: () => choices.map((c) => ({ id: c.id, source: thumbs.source(c.id) })),
    dispose() {
      disposed = true;
      prepainted();
      if (timer !== null) clearTimeout(timer);
      offChange();
      offStore();
      near?.disconnect();
      for (const o of watching) o.disconnect();
      taken?.();
    },
  };
}
