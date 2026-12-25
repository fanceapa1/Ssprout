import type { CompatibleSlot } from '../core/placement';
import { clampPose, composeView } from '../render/camera';
import type { Pt, Viewport } from '../render/viewport';
import type { Slot } from '../scene/geometry';
import { GARDEN_HABITAT_WORDS } from '../scenery/japanese-garden/flora';
import type { UIContext } from './context';
import { clear, h, setText } from './dom';
import { slotPlace } from './format';
import { bringPose, circlesAt, inView, nearestTo, SEEN, spotRoom, spotsPose, type Circle } from './placement-view';
import { createPlantPicture } from './previews';
import type { PlacementHighlight, PlantingDraft } from './types';

/**
 * Choosing a spot (docs/systems/ui.md › Choosing a spot): the draft's species' slots as markers over
 * the garden (`button[data-slot-id]`), and a bar with *Back* and *Begin*. For fingers, spots too close
 * to tell apart share one circle that brings them closer. `highlight` tells the renderer what is on offer.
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
/** a spot this near the painting's edge, in CSS px, can still be pressed with a mouse */
const SEEN_MOUSE = 6;
/** where the mark of a spot beyond the edge stands */
const EDGE = 9;
const EDGE_APART = 24;
/** CSS px between a chosen spot and the edge, and how far a point has to move for it */
const ROOM = 44;
const into = (v: number, size: number): number => Math.max(0, ROOM - v) - Math.max(0, v - (size - ROOM));
/** after a circle was opened or the view moved for a press, the second tap of a double tap picks nothing */
const OPENING_MS = 400;

/** Whether a spot lies outside the whole view: the garden is then shown closer, so that it can be moved. */
export const anyOutside = (base: Viewport, spots: readonly Pt[]): boolean =>
  spots.some((s) => !inView(base, s, SEEN_MOUSE));

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

type Option = CompatibleSlot<Slot>;

/** what stands on the painting: a spot, or several in one circle; `away`: beyond its edge */
interface Mark {
  at: Pt;
  world: Pt;
  options: Option[];
  away: boolean;
}

const EMPTY: PlacementHighlight = { active: false, speciesId: null, slots: [], focused: null, selected: null };

