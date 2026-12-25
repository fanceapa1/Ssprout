import './fonts.css';
import './theme/index.css';
import './shell/shell.css';
import { hasBreaks } from '../core/plans';
import { startPrefill, type StartPrefill } from '../core/schedule';
import { clampGoalMinutes } from '../core/session';
import type { TipId } from '../core/tips';
import { accountsOn } from '../account/flags';
import { reserveAccountRoom } from './account/room';
import type { SceneryId } from '../scenery/ids';
import type { GuestGarden, UIContext } from './context';
import { createCalendarPanel } from './calendar-panel';
import { h } from './dom';
import { accountTipFacts, createGardenDataView, offerAccountHost } from './garden-data';
import { createGardensSection, gardensPanel } from './gardens-section';
import { createTipsView } from './hints';
import { ICONS } from './icons';
import { createMore } from './more';
import { canNotify } from './notifications';
import { createOpeningNotice } from './opening';
import { createPlacement } from './placement';
import { createPlantCard, type PlantCard } from './plant-card';
import { createPlantLabels } from './plant-labels';
import { createPreviewCache } from './previews';
import { prewarmPictures, progressPanel, showPlant } from './progress';
import { pressedView } from './progress/pressed';
import { createQuietLine } from './quiet-line';
import { SPOKEN } from './session/announce';
import { createStartFlow } from './session/begin';
import { createKeepAwake } from './session/keep-awake';
import { createSessions } from './session/sessions';
import { createTimer } from './session/timer';
import { createGardenName } from './shell/garden-name';
import { createLayout } from './shell/layout';
import { createNav, GARDEN, type NavItem } from './shell/nav';
import { createPanels } from './shell/panels';
import { createSoundView, createSpeaker, soundPanel, toggleBell } from './sound-mixer';
import './sound-mixer.css';
import { createStage } from './stage';
import { createStageCamera } from './stage-camera';
import { createStartPanel, PLANT_VIEW } from './start-panel';
import { createTips, type Tips } from './tips';
import type { PlantingDraft, UI, UIDeps, UIMode, UIState } from './types';

export type { Panel, PanelDef, PanelHost, PanelView } from './shell/panels';
export type {
  AudioIntegration,
  NotificationIntegration,
  PlacementHighlight,
  PlantingDraft,
  UI,
  UIDeps,
  UIStage,
  UIState,
  WidgetIntegration,
} from './types';
export { browserNotifications } from './notifications';
export { renderPlantPreview } from './previews';

/**
 * The app over the garden (docs/systems/ui.md, ADR 0440): the painting is mounted on a page of
 * paper (ADR 0448); round it stand the garden's name, the navigation, the timer and, over the page, one panel at a time. This file is
 * the only place that puts them together: each panel is one `panels.add` below, the timer one mount.
 * The session controller is the only API it drives.
 */
