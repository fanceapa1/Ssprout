import { activeTips, getTip, type TipContext, type TipId } from '../core/tips';
import type { UIContext } from './context';
import { fragment, h, setText } from './dom';
import { pickTips, tipSides } from './format';
import { ICONS } from './icons';
import { growingBox } from './stage-camera';
import { placeTip, type Box, type TipSpot } from './tip-place';
import { createTipTurn, type TipMoment } from './tip-turn';

/**
 * Tips (SPEC §7, docs/systems/ui.md › Tips): one small note at a time beside the control it is
 * about, the most relevant (`TIP_PRIORITY`) whose control is on screen and that has room clear of the
 * bars, the timer and the plant growing in focus; the others wait. Only its × and its action take the pointer (ADR
 * 0211): it, or Esc inside the note, dismisses the tip for good, and the focus goes back to the
 * control. During focus the note and its control stay while the other controls fade
 * (`data-tipped`), for twenty seconds (tip-turn.ts, ADR 0457). A tip for a control in a dialog renders inside it (the top layer).
 */
export interface Tips {
  readonly el: HTMLElement;
  /** re-evaluate which tips show and where (coalesced to one frame) */
  schedule(): void;
  /** once a second while a session runs: a note's time in focus may be up */
  tick(): void;
  visible(): TipId[];
  dispose(): void;
}

const FADE_MS = 400;

interface Host {
  el: HTMLElement;
  /** an invisible note used to measure a tip's size before deciding where it goes (detached) */
  measure: HTMLElement;
}

interface Shown {
  note: HTMLElement;
  /** the note's words (the × sits beside them) */
  copy: HTMLElement;
  host: Host;
  /** the control it is about (focus returns here when the note is dismissed from the keyboard) */
  anchor: HTMLElement | null;
}

const copyOf = (id: TipId) => getTip(id)?.copy ?? '';
const actionOf = (id: TipId) => getTip(id)?.action ?? '';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** The focusable things of a control: itself, else the ones inside it (in order). */
function focusables(el: HTMLElement | null): HTMLElement[] {
  if (!el?.isConnected) return [];
  if (el.matches(FOCUSABLE)) return [el];
  return [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.getClientRects().length > 0);
}

/** Where focus goes back to: the control itself, else the first focusable thing inside it. */
const focusTarget = (el: HTMLElement | null): HTMLElement | null => focusables(el)[0] ?? null;

function makeHost(): Host {
  const measure = h('p.tip.tip-measure', { 'aria-hidden': 'true' }, h('span.tip-copy'), h('span.btn.tip-do'));
  return { el: h('div.ui.tips'), measure };
}

/** where an element stands once it is still: a panel sliding in is measured at its place, not on its way */
function restingBox(n: HTMLElement): Box {
  if (!n.matches('.shell-panel')) return n.getBoundingClientRect();
  return { left: n.offsetLeft, top: n.offsetTop, right: n.offsetLeft + n.offsetWidth, bottom: n.offsetTop + n.offsetHeight };
}

/** what stands over the garden, for tips and messages to keep clear of: the timer as its block and its buttons */
export function standing(ctx: UIContext): Box[] {
  const parts = [...ctx.deps.root.querySelectorAll<HTMLElement>('[data-ui]:not([data-ui="panels"]), .shell-panel')]
    .filter((n) => !n.hidden && !n.classList.contains('quiet-line'))
    .flatMap((n) => (n.matches('.timer:has(.timer-block)') ? [...n.querySelectorAll<HTMLElement>('.timer-block, .timer-who, .timer-acts')] : [n]))
    .map(restingBox);
  const plant = growingBox(ctx);
  return plant ? [...parts, plant] : parts;
}

const spotsInView = (ctx: UIContext): Box[] =>
  [...ctx.deps.root.querySelectorAll<HTMLElement>('.marker:not([hidden], [data-away])')].map((n) => n.getBoundingClientRect());

/**
 * `resolve` may return several candidates for one anchor (a control that exists twice, e.g. in a bar
 * and in More): the note goes to the first one that is on screen and has room, in the
 * given order.
 */
