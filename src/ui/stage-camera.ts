import { inProgressSessions } from '../core/state';
import { coverZoom, FULL_REACH_ZOOM, zoomAbout, type CameraReason } from '../render/camera';
import type { Pt, Rect } from '../render/viewport';
import { plantWorldBounds } from '../plants/bounds';
import { viewedState, type UIContext } from './context';
import { fragment, h, setText } from './dom';
import { createFlick } from './flick';
import { focusFrame } from './focus-frame';
import { ICONS } from './icons';
import type { CardPlacement, PlantCard } from './plant-card';
import type { PlantLabels } from './plant-labels';
import type { TimerState } from './session/timer-view';
import type { LayoutMode } from './shell/layout';
import type { Stage } from './stage';
import type { Box } from './tip-place';
import type { CameraIntegration, PlacementHighlight, PlantHitInfo } from './types';

/**
 * The camera on the stage (SPEC §12a, ADRs 0005, 0162–0164, 0168): what the gardener does to look
 * closer, and when the garden looks closer by itself.
 * - The wheel and the trackpad pinch zoom about the pointer. Double-click zooms in (at the closest
 *   view: back to the whole garden). The mouse drags while zoomed in.
 * - Fingers: docs/systems/camera.md › Fingers (render/hand.ts, ADR 0444).
 * - − / + (with a mouse) and "Whole garden" (while zoomed in), and +, −, 0 and the arrow keys when
 *   the garden (the canvas, a tab stop) has focus; Enter opens the card of the plant nearest the
 *   middle of the view.
 * - Click or tap a plant: the camera glides onto it and its card opens (plant-card.ts). A click
 *   on bare garden, a click elsewhere on the page or Esc closes it. The cursor shows a hand over
 *   plants and a grab hand while zoomed.
 * - A session starting, or a switch, frames its growing plant in the middle of what the timer leaves
 *   free (focus-frame.ts); a break shows the whole garden and the next block returns; entering
 *   placement shows the whole garden (ADR 0168). Once the person has moved the view, only the next
 *   start or switch moves it again (docs/systems/camera.md).
 */
export interface StageCamera {
  readonly controls: HTMLElement;
  /** open a plant's card (and glide onto it), as a click would; false when the plant is unknown */
  openCard(id: string): boolean;
  /** the timer's state, on every tick and refresh: the view follows it */
  follow(state: TimerState): void;
  /** dev/tests: follow the sessions (default on) */
  setAutoFocus(on: boolean): void;
  state(): { touchAction: string; cursor: string; autoFocus: boolean };
  dispose(): void;
}

export interface StageCameraDeps {
  stage: Stage;
  integration: CameraIntegration;
  card: PlantCard;
  labels: PlantLabels;
  placement: { subscribe(fn: (h: PlacementHighlight) => void): () => void };
  /** the timer block with its buttons shown, in window px (empty while it is not on screen) */
  timer(): { x: number; y: number; width: number; height: number };
}

/** One wheel notch of ctrl/⌘ + wheel ≈ ×1.35; a trackpad pinch sends many small deltas. */
const WHEEL_K = 0.005;
const WHEEL_MAX_DELTA = 60;
/** + / − and the keys */
const STEP = 1.6;
/** a click or tap may wander this far (CSS px) before it is a drag */
const DRAG_SLOP = 6;
const DOUBLE_TAP_MS = 320;
/** CSS px of slack around a plant's painted pixels for clicks and the cursor */
const HIT_SLACK = 6;
/** half of a plant's target for a finger, in CSS px, at any zoom */
const FINGER = 20;
/** a double tap goes this close, × the cover view, unless the view is already this much closer than at rest */
const DOUBLE_TAP_ZOOM = 1.5;
const CLOSER = 1.3;
/** a double tap that is held: CSS px of thumb travel for a factor of e */
const THUMB = 130;

