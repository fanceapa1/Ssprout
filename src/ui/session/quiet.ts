/**
 * The fade (docs/research/ui-revamp.md §7): while someone studies, the controls step back after a
 * few seconds without input and any real input brings them back. Sets `#ui[data-quiet]`; the
 * styles do the rest. Rules and wiring: docs/systems/ui.md › The timer's seams.
 */
export interface Quiet {
  state(): 'shown' | 'faded';
  /** show the controls and start waiting again; also call it when the session or its block changes */
  wake(): void;
  /** keep the controls shown until the returned function is called */
  hold(reason: string): () => void;
  onChange(fn: () => void): () => void;
  /** fade now if the controls are only waiting to (tests, shots) */
  settle(): void;
  dispose(): void;
}

export interface QuietDeps {
  root: HTMLElement;
  /** the running session's block; null while the controls must stay (paused, a question, done, idle) */
  session(): { id: string; block: 'focus' | 'break' } | null;
  delay?(ms: number): number;
  /** real time in ms, for the pointer and the first seconds after Begin */
  now?(): number;
  /** Space was pressed with nothing focused: pause or resume */
  toggle?(): void;
}

export const FADE_AFTER_MS = { focus: 4000, break: 8000 } as const;
export const FADE_AFTER_BEGIN_MS = 6000;
const MOVE_PX = 8;
const MOVE_MS = 300;

const CONTROLS = 'button, a[href], input, select, textarea, summary, [role="slider"]';
const LONE_MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn']);
const controlAt = (t: EventTarget | null): Element | null => (t instanceof Element ? t.closest(CONTROLS) : null);

export function createQuiet(deps: QuietDeps): Quiet {
  const { root } = deps;
  const delay = (ms: number) => deps.delay?.(ms) ?? ms;
  const now = () => deps.now?.() ?? performance.now();
  const listeners = new Set<() => void>();
  const holds = new Set<{ reason: string }>();
  const pressed = new Set<number>();
  let over: Element | null = null;
  let faded = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sessionId: string | null = null;
  let begunUntil = 0;
  let eatClick = false;
  let at: { x: number; y: number } | null = null;
  let moves: { t: number; x: number; y: number }[] = [];

  const state = () => (faded ? 'faded' : 'shown');
  function set(next: boolean): void {
    if (next === faded) return;
    faded = next;
    root.dataset.quiet = state();
    for (const fn of [...listeners]) fn();
  }

  /** a control that went away under a resting mouse (Begin) sends no `pointerout` */
  const resting = (): boolean => !!over?.isConnected && over.checkVisibility?.() !== false && !over.closest('[inert]');
  const focusInside = (): boolean => !!controlAt(document.activeElement)?.matches(':focus-visible');
  const held = (): boolean => holds.size > 0 || pressed.size > 0 || resting() || focusInside();

  function stop(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function arm(): void {
    stop();
    const s = deps.session();
    if (!s) return;
    if (s.id !== sessionId) {
      sessionId = s.id;
      begunUntil = now() + delay(FADE_AFTER_BEGIN_MS);
    }
    if (held()) return;
    timer = setTimeout(fade, Math.max(delay(FADE_AFTER_MS[s.block]), begunUntil - now()));
  }
  function fade(): void {
    stop();
    if (deps.session() && !held()) set(true);
  }
  function wake(): void {
    set(false);
    arm();
  }
  /** something that held the controls may have let go */
  const release = (): void => {
    if (!faded) arm();
  };

  // ── input ───────────────────────────────────────────────────────────────────────────────
  /** a mouse that really moved: 8 px within 300 ms, so a bumped desk does not count */
  function travelled(e: PointerEvent): boolean {
    const t = now();
    const from = at ?? { x: e.clientX, y: e.clientY };
    at = { x: e.clientX, y: e.clientY };
    moves = [...moves.filter((m) => t - m.t <= MOVE_MS), { t, ...from }];
    return Math.hypot(at.x - moves[0]!.x, at.y - moves[0]!.y) >= MOVE_PX;
  }

  /** the page can put a control under a still mouse (Begin becomes *Another subject*): nobody pointed at that one */
  const moved = (e: PointerEvent): boolean => !at || Math.max(Math.abs(e.clientX - at.x), Math.abs(e.clientY - at.y)) >= 1;

  function onMove(e: PointerEvent): void {
    if (e.pointerType !== 'touch' && moved(e)) setOver(controlAt(e.target));
    if (e.pointerType === 'touch' ? pressed.size > 0 : travelled(e)) wake();
  }
  function onDown(e: PointerEvent): void {
    pressed.add(e.pointerId);
    if (e.pointerType !== 'touch') at = { x: e.clientX, y: e.clientY };
    // a finger that wakes the controls does nothing else: the garden reads `defaultPrevented`.
    // a note is there to be read in focus: its own buttons answer the first tap
    eatClick = faded && e.pointerType === 'touch' && !(e.target instanceof Element && e.target.closest('.tip button'));
    if (eatClick) e.preventDefault();
    wake();
  }
  function onUp(e: PointerEvent): void {
    if (pressed.delete(e.pointerId)) release();
  }
  function onClick(e: MouseEvent): void {
    if (!eatClick) return;
    eatClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function onOver(e: PointerEvent): void {
    if (e.pointerType === 'touch') return;
    setOver(moved(e) ? controlAt(e.target) : null);
  }
  function onOut(e: PointerEvent): void {
    if (!e.relatedTarget) setOver(null);
  }
  function setOver(next: Element | null): void {
    if (next === over) return;
    over = next;
    release();
  }
  function onKey(e: KeyboardEvent): void {
    eatClick = false;
    if (LONE_MODIFIERS.has(e.key)) return;
    wake();
    const free = !document.activeElement || document.activeElement === document.body;
    if (e.key !== ' ' || !deps.toggle || !free || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    deps.toggle();
  }
  function onFocusIn(e: FocusEvent): void {
    if (controlAt(e.target)) wake();
  }
  // the next focus is known only after this event
  const onFocusOut = (): void => queueMicrotask(release);
  function onBlur(): void {
    pressed.clear();
    release();
  }

  const life = new AbortController();
  function on<K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, passive = true): void {
    window.addEventListener(type, fn, { capture: true, passive, signal: life.signal });
  }
  on('pointermove', onMove);
  on('pointerdown', onDown, false);
  on('pointerup', onUp);
  on('pointercancel', onUp);
  on('click', onClick, false);
  on('pointerover', onOver);
  on('pointerout', onOut);
  on('wheel', wake);
  on('keydown', onKey, false);
  on('focusin', onFocusIn);
  on('focusout', onFocusOut);
  on('blur', (e) => e.target === window && onBlur());
  root.dataset.quiet = state();

  return {
    state,
    wake,
    hold(reason) {
      const mine = { reason };
      holds.add(mine);
      stop();
      set(false);
      return () => {
        if (holds.delete(mine)) release();
      };
    },
    onChange(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    settle() {
      if (timer !== null) fade();
    },
    dispose() {
      life.abort();
      stop();
      listeners.clear();
      delete root.dataset.quiet;
    },
  };
}
