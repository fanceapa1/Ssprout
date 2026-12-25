import type { CompatibleSlot } from '../core/placement';
import { coverZoom, minZoomOf, type CameraPose } from '../render/camera';
import type { Pt, Viewport } from '../render/viewport';
import type { Slot } from '../scene/geometry';
import { GARDEN_HABITAT_WORDS } from '../scenery/japanese-garden/flora';
import type { UIContext } from './context';
import { clear, h, setText } from './dom';
import { slotPlace } from './format';
import { createPlantPicture } from './previews';
import type { PlacementHighlight, PlantingDraft } from './types';

/**
 * Choosing a spot (docs/systems/ui.md › Choosing a spot): the draft's species' slots as markers over
 * the garden (`button[data-slot-id]`), circles for free ones and squares for taken ones, and a bar
 * with *Back* and *Begin*. `highlight` tells the renderer what is on offer.
 */
export interface Placement {
  readonly bar: HTMLElement;
  readonly layer: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** slot ids of the markers currently shown */
  markers(): string[];
  /** first occupied marker (tip anchor for the swap hint) */
  firstSwapMarker(): HTMLElement | null;
  highlight: {
    current(): PlacementHighlight;
    subscribe(fn: (h: PlacementHighlight) => void): () => void;
  };
  dispose(): void;
}

export interface PlacementActions {
  begin(): void;
  back(): void;
}

/** how far the garden is zoomed when some spots lie outside the whole view; from 1.25 a drag reaches all of it */
export const SPOT_ZOOM = 1.3;
/** half a marker's target, in CSS px */
const REACH = 22;

export interface BarBox {
  w: number;
  h: number;
  /** from the window's edge */
  margin: number;
}

/**
 * How the garden is shown for these spots: the bar goes where it covers the fewest, and the view
 * comes closer, so that it can be moved, when a spot is still covered or lies outside.
 */
export function spotFrame(base: Viewport, spots: readonly Pt[], bar: BarBox): { side: 'top' | 'bottom'; closer: boolean } {
  const at = spots.map((s) => base.worldToScreen(s));
  const seen = at.filter((p) => p.x >= 8 && p.y >= 8 && p.x <= base.cssW - 8 && p.y <= base.cssH - 8);
  const covered = (side: 'top' | 'bottom'): number =>
    seen.filter((p) => Math.abs(p.x - base.cssW / 2) < bar.w / 2 + REACH && (side === 'top' ? p.y : base.cssH - p.y) < bar.margin + bar.h + REACH).length;
  const [top, bottom] = [covered('top'), covered('bottom')];
  return { side: top < bottom ? 'top' : 'bottom', closer: seen.length < at.length || Math.min(top, bottom) > 0 };
}

/** how close a phone shows the spots at most, × the cover view, and the CSS px kept free around them */
const SPOTS = { closest: 1.3, side: 30, top: 76, bottom: 30 };

/** A phone's view of all these spots at once, above a sheet `covered` px high. */
export function spotsPose(base: Viewport, spots: readonly Pt[], covered: number): CameraPose {
  const xs = spots.map((s) => s.x);
  const ys = spots.map((s) => s.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = base.cssW - 2 * SPOTS.side;
  const h = base.cssH - SPOTS.top - SPOTS.bottom - covered;
  const fit = Math.min(w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0)) / base.scale;
  const zoom = Math.max(minZoomOf(base), Math.min(SPOTS.closest * coverZoom(base), fit));
  const middle = SPOTS.top + h / 2;
  return { zoom, x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (base.cssH / 2 - middle) / (base.scale * zoom) };
}

/** The spot a finger means where several targets overlap: the nearest on the screen. */
export function nearestSpot<T extends Pt>(view: Viewport, spots: readonly T[], at: Pt): T | undefined {
  const far = (s: Pt): number => Math.hypot(view.worldToScreen(s).x - at.x, view.worldToScreen(s).y - at.y);
  return [...spots].sort((a, b) => far(a) - far(b))[0];
}

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

const EMPTY: PlacementHighlight = { active: false, speciesId: null, slots: [], focused: null, selected: null };