/** where the timer block stands when it cannot be measured: its usual size, by layout */
function usualTimer(mode: LayoutMode, w: number, h: number): Rect {
  if (mode === 'phone') return { x: 20, y: h - 240, w: w - 40, h: 110 };
  if (mode === 'rail') return { x: 28, y: h - 142, w: 260, h: 120 };
  return { x: 40, y: h - 210, w: 340, h: 174 };
}

interface Pointer {
  id: number;
  type: string;
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  moved: boolean;
  /** the second tap of a double tap: held and moved, it zooms about this point */
  thumb: boolean;
}

/** a plant's world box from the state (finished or in progress) */
export function plantBox(ctx: UIContext, id: string): Rect | null {
  const state = viewedState(ctx);
  const p = state.plants.find((x) => x.id === id) ?? inProgressSessions(state).find((x) => x.id === id && !x.unplaced);
  const def = p ? ctx.deps.getSpecies(p.speciesId) : undefined;
  const slot = p && p.sceneryId === state.scenery ? ctx.deps.slots().find((s) => s.id === p.slotId) : undefined;
  return def && slot ? plantWorldBounds(def, slot) : null;
}

/** where the plant growing in focus stands in the window: tips and messages keep clear of it */
export function growingBox(ctx: UIContext): Box | null {
  const id = ctx.guest ? undefined : ctx.deps.store.get().session?.id;
  const box = id && ctx.deps.camera ? plantBox(ctx, id) : null;
  if (!box) return null;
  const view = ctx.deps.camera!.camera.view();
  const at = view.worldToScreen(box);
  return { left: at.x, top: at.y, right: at.x + box.w * view.scale, bottom: at.y + box.h * view.scale };
}