export function createPlacement(ctx: UIContext, draft: PlantingDraft, actions: PlacementActions): Placement {
  const { controller, getSpecies } = ctx.deps;
  const words = () => ctx.deps.habitatWords?.() ?? GARDEN_HABITAT_WORDS;
  let open = false;
  let options: Option[] = [];
  let focused: string | null = null;
  let lastViewport: Viewport | null = null;
  let raf: number | null = null;
  /** the view was brought closer for the spots, and goes back with them */
  let closer = false;
  let marks: Mark[] = [];
  let circles: Circle<Slot>[] = [];
  let circlesFor = NaN;
  const groups = new Map<string, HTMLButtonElement>();
  /** spots lie beyond the view the step opened on */
  let more = false;
  let opening = -Infinity;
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

  const chosen = (): Option | undefined => options.find((o) => o.slot.id === draft.slotId);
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

  function occupantName(o: Option): string {
    return (o.occupiedBy && getSpecies(o.occupiedBy.speciesId)?.name) || 'this plant';
  }

  function select(o: Option): void {
    draft.slotId = o.slot.id;
    for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(id === o.slot.id));
    renderPrompt();
    notify();
  }

  /** the last two spots pressed: a double press begins only where both meant the same one */
  let pressed: [string | undefined, string | undefined] = [undefined, undefined];

  /** the mark nearest the finger, whichever button took the press */
  function meant(e: MouseEvent): Mark | undefined {
    const r = layer.getBoundingClientRect();
    return nearestTo(marks, { x: e.clientX - r.left, y: e.clientY - r.top });
  }

  /** a spot is chosen, a circle of several opens, one beyond the edge comes in */
  function press(e: MouseEvent, own: Option[]): void {
    if (e.detail > 0 && e.timeStamp < opening + OPENING_MS) return;
    const m = e.detail > 0 ? meant(e) : undefined;
    const of = m?.options ?? own;
    const one = of.length === 1 ? of[0]! : null;
    pressed = [pressed[1], m?.away ? undefined : one?.slot.id];
    if (m?.away) return bring(m.world);
    if (one) {
      select(one);
      if (isAway(one)) bring(one.slot);
      else if (m) nudge(m.at, e);
      return;
    }
    opening = e.timeStamp;
    apart(of);
  }

  const isAway = (o: Option): boolean => buttons.get(o.slot.id)?.hasAttribute('data-away') ?? false;

  function bring(at: Pt): void {
    const camera = ctx.deps.camera?.camera;
    if (!camera) return;
    closer = true;
    camera.glideTo(bringPose(camera.base(), camera.state().target?.zoom ?? camera.pose().zoom, at), { reason: 'placement' });
  }

  /** a spot chosen with a finger at the painting's edge moves in, so that its circle and its plant are seen */
  function nudge(at: Pt, e: MouseEvent): void {
    const camera = ctx.deps.camera?.camera;
    if (!camera || !byTouch() || camera.state().gliding) return;
    const view = camera.view();
    const [dx, dy] = [into(at.x, view.cssW), into(at.y, view.cssH)];
    if (dx === 0 && dy === 0) return;
    const { zoom, x, y } = camera.pose();
    opening = e.timeStamp;
    closer = true;
    camera.glideTo({ zoom, x: x - dx / view.scale, y: y - dy / view.scale }, { reason: 'placement' });
  }

  /** closer, until these spots stand apart */
  function apart(of: Option[]): void {
    const camera = ctx.deps.camera?.camera;
    if (!camera) return;
    closer = true;
    camera.glideTo(spotsPose(camera.base(), of.map((o) => o.slot), { apart: true }), { reason: 'placement' });
    position();
    focusOn(of[0]!);
  }

  /** without bringing it in: the view is on its way there */
  function focusOn(o: Option): void {
    still = true;
    const b = buttons.get(o.slot.id);
    const group = [...groups.entries()].find(([ids]) => ids.split(' ').includes(o.slot.id))?.[1];
    (b?.hidden ? group : b)?.focus({ preventScroll: true });
    still = false;
  }
  let still = false;

  function marker(o: Option): HTMLButtonElement {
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
        onclick: (e: MouseEvent) => press(e, [o]),
        ondblclick: () => {
          if (pressed[1] !== undefined && pressed[0] === pressed[1]) actions.begin();
        },
        onfocus: () => {
          setFocused(o.slot.id);
          if (!still && isAway(o)) bring(o.slot);
        },
        onblur: () => setFocused(null),
        onpointerenter: () => setFocused(o.slot.id),
        onpointerleave: () => setFocused(null),
      },
      h('span.marker-dot', { 'aria-hidden': 'true' }),
    );
  }

  /** one circle for spots too close to tell apart: it says how many, and opens */
  function groupMarker(c: Circle<Slot>, of: Option[]): HTMLButtonElement {
    const free = of.filter((o) => !o.occupiedBy).length;
    const what = free === of.length ? `${free} spots` : free === 0 ? `${of.length} taken spots` : `${of.length} spots, ${free} free`;
    return h(
      'button.marker.marker-group',
      {
        type: 'button',
        'data-spots': c.of.map((s) => s.id).join(' '),
        'data-taken': String(free === 0),
        'aria-label': `${what} close together, ${slotPlace(of[0]!.slot, words())}. Show them closer`,
        onclick: (e: MouseEvent) => press(e, of),
        onfocus: () => {
          const m = marks.find((x) => x.options === of);
          if (!still && m?.away) bring(m.world);
        },
      },
      h('span.marker-dot', { 'aria-hidden': 'true' }, String(of.length)),
    );
  }

  const optionsOf = new Map<string, Option[]>();

  /** which spots share a circle follows how close the view is, or is about to be */
  function regroup(vp: Viewport): void {
    const camera = ctx.deps.camera?.camera;
    const base = camera?.base() ?? vp;
    const zoom = camera ? (camera.state().target?.zoom ?? camera.pose().zoom) : 1;
    const scale = base.scale * zoom;
    if (Math.abs(scale - circlesFor) < 1e-9) return;
    circlesFor = scale;
    const slots = options.map((o) => o.slot);
    circles = byTouch() ? circlesAt(base, slots, scale) : slots.map((s) => ({ x: s.x, y: s.y, of: [s] }));
    const shared = new Map(circles.filter((c) => c.of.length > 1).map((c) => [c.of.map((s) => s.id).join(' '), c]));
    for (const [ids, el] of [...groups]) {
      if (shared.has(ids)) continue;
      el.remove();
      groups.delete(ids);
    }
    optionsOf.clear();
    for (const c of circles) {
      const ids = c.of.map((s) => s.id).join(' ');
      const of = c.of.map((s) => options.find((o) => o.slot === s)!);
      optionsOf.set(ids, of);
      if (c.of.length < 2 || groups.has(ids)) continue;
      const el = groupMarker(c, of);
      groups.set(ids, el);
      layer.insertBefore(el, buttons.get(c.of[0]!.id) ?? null);
    }
  }

  function setFocused(id: string | null): void {
    if (focused === id) return;
    focused = id;
    notify();
  }

  function position(): void {
    const vp = ctx.deps.viewport();
    lastViewport = vp;
    const touch = byTouch();
    regroup(vp);
    const seen = touch ? SEEN : SEEN_MOUSE;
    const inside = (v: number, size: number): number => Math.min(size - EDGE, Math.max(EDGE, v));
    marks = [];
    const shown = new Set<HTMLElement>();
    // the circles in view first: a mark at the edge gives way to them
    for (const c of [...circles].sort((a, b) => Number(!inView(vp, a, seen)) - Number(!inView(vp, b, seen)))) {
      const ids = c.of.map((s) => s.id).join(' ');
      const el = groups.get(ids) ?? buttons.get(ids);
      if (!el) continue;
      const p = vp.worldToScreen(c);
      const away = !inView(vp, c, seen);
      // with a mouse a drag or the wheel brings the rest in, and Tab, which reaches them unseen; a finger sees where they are
      const unseen = away && !touch;
      el.hidden = false;
      shown.add(el);
      el.toggleAttribute('data-unseen', unseen);
      el.toggleAttribute('data-away', away);
      const at = away ? { x: inside(p.x, vp.cssW), y: inside(p.y, vp.cssH) } : p;
      el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      if (groups.has(ids)) el.toggleAttribute('data-chosen', c.of.some((s) => s.id === draft.slotId));
      // of marks that would lie on each other at the edge, one is seen and pressed
      const under = away && marks.some((m) => Math.hypot(m.at.x - at.x, m.at.y - at.y) < EDGE_APART);
      el.toggleAttribute('data-under', under);
      if (!unseen && !under) marks.push({ at, world: { x: c.x, y: c.y }, options: optionsOf.get(ids)!, away });
    }
    // only those in a circle: one hidden and shown again, even at once, would lose the focus
    for (const b of buttons.values()) if (!shown.has(b)) b.hidden = true;
  }

  /** follow the renderer's viewport (it is replaced on every resize) */
  function watch(): void {
    raf = null;
    if (!open) return;
    const vp = ctx.deps.viewport();
    if (vp !== lastViewport) {
      const turned = lastViewport !== null && (vp.cssW !== lastViewport.cssW || vp.cssH !== lastViewport.cssH);
      if (turned && byTouch()) frame();
      position();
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
    else if (!c) setText(prompt, more ? 'Choose a spot.\nDrag the garden for more.' : 'Choose a spot');
    else if (c.occupiedBy) setText(prompt, `Replaces ${occupantName(c)}.\nIt will be pressed and kept.`);
    else setText(prompt, `${sentence(slotPlace(c.slot, words()))}\nPick another circle to move it.`);
  }

  /** a phone, or another screen that is used with a finger */
  const byTouch = (): boolean => ctx.deps.root.dataset.layout !== 'desk' || globalThis.matchMedia?.('(pointer: coarse)').matches === true;

  /** every spot can be reached: a drag pans to those beyond the edge */
  function frame(): void {
    const camera = ctx.deps.camera?.camera;
    if (!camera || options.length === 0) return;
    const base = camera.base();
    const spots = options.map((o) => o.slot);
    if (byTouch()) {
      closer = true;
      const room = spotRoom(base);
      camera.setInset(room);
      const pose = spotsPose(base, spots, { free: options.filter((o) => !o.occupiedBy).map((o) => o.slot), keep: chosen()?.slot });
      const view = composeView(base, clampPose(base, pose, undefined, room));
      more = spots.some((s) => !inView(view, s, SEEN));
      camera.glideTo(pose, { reason: 'placement' });
      return;
    }
    more = false;
    if (!anyOutside(base, spots)) return;
    closer = true;
    const free = options.filter((o) => !o.occupiedBy).map((o) => o.slot);
    const mid = { x: base.visible.x + base.visible.w / 2, y: base.visible.y + base.visible.h / 2 };
    const far = (s: Pt): number => Math.hypot(s.x - mid.x, s.y - mid.y);
    const to = chosen()?.slot ?? [...(free.length ? free : spots)].sort((a, b) => far(a) - far(b))[0]!;
    const pose = { zoom: SPOT_ZOOM, x: to.x, y: to.y };
    const view = composeView(base, clampPose(base, pose));
    more = spots.some((s) => !inView(view, s, SEEN_MOUSE));
    camera.glideTo(pose, { reason: 'placement' });
  }

  /** the keyboard starts at the chosen spot, or at the first one of the view the step opens on */
  function firstSpot(): Option | undefined {
    if (chosen()) return chosen();
    const camera = ctx.deps.camera?.camera;
    const to = camera && (camera.state().target ?? camera.pose());
    const view = to ? composeView(camera.base(), to) : ctx.deps.viewport();
    const order = [...options].sort((a, b) => a.slot.y - b.slot.y || a.slot.x - b.slot.x);
    return order.find((o) => inView(view, o.slot, SEEN)) ?? order[0];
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
    groups.clear();
    circlesFor = NaN;
    opening = -Infinity;
    pressed = [undefined, undefined];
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
      // after the camera's own answer to `highlight`, the whole garden
      notify();
      frame();
      position();
      renderPrompt();
      const first = firstSpot();
      if (first) focusOn(first);
      else back.focus({ preventScroll: true });
    },
    close() {
      if (!open) return;
      open = false;
      bar.hidden = true;
      layer.hidden = true;
      clear(layer);
      buttons.clear();
      groups.clear();
      marks = [];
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
    firstSwapMarker: () => layer.querySelector<HTMLElement>('button.marker[data-occupied="true"]:not([hidden], [data-away])'),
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
