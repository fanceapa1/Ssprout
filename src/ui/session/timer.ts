import type { OccurrenceView } from '../../core/schedule';
import { MINUTE_MS } from '../../core/session';
import { dayRange } from '../../core/session-log';
import { plantsIn, type GardenState } from '../../core/state';
import type { UIContext } from '../context';
import { fragment, h, setText, show } from '../dom';
import { spokenMinutes } from '../format';
import { iconSet } from '../icons';
import { sessionView, timerPhase, type SessionView, type TimerPhase } from '../session-view';
import type { Layout } from '../shell/layout';
import type { PanelHost } from '../shell/panels';
import { createSessionAnnouncer, SPOKEN } from './announce';
import { createPlanBar } from './plan-bar';
import { createQuiet, type Quiet } from './quiet';
import { createRenameForm } from './rename-form';
import { timerView, type TimerAction, type TimerButton, type TimerInput, type TimerState, type TimerView } from './timer-view';
import { washMask, washReach } from './wash';

/**
 * The one timer block on the garden, for every state (docs/systems/ui.md › The timer block).
 * `timerView` says what it shows, `createQuiet` when its buttons fade.
 */
export interface Timer {
  /** `[data-ui="timer"][data-state]`, a child of the UI root */
  readonly el: HTMLElement;
  /** washes the picture out while paused; lies right over the canvas */
  readonly veil: HTMLElement;
  /** the timer on a phone's pages, above the navigation; a child of the UI root */
  readonly strip: HTMLElement;
  readonly quiet: Quiet;
  /** on every tick and whenever the state, the plans or the mode changed */
  render(): void;
  state(): TimerState;
  /** the same for the debug API and the widget's words: a question keeps its session's phase */
  phase(): TimerPhase | 'done';
  confirming(): boolean;
  /** where the keyboard goes after Begin, or when what it was on is gone */
  focusTarget(): HTMLElement | null;
  /** the block and its text where they stand with the buttons shown, for the camera's framing */
  raisedRect(): { x: number; y: number; width: number; height: number };
  dispose(): void;
}

export interface TimerDeps {
  layout: Layout;
  panels: PanelHost;
  /** the start flow, filled in from a planned session if there is one */
  start(opener: HTMLElement, from?: OccurrenceView): void;
  /** the panel with every session in progress */
  sessions(opener: HTMLElement): void;
  /** where the running session's id is kept over a reload (default: this browser's storage) */
  running?: RunningNote;
}

/** how long a break says that the plant is being watered (the pouring ends 5.5 s in, ADR 0441) */
const WATERING_MS = 6000;
const QUESTION_MS = 15_000;
/** the running session, so one that ends while the app is closed is still told */
export interface RunningNote {
  get(): string | null;
  set(id: string | null): void;
}
const RUNNING_KEY = 'studysprout:running';
const ICONS = iconSet('line');

/** Two short words stand in a square seal; a task's name needs a wide one. */
const fitsSquare = (label: string): boolean => label.split(' ').length <= 2 && label.split(' ').every((w) => w.length <= 9);

/** What today added up to: a session belongs to the day it started. */
export function studiedToday(log: GardenState['log'], now: number): { minutes: number; plants: number } {
  const { from, to } = dayRange(now);
  const today = log.filter((e) => e.startedAt >= from && e.startedAt < to);
  return { minutes: today.reduce((sum, e) => sum + e.focusedMinutes, 0), plants: today.filter((e) => e.outcome === 'completed').length };
}

const browserNote: RunningNote = {
  get() {
    try {
      return localStorage.getItem(RUNNING_KEY);
    } catch {
      return null;
    }
  },
  set(id) {
    try {
      if (id) localStorage.setItem(RUNNING_KEY, id);
      else localStorage.removeItem(RUNNING_KEY);
    } catch {
      // without storage the end of a session is only told while the page is open
    }
  },
};