export function createPlacement(ctx: UIContext, draft: PlantingDraft, actions: PlacementActions): Placement {
  const { controller, getSpecies } = ctx.deps;
  const words = () => ctx.deps.habitatWords?.() ?? GARDEN_HABITAT_WORDS;
  let open = false;
  let options: CompatibleSlot<Slot>[] = [];
  let focused: string | null = null;
  let lastViewport: unknown = null;
  let raf: number | null = null;
  /** the view was brought closer for the spots, and goes back with them */
  let closer = false;
  /** the window size the bar was placed for */
  let seated = '';
  const listeners = new Set<(h: PlacementHighlight) => void>();
  const buttons = new Map<string, HTMLButtonElement>();

  const picture = createPlantPicture(ctx.previews);
  const plant = h('strong.placement-plant');
  const prompt = h('span.placement-prompt');
  const back = h('button.btn.placement-back', { type: 'button', onclick: () => actions.back() }, 'Back');
  const begin = h('button.btn.btn-main.begin', { type: 'button', onclick: () => tryBegin() }, 'Begin');
  const bar = h(
    'div.ui.placement-bar',
    { role: 'region', 'aria-label': 'Choose a spot', 'data-ui': 'placement', hidden: true },
    picture.el,
    h('p.placement-text', { 'aria-live': 'polite' }, plant, prompt),
    back,
    begin,
  );
  const layer = h('div.ui.markers', { 'aria-label': 'Places to plant', role: 'group', hidden: true });

  const chosen = (): CompatibleSlot<Slot> | undefined => options.find((o) => o.slot.id === draft.slotId);
  function tryBegin(): void {
    if (chosen()) actions.begin();
  }

  const onKey = (e: KeyboardEvent) => {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      actions.back();
    }
  };

  function snapshot(): PlacementHighlight {
    if (!open) return EMPTY;
    return {
      active: true,
      speciesId: draft.speciesId,
      slots: options.map((o) => ({ id: o.slot.id, x: o.slot.x, y: o.slot.y, occupied: !!o.occupiedBy })),
      focused,
      selected: draft.slotId,
    };
  }

  function notify(): void {
    const snap = snapshot();
    for (const fn of [...listeners]) fn(snap);
    ctx.changed();
  }

  function occupantName(o: CompatibleSlot<Slot>): string {
    return (o.occupiedBy && getSpecies(o.occupiedBy.speciesId)?.name) || 'this plant';
  }

  function select(o: CompatibleSlot<Slot>): void {
    draft.slotId = o.slot.id;
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === o.slot.id));
    renderPrompt();
    uncover(buttons.get(o.slot.id));
    notify();
  }

  /** the last two spots pressed: a double press begins only where both meant the same one */
  let pressed: [string | undefined, string | undefined] = [undefined, undefined];

  /** the marker pressed, or a nearer one that lies under it; a key press means its own */
  function meant(o: CompatibleSlot<Slot>, e: MouseEvent): CompatibleSlot<Slot> {
    if (e.detail === 0) return o;
    const r = layer.getBoundingClientRect();
    const near = nearestSpot(ctx.deps.viewport(), options.map((x) => x.slot), { x: e.clientX - r.left, y: e.clientY - r.top });
    return options.find((x) => x.slot === near) ?? o;
  }

  function marker(o: CompatibleSlot<Slot>): HTMLButtonElement {
    const where = slotPlace(o.slot, words());
    const name = occupantName(o);
    const label = o.occupiedBy ? `Replace ${name}, ${where}` : `Plant here, ${where}`;
    return h(
      'button.marker',
      {
        type: 'button',
        'data-slot-id': o.slot.id,
        'data-habitat': o.slot.habitat,
        'data-occupied': o.occupiedBy ? 'true' : 'false',
        'aria-label': label,
        'aria-pressed': String(draft.slotId === o.slot.id),
        onclick: (e: MouseEvent) => {
          const m = meant(o, e);
          pressed = [pressed[1], m.slot.id];
          select(m);
        },
        ondblclick: (e: MouseEvent) => {
          if (pressed[0] !== pressed[1]) return;
          select(meant(o, e));
          actions.begin();
        },
        onfocus: () => setFocused(o.slot.id),
        onblur: () => setFocused(null),
        onpointerenter: () => setFocused(o.slot.id),
        onpointerleave: () => setFocused(null),
      },
      h('span.marker-dot', { 'aria-hidden': 'true' }),
    );
  }

  function setFocused(id: string | null): void {
    if (focused === id) return;
    focused = id;
    notify();
  }

  function position(): void {
    const vp = ctx.deps.viewport();
    lastViewport = vp;
    layer.style.setProperty('--spot', Math.min(1, Math.max(0.65, vp.scale / 0.5)).toFixed(2));
    for (const o of options) {
      const b = buttons.get(o.slot.id);
      if (!b) continue;
      const p = vp.worldToScreen(o.slot);
      b.hidden = !(p.x >= 8 && p.y >= 8 && p.x <= vp.cssW - 8 && p.y <= vp.cssH - 8);
      b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    }
  }

  /** follow the renderer's viewport (it is replaced on every resize) */
  function watch(): void {
    raf = null;
    if (!open) return;
    if (ctx.deps.viewport() !== lastViewport) {
      const { cssW, cssH } = lastViewport as Viewport;
      position();
      if (`${cssW}x${cssH}` !== seated) seat();
      notify();
    }
    raf = requestAnimationFrame(watch);
  }

  function renderPrompt(): void {
    const c = chosen();
    const name = draft.speciesId ? getSpecies(draft.speciesId)?.name : undefined;
    picture.show(draft.speciesId);
    setText(plant, name ?? 'Your plant');
    setText(begin, `Begin ${draft.goalMinutes} min`);
    if (c) begin.removeAttribute('aria-disabled');
    else begin.setAttribute('aria-disabled', 'true');
    if (options.length === 0) setText(prompt, 'There is no spot for it just now.');
    else if (!c) setText(prompt, 'Choose a spot');
    else if (c.occupiedBy) setText(prompt, `Replaces ${occupantName(c)}. It will be pressed and kept.`);
    else setText(prompt, `${sentence(slotPlace(c.slot, words()))} Pick another circle to move it.`);
  }

  const onPhone = (): boolean => ctx.deps.root.dataset.layout === 'phone';

  /** the bar's side in this window; whether a spot lies outside the whole view */
  function seat(): boolean {
    const base = ctx.deps.camera?.camera.base() ?? ctx.deps.viewport();
    seated = `${base.cssW}x${base.cssH}`;
    const fit = spotFrame(base, options.map((o) => o.slot), { w: bar.offsetWidth, h: bar.offsetHeight, margin: 24 });
    bar.dataset.at = onPhone() ? 'bottom' : fit.side;
    return fit.closer;
  }

  /** the bar grows with its words: off the spot just chosen, to the other side */
  function uncover(spot: HTMLElement | undefined): void {
    if (!spot || onPhone()) return;
    const a = bar.getBoundingClientRect();
    const b = spot.getBoundingClientRect();
    if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) bar.dataset.at = bar.dataset.at === 'top' ? 'bottom' : 'top';
  }

  /** every spot can be reached: a phone shows them all; else the bar covers none if it can, and a drag pans to the rest */
  function frame(): void {
    const outside = seat();
    const phone = onPhone();
    const camera = ctx.deps.camera?.camera;
    if (!camera || options.length === 0 || !(phone || outside)) return;
    const base = camera.base();
    const spots = options.map((o) => o.slot);
    closer = true;
    // the sheet lies over the painting's lower edge: what is under it can be pulled up
    const covered = phone ? bar.offsetHeight : 0;
    if (covered) camera.setInset({ bottom: covered });
    if (phone) return camera.glideTo(spotsPose(base, spots, covered), { reason: 'placement' });
    const free = options.filter((o) => !o.occupiedBy).map((o) => o.slot);
    const mid = { x: base.visible.x + base.visible.w / 2, y: base.visible.y + base.visible.h / 2 };
    const far = (s: Pt): number => Math.hypot(s.x - mid.x, s.y - mid.y);
    const to = chosen()?.slot ?? [...(free.length ? free : spots)].sort((a, b) => far(a) - far(b))[0]!;
    camera.glideTo({ zoom: SPOT_ZOOM, x: to.x, y: to.y }, { reason: 'placement' });
  }

  /** back to the whole garden, unless a session has taken the view to its plant */
  function unframe(): void {
    const camera = ctx.deps.camera?.camera;
    if (!closer || !camera) return;
    closer = false;
    const { reason } = camera.state();
    if (reason !== 'session' && reason !== 'switch') camera.overview({ reason: 'placement' });
    camera.setInset(null);
  }

  function build(): void {
    options = draft.speciesId ? controller.placementOptions(draft.speciesId) : [];
    if (!options.some((o) => o.slot.id === draft.slotId)) draft.slotId = null;
    clear(layer);
    buttons.clear();
    // keyboard order: back → front, left → right
    for (const o of [...options].sort((a, b) => a.slot.y - b.slot.y || a.slot.x - b.slot.x)) {
      const b = marker(o);
      buttons.set(o.slot.id, b);
      layer.appendChild(b);
    }
    renderPrompt();
    position();
  }

  return {
    bar,
    layer,
    open() {
      open = true;
      focused = null;
      build();
      bar.hidden = false;
      layer.hidden = false;
      ctx.deps.root.classList.add('is-placing');
      window.addEventListener('keydown', onKey);
      raf ??= requestAnimationFrame(watch);
      const first =
        layer.querySelector<HTMLButtonElement>('button.marker[aria-pressed="true"]:not([hidden])') ??
        layer.querySelector<HTMLButtonElement>('button.marker:not([hidden])');
      (first ?? back).focus({ preventScroll: true });
      // after the camera's own answer to `highlight`, the whole garden
      notify();
      frame();
    },
    close() {
      if (!open) return;
      open = false;
      bar.hidden = true;
      layer.hidden = true;
      clear(layer);
      buttons.clear();
      options = [];
      focused = null;
      ctx.deps.root.classList.remove('is-placing');
      window.removeEventListener('keydown', onKey);
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      notify();
      unframe();
    },
    isOpen: () => open,
    markers: () => [...buttons.keys()],
    firstSwapMarker: () => layer.querySelector<HTMLElement>('button.marker[data-occupied="true"]:not([hidden])'),
    highlight: {
      current: snapshot,
      subscribe(fn) {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    },
    dispose() {
      if (raf !== null) cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      listeners.clear();
    },
  };
}