export function createTips(
  ctx: UIContext,
  opts: { tipContext(): TipContext; resolve(anchor: string, id: string): HTMLElement | readonly HTMLElement[] | null; act?(id: TipId): void; moment?(): TipMoment },
): Tips {
  const { store } = ctx.deps;
  const turn = createTipTurn({ now: () => ctx.deps.clock.now(), moment: opts.moment ?? (() => ({ phase: 'idle', session: null, block: 0 })) });
  const main = makeHost();
  const dialogHosts = new WeakMap<HTMLDialogElement, Host>();
  const shown = new Map<TipId, Shown>();
  /** notes fading out (at most a moment; removed at once when another note comes in) */
  const leaving = new Set<Shown>();
  let raf: number | null = null;
  let current: TipId[] = [];
  /** after a dismissal: no new note until the dismissed one has faded (one quiet thing at a time) */
  let holding = false;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;

  const hostFor = (anchor: HTMLElement): Host => {
    const dialog = anchor.closest('dialog');
    if (!dialog) return main;
    let host = dialogHosts.get(dialog);
    if (!host) {
      host = makeHost();
      host.el.classList.add('tips-in-dialog');
      dialog.appendChild(host.el);
      dialogHosts.set(dialog, host);
    }
    return host;
  };

  const isVisible = (a: HTMLElement | null): a is HTMLElement => {
    if (!a || !a.isConnected || a.closest('[hidden],[inert]')) return false;
    const r = a.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    // inside a scrolling sheet: only while the control is actually scrolled into view
    const scroller = a.closest<HTMLElement>('.sheet-inner, .shell-body');
    if (scroller) {
      const s = scroller.getBoundingClientRect();
      if (r.bottom < s.top + 8 || r.top > s.bottom - 48) return false;
    }
    return r.bottom > 0 && r.top < window.innerHeight;
  };

  const drop = (t: Shown) => {
    t.note.remove();
    leaving.delete(t);
    if (t.anchor?.dataset.tipped === 'leaving') delete t.anchor.dataset.tipped;
  };

  function retire(id: TipId, now = false): void {
    const t = shown.get(id);
    if (!t) return;
    shown.delete(id);
    if (now || ctx.deps.reducedMotion) {
      if (t.anchor) delete t.anchor.dataset.tipped;
      drop(t);
      return;
    }
    t.note.classList.remove('is-in');
    t.note.dataset.leaving = 'true';
    // its control fades with it, and only then is a control like the others
    if (t.anchor?.dataset.tipped === '') t.anchor.dataset.tipped = 'leaving';
    leaving.add(t);
    setTimeout(() => drop(t), FADE_MS);
  }

  /** The gardener closed a note with its × (or Esc inside it): retire the tip for good. */
  function dismiss(id: TipId): void {
    const t = shown.get(id);
    const hadFocus = !!t && t.note.contains(document.activeElement);
    const anchor = t?.anchor ?? null;
    retire(id);
    holding = true;
    if (holdTimer !== null) clearTimeout(holdTimer);
    holdTimer = setTimeout(
      () => {
        holdTimer = null;
        holding = false;
        schedule();
      },
      ctx.deps.reducedMotion ? 0 : ctx.delay(FADE_MS),
    );
    ctx.deps.controller.retireTip(id, 'dismissed');
    // keyboard: focus goes back to the control the note was about, not to the top of the page
    if (hadFocus) focusTarget(anchor)?.focus({ preventScroll: true });
    schedule();
  }

  /** The note's own action: the tip has done its work, and the focus goes back to its control. */
  function act(id: TipId): void {
    const t = shown.get(id);
    const hadFocus = !!t && t.note.contains(document.activeElement);
    const anchor = t?.anchor ?? null;
    opts.act?.(id);
    if (hadFocus) focusTarget(anchor)?.focus({ preventScroll: true });
  }

  /** A note: its words, what it can do, and a small inked × that dismisses it (real buttons, ADR 0211). */
  function makeNote(id: TipId, cls: string): { note: HTMLElement; copy: HTMLElement } {
    pointer = null; // a mouse that lies where a note comes up does not point at it
    const copy = h('span.tip-copy', {}, copyOf(id));
    const x = h(
      'button.btn.btn-bare.btn-icon.tip-x',
      { type: 'button', 'aria-label': `Dismiss tip: ${copyOf(id)}`, onclick: () => dismiss(id) },
      fragment(ICONS.close),
    );
    const note = h(`p.${cls}`, { 'data-tip-id': id, role: 'note' }, copy, actionOf(id) ? h('button.btn.tip-do', { type: 'button', onclick: () => act(id) }, actionOf(id)) : null, x);
    note.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      // the note's own Esc: not the sheet's, the placement's or the plant card's
      e.preventDefault();
      e.stopPropagation();
      dismiss(id);
    });
    return { note, copy };
  }

  function ensure(id: TipId, host: Host, anchor: HTMLElement): Shown {
    const existing = shown.get(id);
    if (existing && existing.host === host) {
      if (existing.anchor !== anchor) delete existing.anchor?.dataset.tipped;
      existing.anchor = anchor;
      return existing;
    }
    if (existing) retire(id, true);
    const { note, copy } = makeNote(id, 'tip');
    // reached from its control only (`threaded`): in the page's order it would come after everything, once more
    for (const b of note.querySelectorAll('button')) b.tabIndex = -1;
    host.el.appendChild(note);
    const t: Shown = { note, copy, host, anchor };
    shown.set(id, t);
    requestAnimationFrame(() => {
      if (shown.get(id) !== t) return;
      note.classList.add('is-in');
    });
    return t;
  }

  /** measured sizes by host and tip: a scroll reads them without touching the page (ADR 0428) */
  let sizes = new WeakMap<Host, Map<string, { w: number; h: number }>>();
  /** A note's size for this tip in this host, measured once for its words and the window's width. */
  function sizeOf(id: TipId, host: Host): { w: number; h: number } {
    let known = sizes.get(host);
    if (!known) sizes.set(host, (known = new Map()));
    const key = `${window.innerWidth}|${copyOf(id)}`;
    const size = known.get(key) ?? measureNote(id, host);
    if (size.w > 0) known.set(key, size);
    return size;
  }
  function measureNote(id: TipId, host: Host): { w: number; h: number } {
    // measured in place for a moment (never left in the page, where it would count as a note); the
    // × is absolutely placed in the note's own padding, so the words alone give the size
    const [words, button] = host.measure.children as unknown as [HTMLElement, HTMLElement];
    setText(words, copyOf(id));
    setText(button, actionOf(id));
    button.hidden = !actionOf(id);
    host.el.appendChild(host.measure);
    const size = { w: host.measure.offsetWidth, h: host.measure.offsetHeight };
    host.measure.remove();
    return size;
  }

  function spotFor(id: TipId, anchor: HTMLElement, avoid: Box[]): TipSpot | null {
    const a = anchor.getBoundingClientRect();
    const place = (around: Element | DOMRect | null) =>
      placeTip(tipSides(id), a, (around instanceof Element ? around.getBoundingClientRect() : around) ?? a, sizeOf(id, hostFor(anchor)), { w: window.innerWidth, h: window.innerHeight }, avoid);
    // beside its row of buttons, else beside the whole block, else (a desk) past the garden's name over the menu
    return place(anchor.closest('.timer-acts, [data-ui]')) ?? place(anchor.closest('[data-ui]')) ?? pastName(anchor, place);
  }

  /** on a desk the garden's name stands over the menu, where a note about the menu would go: past both, then */
  function pastName(anchor: HTMLElement, place: (around: Element | DOMRect | null) => TipSpot | null): TipSpot | null {
    const name = anchor.closest('.shell-top') && ctx.deps.root.querySelector('.shell-name');
    if (!name) return null;
    const [a, n] = [(anchor.closest('.shell-bar') ?? anchor).getBoundingClientRect(), name.getBoundingClientRect()];
    const [left, top] = [Math.min(a.left, n.left), Math.min(a.top, n.top)];
    return place(new DOMRect(left, top, Math.max(a.right, n.right) - left, Math.max(a.bottom, n.bottom) - top));
  }

  function apply(t: Shown, spot: TipSpot): void {
    const o = t.host.el.getBoundingClientRect();
    t.note.style.translate = `${(spot.left - o.left).toFixed(0)}px ${(spot.top - o.top).toFixed(0)}px`;
    t.note.dataset.side = spot.side;
    t.note.style.setProperty('--point-x', `${(spot.point.x - spot.left).toFixed(0)}px`);
    t.note.style.setProperty('--point-y', `${(spot.point.y - spot.top).toFixed(0)}px`);
  }

  const inlineHost: Host = { el: h('div'), measure: h('p') };

  /** a note in a panel stands in its flow, by its control: floating, it would lie over the next one */
  function seat(note: HTMLElement, anchor: HTMLElement): void {
    const cell = anchor.closest<HTMLElement>('li, .step, .shell-body section');
    const block = anchor.closest<HTMLElement>('label, .calendar > *') ?? anchor;
    if (cell) cell.append(note);
    else if (block === anchor) block.before(note);
    else block.after(note);
  }

  function placeInline(id: TipId, anchor: HTMLElement): void {
    const existing = shown.get(id);
    if (existing && existing.host === inlineHost && existing.note.isConnected && existing.anchor === anchor) {
      setText(existing.copy, copyOf(id));
      return;
    }
    if (existing) retire(id, true);
    const { note, copy } = makeNote(id, 'tip.tip-inline');
    seat(note, anchor);
    const t: Shown = { note, copy, host: inlineHost, anchor };
    shown.set(id, t);
    requestAnimationFrame(() => {
      if (shown.get(id) === t) note.classList.add('is-in');
    });
  }

  /** where somebody points: the note's words let the pointer through, so its place is compared */
  let pointer: { x: number; y: number } | null = null;
  let last = { x: -1, y: -1 };
  const isHeld = (note: HTMLElement): boolean => {
    if (note.contains(document.activeElement)) return true;
    if (!pointer) return false;
    const r = note.getBoundingClientRect();
    return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
  };
  const count = (): boolean => {
    const id = document.visibilityState === 'hidden' ? null : (current[0] ?? null);
    const t = id && shown.get(id);
    return turn.count(id, !!t && isHeld(t.note));
  };
  const tick = () => {
    if (count()) schedule();
  };
  const onPointer = (e: PointerEvent) => {
    const { clientX: x, clientY: y } = e;
    const still = x === last.x && y === last.y;
    if (e.type === 'pointermove' && still) return; // the page moved under it
    last = { x, y };
    const gone = e.type === 'pointercancel' || (e.type === 'pointerup' && e.pointerType !== 'mouse') || (e.type === 'pointerout' && !e.relatedTarget);
    if (gone) pointer = null;
    else if (e.type !== 'pointerout') pointer = last;
    if (gone || e.type === 'pointerdown') tick();
  };

  function layout(): void {
    raf = null;
    count();
    const root = ctx.deps.root;
    const openDialog = [...root.querySelectorAll<HTMLDialogElement>('dialog[open]')].find((d) => !d.classList.contains('is-closing')) ?? null;
    const anyClosing = root.querySelector('dialog.is-closing') !== null;
    // one quiet thing at a time: notes wait while a message is up (a bloom, a koi, a garden opening)
    const lineSpeaking = !openDialog && root.querySelector('.quiet-line.is-in, .stage-opening:not([hidden])') !== null;
    // …and while a plant's card is being read (the camera's plant card, ADR 0167)
    const cardOpen = !openDialog && root.querySelector('[data-ui="plant-card"]:not([hidden])') !== null;
    const active = holding || anyClosing || lineSpeaking || cardOpen ? [] : activeTips(store.get(), opts.tipContext()).filter((t) => turn.allows(t.id));
    const phone = ctx.layout.mode() === 'phone';
    const faded = root.dataset.quiet === 'faded';
    const avoid: Box[] = openDialog || active.length === 0 ? [] : standing(ctx);
    const placed = new Map<TipId, { anchor: HTMLElement; spot: TipSpot | null }>();
    const next = pickTips(active, (anchor, id) => {
      const found = opts.resolve(anchor, id);
      for (const c of Array.isArray(found) ? found : [found]) {
        const a = c as HTMLElement | null;
        if (!isVisible(a)) continue;
        const inDialog = a.closest('dialog');
        if (openDialog ? inDialog !== openDialog : inDialog !== null) continue;
        // on a phone the timer sinks into its buttons' place: their tip goes and comes with them
        if (phone && faded && a.closest('[data-ui="timer"]')) continue;
        if ((phone && inDialog) || a.closest('.shell-panel')) {
          placed.set(id, { anchor: a, spot: null });
          return true;
        }
        // the first note about the spots is read while they are chosen: its × would take the press on one under it
        const spot = spotFor(id, a, id === 'placement' ? [...avoid, ...spotsInView(ctx)] : avoid);
        if (!spot) continue; // no room around it: try the other copy, else wait
        placed.set(id, { anchor: a, spot });
        avoid.push(spot);
        return true;
      }
      return false;
    });
    for (const id of [...shown.keys()]) if (!next.includes(id)) retire(id);
    // a new note never shares the page with one still fading out
    if (next.some((id) => !shown.has(id))) for (const t of [...leaving]) drop(t);
    for (const id of next) {
      const { anchor, spot } = placed.get(id)!;
      if (!spot) {
        placeInline(id, anchor);
        continue;
      }
      const t = ensure(id, hostFor(anchor), anchor);
      setText(t.copy, copyOf(id));
      if (!anchor.closest('.shell-panel, dialog')) anchor.dataset.tipped = '';
      apply(t, spot);
    }
    current = next;
    if (next[0]) turn.take(next[0]);
    count();
  }

  /**
   * Keyboard order (ADR 0211): the notes live in their own layer, far from their controls in the
   * page's order, so Tab is threaded by hand, both ways: control → its note's buttons (its action, ×) →
   * whatever follows the control. "The control" is its last focusable part. Tab from the × puts focus back
   * on the control and lets the browser's own Tab move on from there; Shift+Tab from the first goes back to
   * the control; and a Shift+Tab that lands on the control from what follows it stops at the × first.
   */
  const threaded = () =>
    [...shown.values()].flatMap((t) => {
      const stops = [...t.note.querySelectorAll<HTMLElement>('button')];
      const last = focusables(t.anchor).at(-1);
      // an inline note (phones, in a sheet) already follows its control in the page's order
      return last && t.host !== inlineHost && t.note.classList.contains('is-in') ? [{ stops, last }] : [];
    });
  /** a Shift+Tab is moving focus backwards from somewhere other than a × */
  let backwards = false;
  const onKeydown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active) return;
    for (const { stops, last } of threaded()) {
      const at = stops.indexOf(active);
      if (at < 0 && (e.shiftKey || active !== last)) continue;
      const to = stops[at + (e.shiftKey ? -1 : 1)];
      (to ?? last).focus({ preventScroll: true });
      if (to || e.shiftKey) e.preventDefault(); // else the browser's Tab moves on from the control
      return;
    }
    if (e.shiftKey) {
      backwards = true;
      setTimeout(() => (backwards = false), 0);
    }
  };
  const onFocusin = (e: FocusEvent) => {
    if (!backwards) return;
    backwards = false;
    const hit = threaded().find((t) => t.last === e.target);
    if (hit) hit.stops.at(-1)!.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', onKeydown, { capture: true });
  document.addEventListener('focusin', onFocusin, { capture: true });
  const life = new AbortController();
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerout'] as const) {
    document.addEventListener(type, onPointer, { capture: true, passive: true, signal: life.signal });
  }
  document.addEventListener('visibilitychange', tick, { signal: life.signal });

  const schedule = () => {
    raf ??= requestAnimationFrame(layout);
  };
  window.addEventListener('resize', schedule);
  // a panel scrolled: its control may have left the view
  document.addEventListener('scroll', schedule, { capture: true, passive: true });
  void document.fonts?.ready.then(() => {
    sizes = new WeakMap(); // other letters, other sizes
    schedule();
  });

  return {
    el: main.el,
    schedule,
    tick,
    visible: () => [...current],
    dispose() {
      life.abort();
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, { capture: true });
      document.removeEventListener('keydown', onKeydown, { capture: true });
      document.removeEventListener('focusin', onFocusin, { capture: true });
      if (raf !== null) cancelAnimationFrame(raf);
      if (holdTimer !== null) clearTimeout(holdTimer);
    },
  };
}
