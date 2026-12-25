import type { Clock } from '../core/clock';
import type { SoundSceneryId } from '../core/soundscape';
import type { SessionController } from '../core/controller';
import type { EventBus } from '../core/events';
import type { OccurrenceRef } from '../core/schedule';
import type { OpeningSource } from '../scenery/opening';
import type { Scheduler } from '../core/schedule-controller';
import type { CalendarState } from './calendar';
import type { CalendarView } from './calendar-model';
import type { ScheduleSheetState } from './schedule-editor';
import type { Store } from '../core/state';
import type { Habitat, SpeciesDef } from '../plants/types';
import type { SceneryId } from '../scenery/ids';
import type { ThumbSource } from '../scenery/thumbnail';
import type { AnyCanvas } from '../paint';
import type { Camera } from '../render/camera';
import type { Pt, Rect, Viewport } from '../render/viewport';
import type { Slot } from '../scene/geometry';
import type { SessionsState } from './session/sessions';
import type { Quiet } from './session/quiet';
import type { Layout } from './shell/layout';
import type { PanelHost } from './shell/panels';

/**
 * Contracts between the DOM UI (`src/ui`) and the rest of the app. See docs/systems/ui.md.
 */

/**
 * Optional floating-timer integration, provided by the widget task (`src/widget`).
 * When passed to `createUI` and `supported` is true, the corner menu shows a "floating timer"
 * button that calls `open()` (from the click, so it counts as a user gesture) and retires the
 * `widget` tip.
 */
export interface WidgetIntegration {
  /** Document Picture-in-Picture (or equivalent) is available in this browser. */
  readonly supported: boolean;
  /** Open the floating timer. Called synchronously inside the button's click handler. */
  open(): void | Promise<void>;
  /** Whether the floating timer is currently open (drives the button's pressed state). */
  isOpen(): boolean;
  /** Optional: call `fn` whenever the widget opens or closes. Returns an unsubscribe. */
  onChange?(fn: () => void): () => void;
}

/** The slice of `GardenAudio` (src/audio) the UI needs. */
export interface AudioIntegration {
  getScenery?(): SoundSceneryId;
  onSceneryChange?(fn: () => void): () => void;
  /** Create/resume the AudioContext — must run inside a user gesture. */
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** Ring the session bell once (ADR 0453), after `unlock()`. */
  playCue?(cue: 'rest'): void;
}

export type NotificationAnswer = 'granted' | 'denied' | 'default';

/** Asking for notification permission on the first Begin (SPEC §2). Injected for tests. */
export interface NotificationIntegration {
  readonly supported: boolean;
  /** Current browser permission. */
  permission(): NotificationAnswer;
  /** Ask (must be called from the Begin click). */
  request(): Promise<NotificationAnswer>;
}

/** A plant under a point, as the plant system reports it (src/plants/system.ts › PlantHit). */
export interface PlantHitInfo {
  /** the plant id, or the session id of a seedling */
  id: string;
  kind: 'finished' | 'growing';
  speciesId: string;
  slotId: string;
  box: Rect;
}

/**
 * The camera over the garden (ADRs 0160–0168), as the stage's controls, gestures and the plant
 * card use it. `main.ts` passes the renderer's camera and the plant system's hit-test.
 */
export interface CameraIntegration {
  camera: Camera;
  /** front-most plant painted at a world point, with `tolerance` world units of slack */
  hitTest(world: Pt, tolerance: number): PlantHitInfo | null;
  /** false while someone else's garden is on view: a session at home does not move the camera (ADR 0418) */
  follows?(): boolean;
  /** draw every plant but this session's pale, or none (null): `PlantSystem.setEmphasis` */
  emphasize?(id: string | null): void;
}

export interface UIDeps {
  /**
   * The page (`#ui`): the garden stage, the bars, the timer, the panels and the fixed layers (tips,
   * dialogs). The UI root class and the garden-light custom properties live on it.
   */
  root: HTMLElement;
  /**
   * The garden stage: the element holding the canvas (`#stage`). Defaults to `root`'s `.stage`;
   * without one, a stage is created at the top of `root`.
   */
  stage?: HTMLElement;
  controller: SessionController;
  /** read-only use + `state/replace` for imports (core.md › Persistence) */
  store: Store;
  bus: EventBus;
  clock: Clock;
  getSpecies(id: string): SpeciesDef | undefined;
  /** the viewed garden's slots (placement markers, framing, labels); re-read on every use */
  slots(): readonly Slot[];
  /** the viewed garden's words for each habitat ("in the plunge pool"); default: the Japanese garden's */
  habitatWords?(): Readonly<Record<Habitat, string>>;
  /** the gardens to choose from in the Gardens panel (without: no panel) */
  sceneries?: readonly GardenChoice[];
  /** how much of the last garden still covers the stage while switching, 0–1 (stills skip it) */
  sceneryFade?(): number;
  /** the garden being opened (the scenery host's, ADR 0429); without it nothing is shown */
  opening?: OpeningSource;
  /** draw the garden on view at the overview framing for a Gardens thumbnail (`renderer.drawOverview`, ADR 0285) */
  drawOverview?(target: HTMLCanvasElement): boolean;
  /**
   * pre-paint a garden not on view into the paint cache, in slices that await `yieldTo`, and with
   * `thumb` hand back its thumbnail (`prepaintThumbnail`, ADRs 0285, 0339)
   */
  paintOverview?(id: SceneryId, w: number, h: number, yieldTo: () => Promise<void>, thumb: boolean): Promise<AnyCanvas | null>;
  /** the renderer's current viewport (`() => renderer.viewport`); re-read on every reposition */
  viewport(): Viewport;
  audio?: AudioIntegration;
  widget?: WidgetIntegration;
  notifications?: NotificationIntegration;
  isKnownSpecies?(id: string): boolean;
  reducedMotion?: boolean;
  /** Multiplies every UI delay (idle fade, fauna line). Dev/tests only; default 1. */
  timeScale?: number;
  /**
   * Scheduled sessions (src/core/schedule-controller.ts): with it the UI has a
   * Calendar panel, shows the waiting card and links a session started from it (ADRs 0173–0177).
   */
  schedules?: Scheduler;
  /** zoom controls, gestures, focus on the growing plant and plant cards (without: none) */
  camera?: CameraIntegration;
  /**
   * Resolves once the garden's first frame is painted (`renderer.whenReady()`): the planting
   * sheet's previews are painted ahead after it, on an idle moment (ADR 0222). Without it they
   * are painted ahead only when a Start control is pointed at or focused. Panels mount
   * after it too (docs/systems/ui.md › The shell); without it, at once.
   */
  whenGardenReady?(): Promise<unknown>;
}

