import { APP_NAME } from '../core/app-name';
import { PAINTED_ON } from '../paint/canvas';
import { watchGpu } from '../paint/gpu-loss';
import type { PlantViewDraw } from '../plants/view';
import { LINE_ICONS } from '../ui/icons';
import tokensCss from '../ui/theme/tokens.css?inline';
import cardCss from './card.css?inline';
import type { WidgetActionKind, WidgetView } from './view';

/**
 * The floating timer as DOM, mountable into any window: the Picture-in-Picture window, an iframe, a
 * test's document. Words, plan line and buttons are elements; only the plant is a canvas. Its growth
 * eases toward the target and a watering plays for `WATERING_MS` (presentation only, rAF time).
 */

/** The window's size to ask for (docs/research/ui-revamp.md §11). */
export const CARD_W = 280;
export const CARD_H = 150;

export const WATERING_MS = 2500;
/** Seconds for the displayed growth to close ~63 % of the gap to the target. */
const GROWTH_EASE_S = 0.6;
/** A window being resized asks for a new size every frame: the plant is repainted when it rests. */
const RESIZE_REST_MS = 150;

export type CardTone = 'day' | 'night';

/** Draws the plant into a canvas, or says when it can (`drawPlantView`). */
export type PlantRenderer = (
  canvas: HTMLCanvasElement,
  opts: { speciesId: string; seed: number; growth: number; watering: number | null },
) => PlantViewDraw;

export interface CardDeps {
  onAction(kind: WidgetActionKind): void;
  renderPlant?: PlantRenderer;
  reducedMotion?: boolean;
  /** stylesheet text for @font-face rules (copied from the opener) */
  fontCss?: string;
}

export interface CardHandle {
  readonly root: HTMLElement;
  update(view: WidgetView): void;
  /** Day or night colours, as the page has them. */
  setTone(tone: CardTone): void;
  /** Play the watering animation (no-op while it is already playing). */
  water(): void;
  /** Watering animation progress 0..1, null when not playing (tests/dev). */
  watering(): number | null;
  destroy(): void;
}

export const CARD_CSS = `${tokensCss}\n${cardCss}`;