export function createTimer(ctx: UIContext, deps: TimerDeps): Timer {
  const { controller, store, bus, clock, widget, schedules, getSpecies, root } = ctx.deps;
  const { layout, panels, running: remembered = browserNote } = deps;
  const announcer = createSessionAnnouncer(ctx.announce);

  let view: TimerView | null = null;
  let session: SessionView | null = null;
  let due: OccurrenceView | null = null;
  let done: { id: string; replaced: string | null } | null = null;
  let running: string | null = null;
  /** the session whose end is being asked about */
  let asking: string | null = null;
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  let editing: string | null = null;
  let wakeKey = '';
  const holds = new Map<string, () => void>();

  // ── the block ───────────────────────────────────────────────────────────────────────────
  const icon = h('span.timer-icon', { 'aria-hidden': 'true' });
  const label = h('strong.timer-label');
  const detail = h('span.timer-detail');
  const task = h('button.timer-task', { type: 'button', 'data-act': 'rename', onclick: () => edit() });
  const who = h('p.timer-who.t-state', {}, icon, label, detail, task);
  const rename = createRenameForm({
    save(name) {
      if (editing) controller.rename(editing, name);
      ctx.announce('Renamed.');
      closeEdit(true);
    },
    cancel: () => closeEdit(true),
  });
  const digits = h('div.timer-digits.t-digits', { role: 'timer', 'aria-live': 'off' });
  const total = h('p.timer-total');
  const plan = createPlanBar();
  const noteText = h('span');
  const go = button('go');
  const note = h('p.timer-note', {}, noteText, go);
  const block = h('div.timer-block', {}, who, rename.el, digits, total, plan.el, note);
  const acts = h('div.timer-acts');
  const wash = h('div.timer-wash', { 'aria-hidden': 'true' });
  const el = h('section.ui.timer', { 'data-ui': 'timer', role: 'group', 'aria-label': 'Timer' }, wash, block, acts);
  const veil = h('div.stage-veil', { 'aria-hidden': 'true' });
  show(rename.el, false);

  // ── the strip on a phone's pages ────────────────────────────────────────────────────────
  const stripDigits = h('b.strip-digits', { 'aria-hidden': 'true' });
  const stripText = h('span.strip-text');
  const stripOpen = h('button.strip-open', { type: 'button', onclick: () => panels.close({ restoreFocus: false }) }, stripDigits, stripText);
  const stripAct = h('button.btn.btn-bare.btn-icon', { type: 'button', onclick: () => (session?.paused ? controller.resume() : controller.pause()) });
  const strip = h('div.ui.session-strip', { 'data-ui': 'session-strip', role: 'group', 'aria-label': 'Timer', hidden: true }, stripOpen, stripAct);

  const quiet = createQuiet({
    root,
    delay: ctx.delay,
    session: () =>
      session && ctx.mode() === 'garden' && (view?.state === 'focus' || view?.state === 'break') ? { id: session.id, block: view.state } : null,
    toggle() {
      if (!session || asking || ctx.mode() !== 'garden') return;
      if (session.paused) controller.resume();
      else controller.pause();
    },
  });
  function hold(reason: string, on: boolean): void {
    if (on === holds.has(reason)) return;
    if (on) return void holds.set(reason, quiet.hold(reason));
    const free = holds.get(reason)!;
    holds.delete(reason);
    free();
  }

  // ── what the buttons do ─────────────────────────────────────────────────────────────────
  function act(id: TimerAction, from: HTMLElement): void {
    switch (id) {
      case 'start':
        return deps.start(from);
      case 'another':
        return controller.status().canStart ? deps.start(from) : deps.sessions(from);
      case 'sessions':
        return deps.sessions(from);
      case 'start-due':
        return void (due && deps.start(from, due));
      case 'dismiss-due':
        if (due && schedules?.dismiss({ scheduleId: due.scheduleId, date: due.date })) ctx.announce(`${due.name} will wait for another day.`);
        break;
      case 'pause':
        controller.pause();
        break;
      case 'resume': {
        const next = waitingSessions()[0];
        if (session) controller.resume();
        else if (next) controller.switchTo(next.session.id);
        break;
      }
      case 'skip':
        controller.skipBreak();
        break;
      case 'end':
        ask(session?.id ?? null);
        break;
      case 'keep':
        ask(null);
        break;
      case 'end-session':
        ask(null);
        if (controller.cancel()) ctx.announce(SPOKEN.ended);
        break;
      case 'widget':
        void widget?.open();
        controller.retireTip('widget');
        break;
      case 'go':
        if (session?.away) controller.showScenery(session.away.id);
        break;
      case 'close':
        done = null;
        break;
    }
    render();
  }

  function ask(id: string | null): void {
    if (askTimer !== null) clearTimeout(askTimer);
    askTimer = null;
    asking = id;
    if (id) askTimer = setTimeout(leaveQuestion, ctx.delay(QUESTION_MS));
  }
  function leaveQuestion(): void {
    ask(null);
    render();
  }
  function onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || e.defaultPrevented || !asking || ctx.mode() !== 'garden' || ctx.openDialogs().length > 0) return;
    e.preventDefault();
    leaveQuestion();
  }

  function edit(): void {
    if (!session) return;
    editing = session.id;
    hold('rename', true);
    show(who, false);
    show(rename.el, true);
    rename.open(session.taskName);
  }
  function closeEdit(refocus: boolean): void {
    editing = null;
    show(rename.el, false);
    show(who, true);
    render();
    if (refocus && !task.hidden) task.focus({ preventScroll: true });
    hold('rename', false);
  }

  // ── buttons ─────────────────────────────────────────────────────────────────────────────
  function button(id: TimerAction): HTMLButtonElement {
    const b: HTMLButtonElement = h('button', { type: 'button', 'data-act': id, onclick: () => act(id, b) });
    const anchor = { start: 'start', 'start-due': 'start', another: 'start', sessions: 'switch', widget: 'widget' }[id as string];
    if (anchor) b.dataset.anchor = anchor;
    return b;
  }
  const buttons = new Map<TimerAction, HTMLButtonElement>();
  const looks = new WeakMap<HTMLButtonElement, string>();

  function dress(b: HTMLButtonElement, a: TimerButton): void {
    const alone = !!a.icon && (a.iconOnly?.includes(layout.mode()) ?? false);
    const square = !!a.primary && el.dataset.kind === 'home' && fitsSquare(a.label);
    const look = [a.label, a.icon, a.primary, alone, square].join('|');
    if (looks.get(b) === look) return;
    looks.set(b, look);
    b.className = `btn${a.primary ? ' btn-main' : ''}${square ? ' btn-square' : ''}${alone ? ' btn-icon' : ''}`;
    b.replaceChildren(...(a.icon ? [fragment(ICONS[a.icon])] : []), ...(alone ? [] : [h('span.timer-act-text', {}, a.label)]));
    if (alone) {
      b.setAttribute('aria-label', a.label);
      Object.assign(b.dataset, { tooltip: a.label, tooltipSide: 'top' });
    } else {
      b.removeAttribute('aria-label');
      delete b.dataset.tooltip;
    }
  }

  function renderActions(actions: readonly TimerButton[]): void {
    const mode = layout.mode();
    const next = actions
      .filter((a) => a.id !== 'go' && (a.modes?.includes(mode) ?? true))
      .map((a) => {
        const b = buttons.get(a.id) ?? button(a.id);
        buttons.set(a.id, b);
        dress(b, a);
        return b;
      });
    if (next.length === acts.children.length && next.every((b, i) => acts.children[i] === b)) return;
    // moving a button takes the focus from it
    const had = acts.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    acts.replaceChildren(...next);
    if (!had) return;
    // the question answered, the keyboard goes back to where it was asked
    const end = had === buttons.get('keep') || had === buttons.get('end-session') ? buttons.get('end') : null;
    (had.isConnected ? had : end?.isConnected ? end : focusTarget())?.focus({ preventScroll: true });
  }

  const focusTarget = (): HTMLElement | null => (el.hidden ? null : (acts.querySelector<HTMLElement>('.btn-main') ?? acts.querySelector('button')));

  // ── the facts ───────────────────────────────────────────────────────────────────────────
  const waitingSessions = () =>
    controller
      .status()
      .sessions.filter((x) => !x.active)
      .sort((a, b) => Number(b.lastLeft) - Number(a.lastLeft));

  // a break whose watering was over before the page opened has nothing to say about it
  const opened = sessionView(ctx);
  const seenWatered = opened?.wateredBlocks.includes(opened.blockIndex) ? `${opened.id}:${opened.blockIndex}` : '';
  function watering(v: SessionView): boolean {
    const since = v.block.minutes * MINUTE_MS - v.blockRemainingMs;
    return v.block.kind === 'break' && since < WATERING_MS && `${v.id}:${v.blockIndex}` !== seenWatered;
  }

  function finished(state: GardenState): TimerInput['done'] {
    const e = done && state.log.find((x) => x.id === done!.id);
    if (!e) return null;
    return {
      taskName: e.taskName,
      blocks: e.plan?.blocks ?? [{ kind: 'focus', minutes: e.goalMinutes }],
      plantName: getSpecies(e.speciesId)?.name ?? 'plant',
      placed: state.plants.some((p) => p.id === e.id),
      replaced: done!.replaced,
    };
  }

  function follow(v: SessionView | null): void {
    if (v) done = null;
    const id = v?.id ?? null;
    if (id === running) return;
    running = id;
    remembered.set(id);
  }

  // ── drawing ─────────────────────────────────────────────────────────────────────────────
  function render(): void {
    const state = store.get();
    const now = clock.now();
    session = sessionView(ctx);
    follow(session);
    announcer.follow(session);
    if (asking && (asking !== session?.id || session.longPause)) ask(null);
    if (editing && editing !== session?.id) return closeEdit(false);
    due = schedules?.due()[0] ?? null;
    const v = timerView({
      session,
      confirming: asking !== null,
      watering: session ? watering(session) : false,
      waiting: waitingSessions().map((x) => ({ taskName: x.session.taskName, totalRemainingMs: x.timeline.totalRemainingMs })),
      due,
      done: finished(state),
      firstVisit: controller.status().sessions.length === 0 && state.log.length === 0 && state.plants.length === 0 && state.pressed.length === 0,
      today: studiedToday(state.log, now),
      plants: plantsIn(state, state.scenery).length,
      widget: widget?.supported ?? false,
      now,
    });
    view = v;

    const paused = session?.paused ?? false;
    const look = paused ? 'paused' : session?.block.kind === 'break' ? 'break' : 'plain';
    el.dataset.state = v.state;
    el.dataset.look = look;
    shapeWash(look);
    el.dataset.kind = v.segments ? 'session' : 'home';
    // the buttons stay light on the blue, by night too
    if (look === 'break') acts.dataset.tone = 'day';
    else delete acts.dataset.tone;
    // someone else's garden shows a running session and nothing else of yours
    show(el, ctx.mode() !== 'placement' && (!ctx.guest || session !== null));
    veil.toggleAttribute('data-on', paused && !ctx.guest);

    if (icon.dataset.icon !== (v.icon ?? '')) {
      icon.dataset.icon = v.icon ?? '';
      icon.replaceChildren(...(v.icon ? [fragment(ICONS[v.icon])] : []));
    }
    const named = session !== null && v.detail === session.taskName;
    show(who, v.label !== '' && !editing);
    setText(label, v.label);
    show(detail, v.detail !== null && !named);
    setText(detail, v.detail ?? '');
    show(task, named);
    if (named) {
      setText(task, session!.taskName);
      task.setAttribute('aria-label', `Rename ${session!.taskName}`);
    }
    show(digits, v.digits !== null);
    if (v.digits !== null) {
      setText(digits, v.digits);
      digits.classList.toggle('is-long', v.digits.length > 5);
      const left = `${spokenMinutes(Math.ceil(session!.blockRemainingMs / MINUTE_MS))} left`;
      if (digits.getAttribute('aria-label') !== left) digits.setAttribute('aria-label', left);
    }
    show(total, v.total !== null);
    setText(total, v.total ?? '');
    const size = v.state === 'done' ? 't-word' : v.state === 'idle' && /^\d/.test(v.total ?? '') ? 't-total' : v.state === 'first' ? 't-title-big' : 't-title';
    if (!total.classList.contains(size)) total.className = `timer-total ${size}`;
    show(plan.el, v.segments !== null);
    if (v.segments) plan.set(v.segments, v.planLabel);
    show(note, v.note !== null);
    setText(noteText, v.note ?? '');
    const away = v.actions.find((a) => a.id === 'go');
    show(go, !!away);
    setText(go, away?.label ?? '');
    renderActions(v.actions);
    if (widget?.supported) buttons.get('widget')?.setAttribute('aria-pressed', String(widget.isOpen()));
    renderStrip(look);

    const key = [session?.id, v.state, ctx.mode()].join('|');
    if (key === wakeKey) return;
    wakeKey = key;
    quiet.wake();
    ctx.changed();
  }

  function renderStrip(look: string): void {
    const open = panels.current();
    const on = session !== null && layout.mode() === 'phone' && !!open && panels.get(open.id)?.el.dataset.cover === 'page';
    show(strip, on);
    const height = on ? '52px' : '';
    if (root.style.getPropertyValue('--strip-h') !== height) root.style.setProperty('--strip-h', height);
    if (!on || !session) return;
    strip.dataset.look = look;
    const word = session.paused ? 'Paused' : session.block.kind === 'break' ? 'Break' : 'Focus';
    setText(stripDigits, view?.digits ?? '');
    setText(stripText, look === 'plain' ? session.taskName : word);
    stripOpen.setAttribute('aria-label', `Back to the garden. ${word}, ${digits.getAttribute('aria-label')}`);
    const name = session.paused ? 'Resume' : 'Pause';
    if (stripAct.getAttribute('aria-label') === name) return;
    stripAct.setAttribute('aria-label', name);
    stripAct.dataset.act = name.toLowerCase();
    stripAct.replaceChildren(fragment(ICONS[session.paused ? 'play' : 'pause']));
  }

  // ── sizes: after layout and before the paint, so nothing is measured twice ──────────────
  /** how far the text goes, from the block's left edge: a long name is wider than the block */
  function textWidth(): number {
    const { left } = block.getBoundingClientRect();
    return Math.max(0, ...[who, rename.el, digits, total, plan.el, note].filter((x) => !x.hidden).map((x) => x.getBoundingClientRect().right - left));
  }
  let shape = '';
  function shapeWash(look: string): void {
    const key = `${layout.mode()} ${look}`;
    if (key === shape) return;
    shape = key;
    const reach = washReach(layout.mode(), look);
    if (reach.x !== Infinity) wash.style.setProperty('--reach-x', `${reach.x}px`);
    wash.style.setProperty('--reach-y', `${reach.y}px`);
    wash.style.setProperty('--wash-mask', washMask(reach));
  }
  function measure(): void {
    if (el.hidden || layout.mode() === 'phone') return;
    const height = window.innerHeight;
    const width = `${Math.ceil(textWidth())}px`;
    if (wash.style.getPropertyValue('--text-w') !== width) wash.style.setProperty('--text-w', width);
    // the Sessions panel stands on the block
    const rise = `${Math.max(220, Math.round(height - block.getBoundingClientRect().top + 16))}px`;
    if (root.style.getPropertyValue('--timer-rise') !== rise) root.style.setProperty('--timer-rise', rise);
  }
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  for (const x of [block, who, note]) sizes?.observe(x);

  // ── life ────────────────────────────────────────────────────────────────────────────────
  let swapped: { plant: string; removed: string } | null = null;
  const onVisible = (): void => void (document.visibilityState === 'visible' && render());
  const offs = [
    bus.on('plant:swapped', ({ plant, removed }) => {
      swapped = { plant: plant.id, removed: getSpecies(removed.speciesId)?.name ?? 'The old plant' };
    }),
    bus.on('session:complete', ({ sessionId, plant, pressed }) => {
      done = { id: sessionId, replaced: swapped?.plant === sessionId ? swapped.removed : null };
      const name = getSpecies((plant ?? pressed)?.speciesId ?? '')?.name ?? 'plant';
      if (!ctx.guest) ctx.announce(SPOKEN.done(name, plant !== null));
    }),
    layout.onChange(render),
    panels.onChange(() => {
      hold('panel', panels.current() !== null);
      render();
    }),
    widget?.onChange?.(render),
  ];
  document.addEventListener('keydown', onKey);
  // "today" may have turned while nobody looked
  document.addEventListener('visibilitychange', onVisible);

  const last = remembered.get();
  if (last && store.get().log.some((e) => e.id === last && e.outcome === 'completed')) done = { id: last, replaced: null };
  if (!opened) remembered.set(null);
  render();

  return {
    el,
    veil,
    strip,
    quiet,
    render,
    state: () => view!.state,
    phase: () => (view!.state === 'done' ? 'done' : timerPhase(session)),
    confirming: () => asking !== null,
    focusTarget,
    raisedRect() {
      const r = block.getBoundingClientRect();
      const transform = getComputedStyle(block).transform;
      const lowered = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0;
      return { x: r.x, y: r.y - lowered, width: Math.max(r.width, textWidth()), height: r.height };
    },
    dispose() {
      ask(null);
      for (const off of offs) off?.();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
      sizes?.disconnect();
      quiet.dispose();
      root.style.removeProperty('--strip-h');
      root.style.removeProperty('--timer-rise');
      for (const x of [el, veil, strip]) x.remove();
    },
  };
}