export function createUI(deps: UIDeps): UI {
  const { root, controller, store } = deps;
  root.classList.add('ui', 'ui-root', 'paper');
  const whenIdle = (fn: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));

  const stageEl =
    deps.stage ??
    root.querySelector<HTMLElement>('.stage') ??
    (() => {
      const el = h('section.stage', { 'aria-label': 'Your garden' });
      root.prepend(el);
      return el;
    })();
  const stage = createStage(stageEl, stageEl.querySelector<HTMLCanvasElement>('canvas'));
  const gardenReady = deps.whenGardenReady?.() ?? null;

  let timeScale = deps.timeScale ?? 1;
  let mode: UIMode = 'garden';
  let guest: GuestGarden | null = null;
  const openers = new Map<HTMLDialogElement, HTMLElement | null>();
  const closing = new Map<HTMLDialogElement, ReturnType<typeof setTimeout>>();
  const live = h('div.visually-hidden.ui-live', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  let liveTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  // made last, wanted from the first `changed()` on
  let tips: Tips | null = null;
  let plantCard: PlantCard | null = null;
  const holds = new Map<string, () => void>();

  // ── the shell ───────────────────────────────────────────────────────────────────────────
  const layout = createLayout(root);
  const coverListeners = new Set<(covered: boolean) => void>();
  const topEnd = h('div.shell-end');
  const panels = createPanels({
    root,
    layout,
    painted: gardenReady,
    // not the strip: it is the timer of a phone's pages
    garden: () => [stageEl, timer.el, gardenName.el, topEnd],
    bars: () => [nav.el, topEnd],
    onCover: (covered) => {
      for (const fn of [...coverListeners]) fn(covered);
    },
  });

  const draft: PlantingDraft = {
    taskName: '',
    goalMinutes: clampGoalMinutes(store.get().settings.lastGoalMinutes),
    planId: null,
    speciesId: null,
    slotId: null,
  };

  const allDialogs = (): HTMLDialogElement[] => [...root.querySelectorAll<HTMLDialogElement>('dialog[data-dialog]')];

  const ctx: UIContext = {
    deps,
    layout,
    panels,
    previews: createPreviewCache(deps.getSpecies),
    announce(text) {
      live.textContent = '';
      if (liveTimer !== null) clearTimeout(liveTimer);
      liveTimer = setTimeout(() => (live.textContent = text), 40);
    },
    mode: () => mode,
    setMode(next) {
      if (mode === next) return;
      mode = next;
      root.dataset.mode = next;
      syncPlacing();
      renderTimer();
      if (next !== 'garden') {
        labels.hide();
        plantCard?.close({ restoreFocus: false });
      }
      ctx.changed();
      if (next === 'garden') line.check();
    },
    changed: () => {
      hold('plant card', plantCard?.isOpen() ?? false);
      tips?.schedule();
    },
    delay: (ms) => Math.max(0, ms * timeScale),
    openDialog(dialog, opener) {
      for (const d of allDialogs()) if (d !== dialog && d.open) closeNow(d);
      const t = closing.get(dialog);
      if (t !== undefined) {
        clearTimeout(t);
        closing.delete(dialog);
        dialog.classList.remove('is-closing');
      }
      if (!dialog.open) {
        openers.set(dialog, opener ?? (document.activeElement as HTMLElement | null));
        dialog.showModal();
      }
      syncDialogs();
      ctx.changed();
    },
    closeDialog(dialog) {
      if (!dialog.open || closing.has(dialog)) return;
      if (deps.reducedMotion) return closeNow(dialog);
      dialog.classList.add('is-closing');
      closing.set(
        dialog,
        setTimeout(() => closeNow(dialog), 360),
      );
      syncDialogs();
      ctx.changed();
    },
    openDialogs: () => allDialogs().filter((d) => d.open && !closing.has(d)).map((d) => d.dataset.dialog!),
    get guest() {
      return guest;
    },
    setGuest(next) {
      guest = next;
      labels.hide();
      plantCard?.close({ restoreFocus: false });
      renderTimer();
      ctx.changed();
      line.check();
    },
  };

  function closeNow(dialog: HTMLDialogElement): void {
    const t = closing.get(dialog);
    if (t !== undefined) clearTimeout(t);
    closing.delete(dialog);
    dialog.classList.remove('is-closing');
    if (dialog.open) dialog.close();
    syncDialogs();
  }

  /** `html.has-sheet` while a dialog is open (the toasts read it), and the controls stay meanwhile. */
  function syncDialogs(): void {
    const open = ctx.openDialogs().length > 0;
    document.documentElement.classList.toggle('has-sheet', open);
    hold('dialog', open);
  }
  root.addEventListener('close', () => syncDialogs(), true);

  // ── the timer block and Sessions ───────────────────────────────────────────────────────────
  const openSessions = (opener?: HTMLElement | null) => panels.open('sessions', { opener });
  const sessions = createSessions(ctx, { panels, start: (opener) => openPlanting(opener) });
  panels.add(sessions.def);
  const timer = createTimer(ctx, {
    layout,
    panels,
    start: (opener, from) => openPlanting(opener, from && startPrefill(from)),
    sessions: openSessions,
  });
  const { quiet } = timer;
  const awake = createKeepAwake({ running: () => timer.phase() === 'focus' || timer.phase() === 'break' });
  function renderTimer(): void {
    timer.render();
    awake.sync();
    sessions.render();
  }
  /** keep the controls while the person has something open (the timer holds them for a panel) */
  function hold(reason: string, on: boolean): void {
    if (on === holds.has(reason)) return;
    if (on) return void holds.set(reason, quiet.hold(reason));
    holds.get(reason)!();
    holds.delete(reason);
  }
  quiet.onChange(() => ctx.changed());
  panels.onChange(() => ctx.changed());

  // ── the garden's own parts ────────────────────────────────────────────────────────────────
  const start = createStartPanel(ctx, draft, layout, {
    chooseSpot: () => {
      ctx.setMode('placement'); // before closing, so the panel's close keeps this mode
      panels.close({ restoreFocus: false });
      syncPlacing();
      placement.open();
    },
    closed: () => {
      if (mode === 'planting') ctx.setMode('garden');
    },
  });
  const placement = createPlacement(ctx, draft, {
    begin: () => begin(),
    back: () => {
      placement.close();
      // not through `openPlanting`: that would drop a planned session's name and link
      ctx.setMode('planting');
      panels.open('start', { opener: lastOpener?.isConnected ? lastOpener : timer.focusTarget(), view: PLANT_VIEW });
    },
  });
  const line = createQuietLine(ctx);
  const labels = createPlantLabels(ctx, stage.canvas);
  // the camera: zoom controls and gestures, focus on the growing plant, plant cards (ADRs 0162–0168)
  plantCard = deps.camera ? createPlantCard(ctx) : null;
  const stageCamera =
    deps.camera && plantCard ? createStageCamera(ctx, {
          stage,
          integration: deps.camera,
          card: plantCard,
          labels,
          placement: placement.highlight,
        })
      : null;
  let gardenShows = !gardenReady;
  void gardenReady?.then(() => (gardenShows = true));
  /** the view follows the session, once there is a painting to look at (docs/systems/camera.md) */
  const followView = () => {
    if (gardenShows && !disposed) stageCamera?.follow(timer.state());
  };

  // the start panel's previews are painted ahead in a worker (ADR 0222): after the garden's first
  // paint, on an idle moment, and again when a Start control is pointed at or focused
  const warmPreviews = () => {
    if (!disposed) start.prewarm();
  };
  void gardenReady?.then(() =>
    whenIdle(() => {
      warmPreviews();
      if (!disposed) prewarmPictures(ctx);
    }),
  );
  const warmOnIntent = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('[data-act="start"], [data-act="another"]')) warmPreviews();
  };
  root.addEventListener('pointerover', warmOnIntent);
  root.addEventListener('focusin', warmOnIntent);

  // ── panels: one `add` each ───────────────────────────────────────────────────────────────
  panels.add(start.def);
  panels.add(
    progressPanel(ctx, {
      openPlant: showPlant({ deps, close: () => panels.close({ restoreFocus: false }), openCard: (id) => stageCamera?.openCard(id) ?? false }),
    }),
  );
  const calendar = deps.schedules
    ? createCalendarPanel(ctx, { scheduler: deps.schedules, layout, startNow: (o, opener) => openPlanting(opener, startPrefill(o)) })
    : null;
  if (calendar) panels.add(calendar.def);

  const gardens = deps.sceneries && deps.sceneries.length > 1 ? createGardensSection(ctx, deps.sceneries) : null;
  if (gardens) {
    panels.add(gardensPanel(gardens));
    coverListeners.add((covered) => gardens.setCovered(covered));
    if (gardenReady) void gardenReady.then(() => !disposed && gardens.start());
    else gardens.start();
  }
  const sound = createSoundView(ctx);
  const speaker = createSpeaker(ctx);
  const data = createGardenDataView(ctx);
  const more = createMore(ctx, { gardens, sound, data, tips: createTipsView(ctx), awake, pressed: () => pressedView(ctx) });
  panels.add(soundPanel(sound));
  panels.add(more.panel);

  // ── bars ──────────────────────────────────────────────────────────────────────────────────
  const nameOf = (id: SceneryId) => deps.sceneries?.find((s) => s.id === id)?.name ?? 'garden';
  const gardenName = createGardenName({ name: nameOf(store.get().scenery), panels, panel: gardens ? 'gardens' : null, chevron: ICONS.down });
  const navItems: NavItem[] = [
    { id: GARDEN, label: 'Garden', icon: ICONS.garden, in: ['phone'] },
    { id: 'progress', label: 'Progress', icon: ICONS.progress },
    ...(calendar ? [{ id: 'calendar', label: 'Calendar', icon: ICONS.calendar }] : []),
    { id: 'sound', label: 'Sound', icon: ICONS.soundOff, in: ['desk', 'rail'] },
    { id: 'more', label: 'More', icon: ICONS.more },
  ];
  const nav = createNav({ items: navItems, panels, layout });
  nav.el.querySelector<HTMLElement>('[data-panel="sound"]')!.dataset.anchor = 'sound';
  topEnd.append(speaker.el);
  let navMuted: boolean | null = null;
  function renderBars(): void {
    setNameOfGarden();
    const muted = store.get().settings.muted;
    if (muted === navMuted) return;
    navMuted = muted;
    nav.setIcon('sound', muted ? ICONS.soundOff : ICONS.sound);
  }
  const setNameOfGarden = () => gardenName.setName(nameOf(store.get().scenery));

  /** choosing a spot: everything but the garden and its bar steps back */
  function syncPlacing(): void {
    const placing = mode === 'placement';
    for (const el of [timer.el, gardenName.el, nav.el, topEnd]) el.inert = placing;
  }

  // what a switch to another garden shows while it is painted, on the stage and its card (ADR 0429)
  const opening = deps.opening
    ? createOpeningNotice(deps.opening, { nameOf, announce: ctx.announce, delay: ctx.delay, onChange: (p, shown) => (gardens?.setOpening(p, shown), ctx.changed()), onOpened: closeGardens, onGone: () => (line.check(), ctx.changed()) })
    : null;
  /** the Gardens panel, or More's view of it, stays until the chosen garden is there */
  function closeGardens(): void {
    const at = panels.current();
    if (at?.id === 'gardens' || at?.views.includes('gardens')) panels.close();
  }

  // ── tips ──────────────────────────────────────────────────────────────────────────────────
  const resolveAnchor = (anchor: string, id: TipId): HTMLElement | HTMLElement[] | null => {
    if (guest) return null;
    if (anchor === 'garden') return id === 'swap' ? placement.firstSwapMarker() : placement.isOpen() ? placement.bar : null;
    // the way to the bell's switch: Sound in the bar, More on a phone, else where there is room for the words;
    // beside the switch itself they would say nothing new
    if (anchor === 'bell') {
      if (root.querySelector('.shell-panel .sound-bell')?.getClientRects().length) return null;
      return ['[data-ui="nav"] [data-panel="sound"]', '[data-ui="nav"] [data-panel="more"]', '.sound-speaker', '.timer-acts button:last-of-type'].flatMap((s) => [...root.querySelectorAll<HTMLElement>(s)]);
    }
    return [...root.querySelectorAll<HTMLElement>(`[data-anchor="${anchor}"]`)];
  };
  tips = createTips(ctx, {
    tipContext: () => ({
      ...accountTipFacts(),
      widgetSupported: !!deps.widget?.supported,
      breaks: controller.recommendPlans(draft.goalMinutes).some((p) => p.id === draft.planId && hasBreaks(p)),
      notificationsSupported: canNotify(deps),
      swapAvailable: placement.isOpen() ? placement.firstSwapMarker() !== null : undefined,
    }),
    resolve: resolveAnchor,
    moment: () => {
      const { phase, session: s, timeline } = controller.status();
      return { phase, session: s?.id ?? null, block: timeline?.blockIndex ?? 0 };
    },
    act: (id) => {
      if (id !== 'bell') return;
      toggleBell(ctx);
      sound.render();
      ctx.announce('The bell is on.');
    },
  });

  // ── the page, in the tab order ────────────────────────────────────────────────────────────
  stage.layer.append(line.el, labels.el, placement.layer, placement.bar);
  if (opening) stage.layer.append(opening.el);
  if (stageCamera && plantCard) stage.layer.append(plantCard.el);
  stageEl.after(gardenName.el, h('div.shell-top', {}, stageCamera?.controls ?? null, nav.el, topEnd), timer.el, timer.strip);
  if (stage.canvas) stage.canvas.after(timer.veil);
  else stageEl.prepend(timer.veil);
  root.append(tips.el, live);
  root.dataset.mode = mode;
  const wireDialog = (d: HTMLDialogElement): void =>
    d.addEventListener('close', () => {
      const opener = openers.get(d);
      openers.delete(d);
      if (opener?.isConnected && !opener.closest('[inert]') && ctx.openDialogs().length === 0 && mode === 'garden') {
        opener.focus({ preventScroll: true });
      }
      ctx.changed();
      if (mode === 'garden') line.check();
    });
  // the account UI's way in (ADR 0425); gone from the default build
  if (import.meta.env.VITE_API_URL && accountsOn(location)) {
    reserveAccountRoom(root);
    const addDialog = (el: HTMLDialogElement): void => (root.append(el), wireDialog(el));
    offerAccountHost({ ctx, root, panels, topEnd, addDialog, dataBody: data.el });
  }

  // ── flows ─────────────────────────────────────────────────────────────────────────────────
  let lastOpener: HTMLElement | null = null;
  const startFlow = createStartFlow(deps, draft);
  /** Open the start panel; `prefill` from a planned session (ADR 0173). */
  function openPlanting(opener?: HTMLElement | null, prefill?: StartPrefill): void {
    // new plants go into your own garden: home first (ADR 0419)
    if (guest) void guest.goHome();
    if (!startFlow.prepare(prefill)) {
      // up to three grow at once: say so and offer to switch instead (ADR 0156)
      openSessions(opener);
      return;
    }
    lastOpener = opener ?? null;
    ctx.setMode('planting');
    panels.open('start', { opener });
  }

  function begin(): void {
    const started = startFlow.begin();
    if (!started) return;
    if (!canNotify(deps)) controller.retireTip('keep-open');
    placement.close();
    ctx.setMode('garden');
    ctx.announce(SPOKEN.planted(started.plantName, started.minutes));
    // keyboard users land on the running session's first control, not on <body>
    renderTimer();
    timer.focusTarget()?.focus({ preventScroll: true });
  }

  // Store listeners must not call the controller synchronously (dispatches inside a delivery are
  // queued), so state changes are coalesced into one microtask refresh.
  let refreshQueued = false;
  const refresh = () => {
    refreshQueued = false;
    if (disposed) return;
    if (mode !== 'garden' && startFlow.overtaken()) {
      // a session started or switched elsewhere (widget, dev tools, import): step out of planting
      if (panels.current()?.id === 'start') panels.close();
      placement.close();
      ctx.setMode('garden');
    }
    gardens?.refresh();
    renderTimer();
    followView();
    renderBars();
    more.render();
    speaker.render();
    if (sound.el.isConnected) sound.render();
    calendar?.render();
    line.check();
    ctx.changed();
  };
  const queueRefresh = () => {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(refresh);
  };
  const offs: Array<() => void> = [store.subscribe(queueRefresh)];
  if (deps.schedules) offs.push(deps.schedules.onChange(renderTimer));
  offs.push(
    controller.onTick(() => {
      const before = timer.state();
      renderTimer();
      followView();
      if (timer.state() !== before) ctx.changed();
      tips?.tick();
    }),
  );

  // Autoplay policy: wake the soundscape on the first gesture once sound is on (persisted).
  const unlockOnGesture = () => {
    const audio = deps.audio;
    if (!audio || audio.isMuted()) return;
    audio.unlock();
    window.removeEventListener('pointerdown', unlockOnGesture, true);
    window.removeEventListener('keydown', unlockOnGesture, true);
  };
  if (deps.audio) {
    window.addEventListener('pointerdown', unlockOnGesture, true);
    window.addEventListener('keydown', unlockOnGesture, true);
  }

  // Safari on a phone shows a pressed control as pressed only on a page that listens for touches
  const heard = () => {};
  document.addEventListener('touchstart', heard, { passive: true });

  renderBars();
  renderTimer();
  line.check();
  ctx.changed();

  const state = (): UIState => ({
    mode,
    panel: timer.phase(),
    sessions: sessions.state(),
    confirm: timer.confirming() ? 'cancel' : null,
    resting: quiet.state() === 'faded',
    dialogs: ctx.openDialogs(),
    tips: tips?.visible() ?? [],
    markers: placement.isOpen() ? placement.markers() : [],
    line: line.current(),
    plantLabel: labels.current(),
    plantCard: plantCard?.current() ?? null,
    draft: { ...draft },
    calendar: calendar?.peek() ?? null,
    scheduleSheet: calendar?.editorState() ?? null,
  });

  return {
    panels,
    layout,
    quiet,
    onCover: (fn) => (coverListeners.add(fn), () => void coverListeners.delete(fn)),
    gardens: gardens ? { thumbs: () => gardens.thumbs(), settle: () => gardens.settle(), prepaint: () => gardens.prepaint(), prepaintReady: () => gardens.prepaintReady() } : null,
    stage: { el: stage.el, onZoomGesture: (fn) => stage.onZoomGesture(fn) },
    calendar: calendar?.api ?? null,
    placement: placement.highlight,
    state,
    refresh: () => refresh(),
    previewsReady: () => start.previewsReady(),
    setTimeScale(scale) {
      timeScale = Math.max(0, scale);
    },
    showPlantLabel: (p) => labels.showAt(p),
    camera: stageCamera
      ? {
          openCard: (id) => stageCamera.openCard(id),
          closeCard: () => plantCard?.close(),
          setAutoFocus: (on) => stageCamera.setAutoFocus(on),
          state: () => stageCamera.state(),
        }
      : null,
    dispose() {
      disposed = true;
      document.documentElement.classList.remove('has-sheet');
      for (const off of offs) off();
      awake.dispose();
      document.removeEventListener('touchstart', heard);
      window.removeEventListener('pointerdown', unlockOnGesture, true);
      window.removeEventListener('keydown', unlockOnGesture, true);
      root.removeEventListener('pointerover', warmOnIntent);
      root.removeEventListener('focusin', warmOnIntent);
      timer.dispose();
      start.dispose();
      placement.dispose();
      more.dispose();
      sound.dispose();
      nav.dispose();
      gardenName.dispose();
      calendar?.dispose();
      panels.dispose();
      layout.dispose();
      stage.dispose();
      tips?.dispose();
      line.dispose();
      labels.dispose();
      opening?.dispose();
      stageCamera?.dispose();
      plantCard?.dispose();
      gardens?.dispose();
      root.replaceChildren();
    },
  };
}