export function createStageCamera(ctx: UIContext, deps: StageCameraDeps): StageCamera {
  const { stage, integration, card, labels } = deps;
  const { camera } = integration;
  const canvas = stage.canvas;
  let autoFocus = true;
  /** the person has moved the view during this session: it stays where they put it */
  let moved = false;
  /** what the view last followed: the plant or the garden, of which session, in which garden */
  let followed = '';
  /** the view may still reach past the painting for a frame it is leaving */
  let spare = false;
  let placing = false;
  let resting = true;
  let cursor = '';
  let lastTap: { t: number; x: number; y: number } | null = null;
  /** a tap beside a small plant waits: it may be the first of a double tap on the ground */
  let waiting: ReturnType<typeof setTimeout> | null = null;
  const flick = createFlick();
  let lastPointerType = 'mouse';
  const pointers = new Map<number, Pointer>();
  let pinch: { d: number; c: Pt } | null = null;
  const offs: Array<() => void> = [];

  // ── controls ───────────────────────────────────────────────────────────────────────────────
  const step = (label: string, zoom: 'in' | 'out', k: number, icon: string) =>
    h('button.btn.btn-bare.btn-icon', { type: 'button', 'aria-label': label, 'data-zoom': zoom, onclick: () => stepZoom(k) }, fragment(icon));
  const zoomIn = step('Zoom in', 'in', STEP, ICONS.zoomIn);
  const zoomOut = step('Zoom out', 'out', 1 / STEP, ICONS.zoomOut);
  const wholeName = h('span', {}, 'Whole garden');
  const whole = h(
    'button.btn.bar.zoom-all',
    { type: 'button', 'data-zoom': 'whole', onclick: () => wholeGarden() },
    fragment(ICONS.wholeGarden),
    wholeName,
  );
  const controls = h('div.ui.zoom', { role: 'group', 'aria-label': 'Garden view', 'data-ui': 'zoom' }, whole, h('div.bar.zoom-steps', {}, zoomOut, zoomIn));

  const view = () => camera.view();
  const toStage = (clientX: number, clientY: number): Pt => {
    const r = canvas?.getBoundingClientRect();
    return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) };
  };
  const slack = () => HIT_SLACK / view().scale;
  const hitAt = (p: Pt): PlantHitInfo | null => integration.hitTest(view().screenToWorld(p), slack());
  const inGarden = () => ctx.mode() === 'garden' && ctx.openDialogs().length === 0;

  function render(): void {
    const s = camera.state();
    const zoomed = !s.overview;
    zoomOut.disabled = s.pose.zoom <= s.minZoom + 1e-3;
    // where the garden rests closer than the whole of it, the button goes back to that view
    setText(wholeName, s.minZoom < 1 ? 'Usual view' : 'Whole garden');
    zoomIn.disabled = s.pose.zoom >= s.maxZoom - 1e-3;
    whole.hidden = !zoomed;
    ctx.deps.root.classList.toggle('is-zoomed', zoomed);
    controls.dataset.zoom = s.pose.zoom.toFixed(2);
    if (s.moving) labels.hide();
    if (s.reason === 'user' || s.reason === 'dev') moved = true;
    // what stands on the garden keeps clear of the plant: tips are placed again once the view rests
    if (resting === s.moving) {
      resting = !s.moving;
      if (resting) ctx.changed();
    }
    if (spare && !s.moving) {
      spare = false;
      camera.setInset(null);
    }
  }

  function setCursor(c: string): void {
    if (c === cursor || !canvas) return;
    cursor = c;
    canvas.style.cursor = c;
  }

  // ── moving the camera ──────────────────────────────────────────────────────────────────────
  function stepZoom(k: number): void {
    const z = camera.state().target?.zoom ?? camera.pose().zoom;
    if (k < 1 && z / k <= 1.0001) return wholeGarden();
    camera.zoomTo(z * k, undefined, { reason: 'user' });
  }

  // ── setting the growing plant apart ────────────────────────────────────────────────────────
  let apart: string | null = null;
  let timerState: TimerState = 'idle';
  /** in focus every other plant steps back, unless the person is looking at one or choosing a spot */
  function emphasize(): void {
    const s = ctx.deps.store.get();
    const looking = card.isOpen() || placing || ctx.guest !== null || integration.follows?.() === false || !autoFocus;
    const growing = timerState === 'focus' || (timerState === 'ending' && apart === s.session?.id);
    const next = growing && !looking && s.session?.sceneryId === s.scenery ? s.session.id : null;
    if (next === apart) return;
    apart = next;
    integration.emphasize?.(next);
  }

  function wholeGarden(): void {
    moved = true;
    card.close({ restoreFocus: false });
    camera.overview({ reason: 'overview' });
  }

  function focusBox(box: PlantHitInfo['box'], reason: CameraReason, inset = {}): void {
    camera.focusRect(box, { reason, inset });
  }

  function placementFor(box: PlantHitInfo['box']): CardPlacement {
    const base = camera.base();
    const mode = ctx.layout.mode();
    if (mode === 'phone') return 'docked';
    // on its side a phone has the timer on the left, at the card's height
    if (mode === 'rail') return 'right';
    const cx = box.x + box.w / 2;
    return cx < base.visible.x + base.visible.w / 2 ? 'right' : 'left';
  }

  function openCardFor(hit: Pick<PlantHitInfo, 'id' | 'box'>, focusCard: boolean): boolean {
    const where = placementFor(hit.box);
    if (!card.open(hit.id, where)) return false;
    labels.hide();
    const inset = card.inset();
    spare = false;
    camera.setInset(inset);
    focusBox(hit.box, 'plant', inset);
    if (focusCard) card.focus(canvas);
    emphasize();
    return true;
  }

  const boxOf = (id: string) => plantBox(ctx, id);

  function timerRect(): Rect {
    const { cssW, cssH } = camera.base();
    const t = deps.timer();
    if (!(t.width > 0)) return usualTimer(ctx.layout.mode(), cssW, cssH);
    const at = toStage(t.x, t.y);
    return { x: at.x, y: at.y, w: t.width, h: t.height };
  }

  /** the growing plant in the middle of what the timer leaves free */
  function framePlant(box: Rect, reason: CameraReason): void {
    const { cssW, cssH } = camera.base();
    const frame = focusFrame({ w: cssW, h: cssH }, ctx.layout.mode(), timerRect(), box);
    spare = !frame.inset;
    if (frame.inset) camera.setInset(frame.inset);
    camera.focusRect(box, { reason, ...frame });
  }

  /** a window of another size is another view: a phone turned on its side frames its plant again */
  const followKey = (want: 'plant' | 'garden') => {
    const { session, scenery } = ctx.deps.store.get();
    const { cssW, cssH } = camera.base();
    return [want, session?.id, scenery, cssW, cssH].join('|');
  };

  /** a start or a switch: always to its plant */
  function focusSession(id: string, reason: CameraReason): void {
    if (!autoFocus || integration.follows?.() === false) return;
    moved = false;
    const box = boxOf(id);
    if (!box) return;
    followed = followKey('plant');
    if (card.isOpen() && card.current()?.id !== id) card.close({ restoreFocus: false });
    if (card.isOpen()) focusBox(box, reason, card.inset());
    else framePlant(box, reason);
  }

  /** close on the plant in focus, the whole garden in a break and when nothing runs; else as it is */
  function follow(state: TimerState): void {
    timerState = state;
    emphasize();
    if (integration.follows?.() === false) {
      followed = '';
      return;
    }
    if (ctx.mode() !== 'garden' || placing || card.isOpen() || state === 'paused' || state === 'still' || state === 'ending' || state === 'done') return;
    const id = ctx.deps.store.get().session?.id;
    const box = state === 'focus' && id ? boxOf(id) : null;
    const key = followKey(box ? 'plant' : 'garden');
    if (key === followed) return;
    followed = key;
    if (!autoFocus || moved) return;
    if (box) return framePlant(box, 'session');
    if (camera.isOverview() && !camera.state().gliding) return;
    spare = true;
    camera.overview({ reason: 'session' });
  }

  // ── gestures ───────────────────────────────────────────────────────────────────────────────
  offs.push(
    stage.onZoomGesture((e) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const d = Math.max(-WHEEL_MAX_DELTA, Math.min(WHEEL_MAX_DELTA, e.deltaY * unit));
      camera.zoomBy(Math.exp(-d * WHEEL_K), toStage(e.clientX, e.clientY));
    }),
  );

  const stopWaiting = (): void => {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
  };

  /** a tap here now would be the second of a double tap */
  const isSecond = (p: Pt): boolean => lastTap !== null && performance.now() - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30;

  function tap(p: Pt, type: string, second = false): void {
    if (!inGarden()) return;
    const hit = hitAt(p);
    if (type !== 'touch') return press(hit);
    if (second) {
      lastTap = null;
      return fingerDouble(p);
    }
    lastTap = { t: performance.now(), x: p.x, y: p.y };
    const beside = hit ? null : plantUnder(p);
    if (!beside) return press(hit);
    waiting = setTimeout(() => {
      waiting = null;
      if (inGarden()) press(beside);
    }, DOUBLE_TAP_MS);
  }

  function press(hit: PlantHitInfo | null): void {
    if (hit) {
      if (card.current()?.id !== hit.id) openCardFor(hit, false);
      return;
    }
    if (card.isOpen()) card.close({ restoreFocus: false });
  }

  /** a finger's double tap: closer at the point, or back to the resting view */
  function fingerDouble(p: Pt): void {
    if (hitAt(p)) return; // the first tap already went to the plant
    if (camera.pose().zoom > CLOSER) return wholeGarden();
    const base = camera.base();
    const zoom = Math.max(2, DOUBLE_TAP_ZOOM * coverZoom(base));
    camera.glideTo(zoomAbout(base, camera.pose(), zoom, p, camera.maxZoom), { reason: 'user' });
  }

  /** the nearest plant whose target for a finger holds this point, however small it is drawn */
  function plantUnder(p: Pt): PlantHitInfo | null {
    const v = view();
    const state = viewedState(ctx);
    let best: PlantHitInfo | null = null;
    let least = 1;
    const consider = (x: { id: string; speciesId: string; slotId: string }, kind: PlantHitInfo['kind']): void => {
      const box = boxOf(x.id);
      if (!box) return;
      const high = kind === 'growing' ? FINGER : Math.max(FINGER, box.h * v.scale * 0.4);
      const c = v.worldToScreen({ x: box.x + box.w / 2, y: box.y + box.h * (kind === 'growing' ? 0.9 : 0.6) });
      const d = Math.max(Math.abs(p.x - c.x) / FINGER, Math.abs(p.y - c.y) / high);
      if (d > least) return;
      least = d;
      best = { id: x.id, kind, speciesId: x.speciesId, slotId: x.slotId, box };
    };
    for (const x of state.plants) consider(x, 'finished');
    for (const x of inProgressSessions(state)) if (!x.unplaced) consider(x, 'growing');
    return best;
  }

  function doubleAt(p: Pt): void {
    if (hitAt(p)) return; // the first click already went to the plant
    const s = camera.state();
    if (s.pose.zoom >= s.maxZoom - 0.05) return wholeGarden();
    camera.zoomTo(s.pose.zoom * 2, p, { reason: 'user' });
  }

  const onDown = (e: PointerEvent) => {
    if (!canvas || (e.pointerType === 'mouse' && e.button !== 0)) return;
    lastPointerType = e.pointerType;
    const p = toStage(e.clientX, e.clientY);
    // a finger stops a view that runs on, and that is all this touch does until it moves
    const caught = e.pointerType !== 'mouse' && camera.coasting();
    const thumb = e.pointerType === 'touch' && pointers.size === 0 && !caught && !e.defaultPrevented && inGarden() && isSecond(p);
    stopWaiting();
    pointers.set(e.pointerId, { id: e.pointerId, type: e.pointerType, x: p.x, y: p.y, x0: p.x, y0: p.y, t0: performance.now(), moved: e.defaultPrevented || caught, thumb });
    flick.reset();
    if (caught) camera.grab();
    if (pointers.size >= 2) {
      for (const q of pointers.values()) {
        q.moved = true;
        q.thumb = false;
        safeCapture(q.id);
      }
      takePinch();
    }
  };

  /** the number of fingers changed: go on from where they are now, without a jump */
  function takePinch(): void {
    const [a, b] = [...pointers.values()];
    pinch = a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } } : null;
    flick.reset();
    camera.grab();
  }

  /** a drag that begins on a spot's circle moves the garden too; a press there is still the circle's */
  const onMarkerDown = (e: PointerEvent) => {
    if (e.target instanceof Element && e.target.closest('.marker')) onDown(e);
  };

  /** the browser must not read a drag as a scroll: its fling would swallow the next tap */
  const onTouchMove = (e: TouchEvent) => {
    if (e.cancelable && [...pointers.values()].some((q) => q.moved)) e.preventDefault();
  };

  const safeCapture = (id: number) => {
    try {
      canvas?.setPointerCapture(id);
    } catch {
      /* the pointer is gone */
    }
  };

  const onMove = (e: PointerEvent) => {
    const q = pointers.get(e.pointerId);
    const p = toStage(e.clientX, e.clientY);
    if (!q) {
      // hover: a hand over plants, a grab hand while zoomed
      if (e.pointerType === 'mouse' && e.buttons === 0 && e.target === canvas) {
        setCursor(inGarden() && hitAt(p) ? 'pointer' : camera.canPan() ? 'grab' : '');
      }
      return;
    }
    const from = { x: q.x, y: q.y };
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    q.x = p.x;
    q.y = p.y;
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [Pointer, Pointer];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      camera.drag(pinch.c, c, pinch.d > 0 && d > 0 ? d / pinch.d : 1);
      pinch = { d, c };
      return;
    }
    if (q.type !== 'mouse') {
      if (!q.moved && Math.hypot(p.x - q.x0, p.y - q.y0) > DRAG_SLOP) {
        q.moved = true;
        lastTap = null;
        safeCapture(q.id);
        camera.grab();
      }
      if (!q.moved) return;
      e.preventDefault();
      if (q.thumb) return camera.drag({ x: q.x0, y: q.y0 }, { x: q.x0, y: q.y0 }, Math.exp(dy / THUMB));
      flick.add(e.timeStamp, p);
      camera.drag(from, p);
      return;
    }
    if (!q.moved && Math.hypot(p.x - q.x0, p.y - q.y0) > DRAG_SLOP) {
      q.moved = true;
      if (camera.canPan()) {
        safeCapture(q.id);
        camera.interrupt();
        setCursor('grabbing');
      }
    }
    // at a view that shows everything there is nowhere to go
    if (q.moved && camera.canPan()) {
      e.preventDefault();
      camera.panBy(dx, dy);
    }
  };

  const onUp = (e: PointerEvent) => {
    const q = pointers.get(e.pointerId);
    if (!q) return;
    pointers.delete(e.pointerId);
    if (pointers.size > 0) return takePinch();
    pinch = null;
    if (q.moved) {
      if (q.type === 'mouse') setCursor(camera.canPan() ? 'grab' : '');
      else camera.release(q.thumb ? undefined : flick.speed(e.timeStamp));
      return;
    }
    if (performance.now() - q.t0 < 700) tap({ x: q.x, y: q.y }, q.type, q.thumb);
  };

  const onCancel = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0) return takePinch();
    pinch = null;
    if (e.pointerType !== 'mouse') camera.release();
  };

  const onDblClick = (e: MouseEvent) => {
    // touch double taps are recognised above (the browser may also send a dblclick)
    if (lastPointerType === 'touch' || !inGarden()) return;
    e.preventDefault();
    doubleAt(toStage(e.clientX, e.clientY));
  };

  const PAN_KEY = 90;
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    let used = true;
    if (k === '+' || k === '=') stepZoom(STEP);
    else if (k === '-' || k === '_') stepZoom(1 / STEP);
    else if (k === '0') wholeGarden();
    else if (k === 'ArrowLeft' && camera.canPan()) camera.panBy(PAN_KEY, 0);
    else if (k === 'ArrowRight' && camera.canPan()) camera.panBy(-PAN_KEY, 0);
    else if (k === 'ArrowUp' && camera.canPan()) camera.panBy(0, PAN_KEY);
    else if (k === 'ArrowDown' && camera.canPan()) camera.panBy(0, -PAN_KEY);
    else if ((k === 'Enter' || k === ' ') && inGarden()) {
      const v = view();
      const hit = nearestPlant({ x: v.cssW / 2, y: v.cssH / 2 });
      if (hit) openCardFor(hit, true);
      else used = false;
    } else used = false;
    if (used) e.preventDefault();
  };

  /** the plant whose painted part is nearest a stage point (keyboard: the middle of the view) */
  function nearestPlant(p: Pt): PlantHitInfo | null {
    const direct = hitAt(p);
    if (direct) return direct;
    const v = view();
    let best: PlantHitInfo | null = null;
    let bestD = Infinity;
    const state = viewedState(ctx);
    for (const x of [...state.plants, ...inProgressSessions(state).filter((s) => !s.unplaced)]) {
      const box = boxOf(x.id);
      if (!box) continue;
      const c = v.worldToScreen({ x: box.x + box.w / 2, y: box.y + box.h * 0.6 });
      if (c.x < 0 || c.y < 0 || c.x > v.cssW || c.y > v.cssH) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = integration.hitTest(v.screenToWorld(c), slack() * 4) ?? best;
      }
    }
    return best;
  }

  /** the first finger down is the only one: others still in the list were lifted without a word */
  function forgetLost(e: PointerEvent): void {
    if (!e.isPrimary || e.pointerType === 'mouse') return;
    const lost = [...pointers.values()].filter((q) => q.type === e.pointerType);
    if (lost.length === 0) return;
    for (const q of lost) pointers.delete(q.id);
    pinch = null;
    camera.release();
  }

  const onDocDown = (e: PointerEvent) => {
    forgetLost(e);
    // a click elsewhere on the page closes the card
    if (!card.isOpen() || e.defaultPrevented) return;
    const t = e.target as Node | null;
    if (!t || t === canvas || card.el.contains(t) || controls.contains(t)) return;
    card.close({ restoreFocus: false });
  };

  if (canvas) {
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      'Your garden. Click a plant to read about it. Plus and minus zoom, 0 shows the whole garden, the arrow keys look around, Enter opens the plant in the middle.',
    );
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', onDown);
    stage.layer.addEventListener('pointerdown', onMarkerDown);
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.layer.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('keydown', onKey);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('pointerdown', onDocDown, true);
  }

  /** A phone's overview may crop every spot away (the coast's scrub): go to the nearest one. */
  function showSpot(spots: PlacementHighlight['slots']): void {
    const base = camera.base();
    const seen = spots.some((s) => {
      const p = base.worldToScreen(s);
      return p.x >= 8 && p.y >= 8 && p.x <= base.cssW - 8 && p.y <= base.cssH - 8;
    });
    const mid = base.visible.x + base.visible.w / 2;
    const near = [...spots].sort((a, b) => Math.abs(a.x - mid) - Math.abs(b.x - mid))[0];
    if (!seen && near) camera.glideTo({ zoom: FULL_REACH_ZOOM * coverZoom(base), x: near.x, y: near.y }, { reason: 'placement' });
  }

  // ── following the sessions ─────────────────────────────────────────────────────────────────
  offs.push(ctx.deps.bus.on('session:start', ({ session }) => focusSession(session.id, 'session')));
  offs.push(ctx.deps.bus.on('session:switch', ({ to }) => focusSession(to, 'switch')));
  offs.push(
    deps.placement.subscribe((hl) => {
      if (hl.active === placing) return;
      placing = hl.active;
      emphasize();
      followed = ''; // back without a start: to the plant again
      // choosing a spot: the whole garden is the map (markers still follow any zoom)
      if (placing) {
        card.close({ restoreFocus: false });
        camera.overview({ reason: 'placement' });
        showSpot(hl.slots);
      }
    }),
  );
  offs.push(camera.onChange(() => render()));
  // the card gone: a view framed beside it glides back inside the painting
  offs.push(card.onClose(emphasize));
  offs.push(card.onClose(() => (followed.startsWith('plant') && !moved ? undefined : camera.setInset(null))));
  render();

  return {
    controls,
    openCard(id) {
      const box = boxOf(id);
      return box ? openCardFor({ id, box }, false) : false;
    },
    follow,
    setAutoFocus(on) {
      autoFocus = on;
      emphasize();
    },
    state: () => ({ touchAction: canvas?.style.touchAction ?? '', cursor, autoFocus }),
    dispose() {
      stopWaiting();
      for (const off of offs.splice(0)) off();
      if (canvas) {
        canvas.removeEventListener('pointerdown', onDown);
        stage.layer.removeEventListener('pointerdown', onMarkerDown);
        canvas.removeEventListener('touchmove', onTouchMove);
        stage.layer.removeEventListener('touchmove', onTouchMove);
        canvas.removeEventListener('dblclick', onDblClick);
        canvas.removeEventListener('keydown', onKey);
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('pointerdown', onDocDown, true);
    },
  };
}