/** The card's elements, empty; `fillCard` writes a view into them. */
export function buildCard(doc: Document) {
  const make = (tag: string, cls: string, attrs: Record<string, string> = {}, ...children: Element[]): HTMLElement => {
    const el = doc.createElement(tag);
    el.className = cls;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const head = make('p', 'ss-head');
  const time = make('p', 'ss-time', { role: 'timer' });
  const note = make('p', 'ss-note', { role: 'status' });
  const plan = make('div', 'ss-plan', { role: 'img' });
  const canvas = make('canvas', 'ss-art', { 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const actions = make('div', 'ss-actions');
  const root = make('main', 'ss-card', {}, make('div', 'ss-timer', {}, head, time, note, plan), make('div', 'ss-plant', {}, canvas), actions);
  return { root, head, time, note, plan, canvas, actions, make };
}
type CardParts = ReturnType<typeof buildCard>;

const setText = (el: Element, text: string): void => {
  if (el.textContent !== text) el.textContent = text;
};

/** Write a view into the card; an element is made again only when its own part of the view changed. */
export function fillCard(p: CardParts, view: WidgetView, prev: WidgetView | null): void {
  const { root, make } = p;
  root.dataset.mode = view.mode;
  root.setAttribute('aria-label', view.task || `${APP_NAME} timer`);
  if (!prev || prev.icon !== view.icon) {
    if (!view.icon) p.head.replaceChildren();
    else {
      if (!p.head.firstChild) p.head.append(make('span', 'ss-icon'), make('span', 'ss-state', { 'aria-live': 'polite' }), make('span', 'ss-task'));
      p.head.firstElementChild!.innerHTML = LINE_ICONS[view.icon];
    }
  }
  if (view.icon) {
    setText(p.head.children[1]!, view.word);
    setText(p.head.children[2]!, view.task);
  }
  setText(p.time, view.time);
  p.time.toggleAttribute('data-long', view.time.length > 5);
  setText(p.note, view.note);

  const shape = (v: WidgetView) => v.segments.map((s) => `${s.kind}${s.minutes}`).join();
  if (!prev || shape(prev) !== shape(view)) {
    p.plan.replaceChildren(
      ...view.segments.map((s) => {
        const seg = make('span', 'ss-seg', { 'data-kind': s.kind }, make('i', ''));
        seg.style.flex = `${s.minutes} 1 0`;
        return seg;
      }),
    );
  }
  if (view.planLabel) p.plan.setAttribute('aria-label', view.planLabel);
  p.plan.setAttribute('aria-hidden', String(!view.planLabel));
  view.segments.forEach((s, i) => {
    (p.plan.children[i]!.firstElementChild as HTMLElement).style.width = `${(s.filled * 100).toFixed(1)}%`;
  });

  const names = (v: WidgetView) => v.buttons.map((b) => `${b.kind}:${b.label}:${b.primary}`).join();
  if (!prev || names(prev) !== names(view)) {
    const hadFocus = p.actions.contains(p.actions.ownerDocument.activeElement);
    p.actions.replaceChildren(
      ...view.buttons.map((b) => {
        const el = make('button', '', { type: 'button', 'data-action': b.kind, ...(b.primary ? { 'data-primary': '' } : {}) });
        el.textContent = b.label;
        return el;
      }),
    );
    // Pause became Resume under someone's finger: the keyboard stays on it
    if (hadFocus) (p.actions.firstElementChild as HTMLElement | null)?.focus();
  }
}

export function mountCard(win: Window, deps: CardDeps): CardHandle {
  const doc = win.document;
  if (!doc.querySelector('meta[charset]')) {
    const meta = doc.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    doc.head.prepend(meta);
  }
  const style = doc.createElement('style');
  style.dataset.sprout = 'widget';
  style.textContent = `${deps.fontCss ?? ''}\n${CARD_CSS}`;
  doc.head.append(style);

  const parts = buildCard(doc);
  const { root, canvas, actions } = parts;
  doc.body.append(root);

  const ctx = canvas.getContext('2d', PAINTED_ON) as CanvasRenderingContext2D | null;
  const newLayer = (): HTMLCanvasElement => {
    const c = doc.createElement('canvas');
    c.getContext('2d', PAINTED_ON);
    return c;
  };
  let layer = newLayer();

  let view: WidgetView | null = null;
  let shownGrowth = deps.reducedMotion ? -1 : 0; // starts at 0 → the plant grows in on open
  let wateringStart: number | null = null;
  let wateringT: number | null = null;
  let frame = 0;
  let lastFrame = 0;
  let resizeRest = 0;
  let waiting = false;
  let destroyed = false;

  actions.addEventListener('click', (ev) => {
    const btn = (ev.target as Element | null)?.closest?.('button');
    const kind = btn?.getAttribute('data-action') as WidgetActionKind | null;
    if (kind) deps.onAction(kind);
  });

  const paint = (): void => {
    if (!view || !ctx) return;
    const pr = Math.min(2, win.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * pr);
    const h = Math.round(canvas.clientHeight * pr);
    if (!w || !h) return; // too small a window for the plant
    if (view.speciesId === null || !deps.renderPlant) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (layer.width !== w || layer.height !== h) {
      layer.width = w;
      layer.height = h;
    }
    const drawn = deps.renderPlant(layer, { speciesId: view.speciesId, seed: view.seed, growth: Math.max(0, shownGrowth), watering: wateringT });
    if (drawn.state === 'pending') {
      // still being painted in the worker: what the card shows stays until then
      if (waiting) return;
      waiting = true;
      void drawn.ready.then((ok) => {
        waiting = false;
        if (ok) schedule();
      });
      return;
    }
    canvas.width = w; // clears it too
    canvas.height = h;
    if (drawn.state === 'drawn') ctx.drawImage(layer, 0, 0);
  };

  /** One animation step; keeps scheduling itself while something is still moving. */
  const step = (now: number): void => {
    frame = 0;
    if (destroyed || !view) return;
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / 60;
    lastFrame = now;
    let moving = false;
    const target = view.growth;
    if (shownGrowth < 0 || deps.reducedMotion) shownGrowth = target;
    else if (Math.abs(target - shownGrowth) > 0.002) {
      shownGrowth += (target - shownGrowth) * (1 - Math.exp(-dt / GROWTH_EASE_S));
      moving = true;
    } else shownGrowth = target;
    if (wateringStart !== null) {
      wateringT = (now - wateringStart) / WATERING_MS;
      if (wateringT >= 1) {
        wateringStart = null;
        wateringT = null;
      } else moving = true;
    }
    paint();
    if (moving) schedule();
    else lastFrame = 0;
  };

  const schedule = (): void => {
    if (frame || destroyed) return;
    frame = win.requestAnimationFrame(step);
  };

  const onResize = () => {
    win.clearTimeout(resizeRest);
    resizeRest = win.setTimeout(schedule, RESIZE_REST_MS);
  };
  win.addEventListener('resize', onResize);
  // a canvas on screen is lost with the GPU, wherever it was painted; a finished card has no tick to draw it again
  const unwatch = watchGpu({
    canvas,
    redraw: () => {
      layer = newLayer();
      schedule();
    },
  });

  return {
    root,
    update(next) {
      if (destroyed) return;
      const prev = view;
      view = next;
      fillCard(parts, next, prev);
      const title = next.task || APP_NAME;
      if (doc.title !== title) doc.title = title;
      // a new plant (another session) starts from seed again
      if (prev && (prev.seed !== next.seed || prev.speciesId !== next.speciesId) && !deps.reducedMotion) shownGrowth = 0;
      schedule();
    },
    setTone(tone) {
      doc.documentElement.dataset.tone = tone;
      doc.documentElement.style.colorScheme = tone === 'night' ? 'dark' : 'light';
    },
    water() {
      if (destroyed || deps.reducedMotion || wateringStart !== null) return;
      wateringStart = win.performance.now();
      wateringT = 0;
      schedule();
    },
    watering: () => wateringT,
    destroy() {
      destroyed = true;
      if (frame) win.cancelAnimationFrame(frame);
      win.clearTimeout(resizeRest);
      win.removeEventListener('resize', onResize);
      unwatch();
      root.remove();
      style.remove();
    },
  };
}

/** Rewrite relative `url(...)`s in CSS text to absolute ones (fonts copied to another document). */
export function absolutizeCssUrls(css: string, base: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, quote: string, url: string) => {
    if (/^(data:|blob:|[a-z][a-z0-9+.-]*:\/\/)/i.test(url)) return match;
    try {
      return `url(${quote}${new URL(url, base).href}${quote})`;
    } catch {
      return match;
    }
  });
}

/**
 * Every @font-face rule of `doc`'s same-origin stylesheets, with URLs made absolute, so another
 * document (the PiP window starts empty) can use the app's web fonts.
 */
export function collectFontFaceCss(doc: Document): string {
  const out: string[] = [];
  for (const sheet of [...doc.styleSheets]) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet
    }
    const base = sheet.href ?? doc.baseURI;
    for (const rule of [...rules]) {
      if (rule.cssText.startsWith('@font-face')) out.push(absolutizeCssUrls(rule.cssText, base));
    }
  }
  return out.join('\n');
}