/** What the renderer may draw in-canvas while the gardener is choosing a spot. */
export interface PlacementHighlight {
  active: boolean;
  speciesId: string | null;
  slots: Array<{ id: string; x: number; y: number; occupied: boolean }>;
  /** slot under the pointer / keyboard focus */
  focused: string | null;
  /** the spot chosen for the new plant (before Begin) */
  selected: string | null;
}

/** What the gardener is putting together in the planting sheet (kept across Back). */
export interface PlantingDraft {
  taskName: string;
  goalMinutes: number;
  planId: string | null;
  /** the plan the person pressed; without one, or where it is not offered, the time decides (ADR 0450) */
  chosenPlan?: string | null;
  speciesId: string | null;
  slotId: string | null;
  /** the scheduled occurrence this start was prefilled from (linked on Begin, ADR 0173) */
  link?: OccurrenceRef | null;
}

export type UIMode = 'garden' | 'planting' | 'placement';

/** Snapshot for tests (`window.sprout.ui.state()`). */
export interface UIState {
  mode: UIMode;
  /** the timer block's state */
  panel: 'idle' | 'focus' | 'break' | 'paused' | 'longPause' | 'done';
  /** the sessions in progress listed under the controls (ADR 0156) */
  sessions: SessionsState;
  /** the timer's end question */
  confirm: 'cancel' | null;
  /** the controls have faded (quiet.ts) */
  resting: boolean;
  /** open dialogs by name (the account's) */
  dialogs: string[];
  /** visible tooltip ids */
  tips: string[];
  /** placement marker slot ids */
  markers: string[];
  /** quiet line currently shown at the top (completion or fauna arrival) */
  line: string | null;
  /** finished-plant label currently shown (hover) */
  plantLabel: string | null;
  /** the plant card that is open: the plant (or seedling's session) id */
  plantCard: { id: string; kind: 'finished' | 'growing' } | null;
  /** the planting draft */
  draft: PlantingDraft;
  /** the calendar (null without schedules) */
  calendar: CalendarState | null;
  /** the schedule editor */
  scheduleSheet: ScheduleSheetState | null;
}

/** The garden stage, as later features (the camera) see it. */
export interface UIStage {
  readonly el: HTMLElement;
  /** the wheel and the trackpad pinch over the garden */
  onZoomGesture(fn: (e: WheelEvent) => void): () => void;
}

export interface UI {
  /** the panels over the garden: `ui.panels.add({ id, title, size, mount })` */
  readonly panels: PanelHost;
  readonly layout: Layout;
  /** the fade of the controls while studying */
  readonly quiet: Quiet;
  /** a phone page covers the whole garden (true), or no longer: nothing needs drawing meanwhile */
  onCover(fn: (covered: boolean) => void): () => void;
  /** the Gardens panel (null with one garden): where each thumbnail comes from, and its readiness */
  readonly gardens: {
    thumbs(): Array<{ id: SceneryId; source: ThumbSource }>;
    settle(): Promise<void>;
    /** the pre-paint of the gardens not on view (ADR 0339) */
    prepaint(): { state: string; reason: string | null };
    prepaintReady(): Promise<void>;
  } | null;
  readonly stage: UIStage;
  /** the Calendar panel's view (null without a scheduler): what it shows, its view, its day */
  readonly calendar: { state(): CalendarState; setView(view: CalendarView): void; go(date: string | number): void } | null;
  readonly placement: {
    current(): PlacementHighlight;
    /** called whenever markers appear/disappear/move or focus changes */
    subscribe(fn: (h: PlacementHighlight) => void): () => void;
  };
  state(): UIState;
  /** Re-read status/state and re-render (the controller ticks once a second anyway). */
  refresh(): void;
  /** Resolves once every card on the planting sheet shows its species preview (ADR 0222). */
  previewsReady(): Promise<void>;
  setTimeScale(scale: number): void;
  /** show the finished-plant label for the plant at a world point (as a hover would); returns its text */
  showPlantLabel(world: { x: number; y: number }): string | null;
  /** the camera's controls on the stage and the plant card (null without a camera integration) */
  readonly camera: {
    /** open a plant's card (plant or session id) and glide onto it, as a click would */
    openCard(id: string): boolean;
    closeCard(): void;
    /** follow session starts and switches (dev/tests; default on) */
    setAutoFocus(on: boolean): void;
    state(): { touchAction: string; cursor: string; autoFocus: boolean };
  } | null;
  dispose(): void;
}

/** A garden the Gardens panel offers (ADR 0244). */
export interface GardenChoice {
  id: SceneryId;
  name: string;
  blurb: string;
  /** `Scenery.still` */
  still?: string;
  /** `Scenery.prepaint` */
  prepaint?: boolean;
}
