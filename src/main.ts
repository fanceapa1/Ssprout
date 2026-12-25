import './style.css';
import { createGardenAudio } from './audio';
import { installAudioDebug } from './audio/debug';
import { addAmbience, createDaylightSource } from './ambience';
import { accountsOn } from './account/flags';
import { createSpeedClock, realClock, type Clock } from './core/clock';
import { createSessionController } from './core/controller';
import { createScheduler } from './core/schedule-controller';
import { createEventBus } from './core/events';
import { entropySeed } from './core/rng';
import { createSaver, loadState, type StorageLike } from './core/persistence';
import { slotLookup, type SceneryId } from './core/sceneries';
import { createReducer, createStore, inProgressSessions, type GardenState } from './core/state';
import { installCoreDebug } from './dev/core-debug';
import { installDebug, isDev } from './dev/debug';
import { installScheduleDebug } from './dev/schedule-debug';
import { withFixtures } from './dev/fixture-species';
import { createFakeWidget, installUiDebug } from './dev/ui-debug';
import { installPlantsDebug } from './plants/debug';
import { installCameraDebug } from './dev/camera-debug';
import { plantWorldBounds } from './plants/bounds';
import { floraLookup } from './plants/flora';
import { allSpecies, loadPainters } from './plants/registry';
import { createPlantSystem } from './plants/system';
import { setPlantViewSpecies } from './plants/view';
import { createFauna, installFaunaDebug, prefetchCreatures } from './fauna';
import { createRenderer } from './render/renderer';
import { strays } from './render/stray';
import { createGardenView } from './render/view-store';
import { createViewport, WORLD_H, WORLD_W, type Viewport } from './render/viewport';
import { getScenery, hasScenery, sceneries } from './scenery/registry';
import { createSceneryHost } from './scenery/host';
import { installSceneryDebug } from './dev/scenery-debug';
import { gardenScene } from './scene/geometry';
import { createUI } from './ui';
import { prepaintThumbnail } from './scenery/thumbnail';
import { applyUiLight } from './ui/ambient-light';
import { followPaper } from './ui/theme-colour';
import { createTimerSurfaces } from './widget';
import { installServiceWorkerDebug, installWidgetDebug } from './widget/dev';
import { installServiceWorker } from './widget/service-worker';
import { installSceneDebug } from './scene/debug';
import { installPaintCacheDebug } from './paint/debug';
import { paintCache } from './paint/persist';
import { checkPictures } from './paint/sound';
import { nextTask } from './paint/task';
import { onArrival } from './move/channel';
import { ARRIVING } from './move/protocol';
import { startPaintWorkers } from './scene/paint-workers';
import { createPaperSystem, createSceneSystem } from './scene/system';

/** localStorage, or null when the browser blocks it (private mode, disabled storage). */
function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A boot stage mark (`sprout:boot:<name>`): e2e asserts their order (ADR 0232). */
const mark = (name: string) => performance.mark(`sprout:boot:${name}`);

/** After the browser has shown a frame: a frame, then a task (a timer when frames stall, e.g. a background tab). */
function afterPaint(): Promise<void> {
  return new Promise((done) => {
    // no frame comes to a tab that is not showing, and its timers wake once a second
    if (document.hidden) return void nextTask().then(done);
    let fired = false;
    const go = () => {
      if (fired) return;
      fired = true;
      void nextTask().then(done);
    };
    requestAnimationFrame(go);
    setTimeout(go, 100);
  });
}

/**
 * Boot in stages (ADR 0232, docs/ARCHITECTURE.md › Boot order): the landscape starts painting in
 * the first task; the UI comes after the first frame; plants, fauna and ambience only once the
 * landscape is painted, since they stack on top of it; `window.sprout` last.
 */
async function boot(): Promise<void> {
  mark('start');
  // open the paint cache's store before anything else, so the landscape lookup finds it ready (ADR 0228)
  paintCache();
  const canvas = document.querySelector<HTMLCanvasElement>('#garden');
  if (!canvas) throw new Error('missing #garden canvas');

  const params = new URLSearchParams(location.search);
  const dev = isDev(location.search);
  checkPictures();
  // paint workers (ADR 0426) stay off for visitors until the owner's phone is seen to paint right
  if (dev && !params.has('nopaintworkers')) startPaintWorkers((id, part) => {
    const s = hasScenery(id as SceneryId) ? getScenery(id as SceneryId) : null;
    return !!s && (part === s.art || part === s.sky || part === s.light || part === s.geometry);
  });
  const speed = Number(params.get('speed') ?? 1);
  const speedClock = dev ? createSpeedClock(Number.isFinite(speed) && speed >= 0 ? speed : 1) : null;
  const clock: Clock = speedClock ?? realClock;

  const scene = gardenScene;
  // ?dev&fixtures adds the dev-only fx-* species (ADR 0055)
  const species = dev && params.has('fixtures') ? withFixtures(allSpecies()) : allSpecies();
  const speciesById = new Map(species.map((s) => [s.id, s]));
  const getSpecies = (id: string) => speciesById.get(id);
  const isKnownSpecies = (id: string) => speciesById.has(id);
  // each garden's flora (ADR 0250): what its planting sheet lists and a start accepts
  const flora = floraLookup(species, (id: SceneryId) => getScenery(id).flora);
  const storage = browserStorage();
  const loaded = loadState(storage, clock.now(), { isKnownSpecies });
  if (loaded.status === 'recovered') console.warn('[persistence] unreadable garden backed up as', loaded.backupKey, loaded.error);
  if (loaded.warnings.unknownSpecies.length) console.warn('[persistence] unknown species', loaded.warnings.unknownSpecies);
  const saver = storage
    ? createSaver(storage, { onError: (e) => console.warn('[persistence] save failed', e) })
    : null;
  if (__TAKES_GARDENS__) onArrival(() => (saver?.cancel(), location.reload()));
  addEventListener('pagehide', () => saver?.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saver?.flush();
  });

  const slots = slotLookup((id) => (hasScenery(id) ? getScenery(id).geometry.slots : []));
  const reducer = createReducer({ getSpecies, getSlot: slots.get, grows: flora.grows });
  const store = createStore(loaded.state, reducer, (next) => saver?.schedule(next));
  // painters load per species (ADR 0348): those the sessions and the herbarium show, during the first paint
  const shown = (s: GardenState) => [...inProgressSessions(s).map((x) => x.speciesId), ...s.pressed.map((p) => p.speciesId)];
  const paintersShown = loadPainters(shown(loaded.state));
  store.subscribe((next) => void loadPainters(shown(next)));
  const bus = createEventBus();
  // friends see plant seeds, and a clock seed gives the opening time away; ?dev keeps the clock (ADR 0417)
  const seed = dev ? undefined : entropySeed();
  const controller = createSessionController({ store, clock, bus, species, speciesIn: flora.of, slots: slots.of, seed });
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  // the garden on view follows `state.scenery`, switched at runtime (ADR 0243)
  const available = sceneries(params);
  const pickScenery = (id: string) => available.find((s) => s.id === id) ?? available[0]!;
  const initialScenery = pickScenery(store.get().scenery);
  // the garden systems read this: your garden, or someone else's during a visit (ADR 0418)
  const view = createGardenView(store, bus);
  // the UI and the dev hooks read the garden on view at each use (ADR 0244)
  const viewedSlots = () => pickScenery(view.store.get().scenery).geometry.slots;
  let fauna: ReturnType<typeof createFauna> | null = null;
  // the creatures judge their pace at the overview: one beside it, in a dragged or close view, may be fast (ADR 0427)
  const restless = (v: Viewport) => strays(fauna?.sim?.list() ?? [], v.visible, renderer.baseViewport.visible);
  const renderer = createRenderer({ canvas, store: view.store, bus: view.bus, clock, scene, scenery: initialScenery, reducedMotion, restless });
  const sceneryHost = createSceneryHost({ store, view, renderer, getScenery: pickScenery });
  // one daylight for every system that paints or behaves with it (docs/systems/daylight.md)
  const daylight = createDaylightSource();
  // the whole garden is painted at once, also what the mount crops: a drag, a pinch or a session shows it (ADRs 0444, 0448)
  const mount = canvas.getBoundingClientRect();
  const { visible } = createViewport(mount.width, mount.height);
  const cropped = Math.max(WORLD_W - visible.w, WORLD_H - visible.h);
  const sceneSystem = createSceneSystem({ art: initialScenery.art, invalidate: (layer) => renderer.invalidate(layer), showSlots: dev && params.has('slots'), daylight, draft: !(dev && params.has('nodraft')), ...(cropped > 1 ? { margin: cropped } : {}) });
  void renderer.add(createPaperSystem());
  void renderer.add(sceneSystem);
  renderer.start();
  // resolves once a landscape shows: from the paint cache, or a first visit's draft
  const landscape = sceneSystem.whenShown();
  void renderer.whenReady().then(() => mark('painted'));
  mark('scene');
  await afterPaint();

  // plants: finished + growing sprites, wither, watering, reflections (docs/systems/plants.md);
  // made now for the UI, drawn from the third stage on
  await paintersShown;
  setPlantViewSpecies(getSpecies);
  const plants = createPlantSystem({ getSpecies, daylight });
  /** every system registered and initialised: what the panels and the service worker wait for */
  let contents!: () => void;
  const gardenAdded = new Promise<void>((done) => (contents = done));
  const gardenReady = () => gardenAdded.then(() => renderer.whenReady());

  // Timer surfaces: worker ticker, tab title/favicon, notifications (asked inside session:start),
  // the floating widget (docs/systems/widget.md).
  const surfaces = createTimerSurfaces({ controller, store, bus, clock });
  // the caching worker registers after the first paint, on idle; a lazy chunk that a deploy
  // removed reloads the page once (ADR 0230, docs/systems/widget.md)
  const sw = installServiceWorker({ afterPaint: gardenReady() });
  // scheduled sessions tick on the same worker, so a background tab notices them (ADR 0174)
  const scheduler = createScheduler({ store, clock, bus, ticker: surfaces.internals.ticker });

  // UI over the canvas (docs/systems/ui.md).
  const audio = createGardenAudio({ bus, getState: store.get, clock, scenery: initialScenery.sound });
  store.subscribe((next) => audio.setScenery(pickScenery(next.scenery).sound));
  const fakeWidget = dev && params.get('widget') === 'fake' ? createFakeWidget() : null;
  const uiTime = Number(params.get('uitime'));
  const uiRoot = document.querySelector<HTMLElement>('#ui')!;
  let covered = false;
  const drawOverview = (target: HTMLCanvasElement) => {
    // no frame runs under a phone's page, so a painting stays half faded in: a still frame ends the fade
    if (covered) renderer.renderOnce();
    return sceneSystem.detailStats().world && renderer.drawOverview(target);
  };
  const ui = createUI({
    root: uiRoot,
    controller,
    store,
    bus,
    clock,
    getSpecies,
    slots: viewedSlots,
    habitatWords: () => pickScenery(store.get().scenery).habitatWords,
    sceneries: available.map(({ id, name, blurb, still, prepaint }) => ({ id, name, blurb, still, prepaint })),
    sceneryFade: () => renderer.sceneryFade(),
    opening: sceneryHost.opening,
    // a phone's first painting is a strip: wait until the scene has extended it to the world;
    // the Gardens cards keep what they draw, so never a visited garden (ADR 0418)
    drawOverview: (target) => !view.visit.isVisiting() && drawOverview(target),
    paintOverview: (id, w, h, yieldTo, thumb) => {
      prefetchCreatures(id); // that garden's creatures come with its pre-paint (ADR 0346)
      return prepaintThumbnail(sceneSystem, pickScenery(id), w, h, yieldTo, thumb);
    },
    viewport: () => renderer.viewport,
    audio,
    widget: fakeWidget ?? surfaces.widget,
    isKnownSpecies,
    reducedMotion,
    timeScale: dev && Number.isFinite(uiTime) && params.has('uitime') ? uiTime : 1,
    schedules: scheduler,
    // the camera over the garden: gestures, focus on the growing plant, plant cards (docs/systems/camera.md)
    camera: {
      camera: renderer.camera,
      hitTest: (p, tolerance) => plants.hitTest(p, tolerance),
      follows: () => !view.visit.isVisiting(),
      emphasize: (id) => plants.setEmphasis(id),
    },
    whenGardenReady: gardenReady,
  });
  plants.connectPlacement(ui.placement);
  // nothing is drawn while a phone page covers the garden (ADR 0224)
  ui.onCover((now) => {
    covered = now;
    renderer.setVisible(!now);
  });
  // the page has stepped back during a session: the garden may too (ADR 0427)
  ui.quiet.onChange(() => renderer.ease(ui.quiet.state() === 'faded'));
  mark('ui');

  // what stacks on the landscape, a task each, once it is painted
  await landscape;
  mark('landscape');
  await afterPaint();
  void renderer.add(plants);
  mark('plants');
  await afterPaint();
  fauna = createFauna({ species: getSpecies, daylight });
  void renderer.add(fauna);
  mark('fauna');
  await afterPaint();

  // the ambience and `window.sprout` share the last task: e2e sees the dev API whole, with every
  // system registered
  if (speedClock) {
    installDebug({ store, renderer, clock: speedClock });
    installAudioDebug(audio);
    installCoreDebug({ store, controller, clock: speedClock, species, speciesIn: flora.of, slots: slots.of, saver: saver ?? undefined, isKnownSpecies });
    installUiDebug({ ui, clock: speedClock, widget: fakeWidget, viewport: () => renderer.viewport, slots: viewedSlots });
    installWidgetDebug({ surfaces, controller, store, bus });
    installServiceWorkerDebug(sw);
    installSceneDebug(sceneSystem, { ...scene, get slots() { return viewedSlots(); } });
    installSceneryDebug({ store, view, host: sceneryHost, available, fade: () => renderer.sceneryFade(), draw: drawOverview });
    installPlantsDebug(plants);
    installFaunaDebug(fauna);
    installPaintCacheDebug();
    installScheduleDebug({ store, scheduler, clock: speedClock, ui, species: flora.of, slots: slots.of });
    installCameraDebug({
      renderer,
      ui,
      slots: viewedSlots(),
      // a small plant's box at the slot (PLANT_SIZES.small)
      boundsForSlot: (slotId) => {
        const slot = viewedSlots().find((s) => s.id === slotId);
        return slot ? plantWorldBounds({ size: { w: 86, h: 86 }, anchor: { x: 0.5, y: 0.92 } }, slot) : null;
      },
      plantBounds: (id) => plants.plantBounds(id),
      whenDetail: async () => {
        await sceneSystem.whenPainted();
        await plants.ready();
        // the light plate's detail paints in idle callbacks, a phase at a time
        for (let i = 0; i < 300 && ambience.lightDetail() && !ambience.lightDetail()!.ready; i++) await new Promise((r) => setTimeout(r, 20));
      },
    });
  }
  if (dev && params.has('paintinfo')) void import('./dev/paint-info').then((m) => m.showPaintInfo(window.sprout!, canvas));
  const ambience = addAmbience(renderer, { dev: speedClock !== null, daylight, scenery: initialScenery, edge: dev && params.get('edge') === 'paper' ? 'paper' : 'none' });
  mark('ambience');
  contents();
  // the time-of-day wash eases in once the landscape is painted (never on bare paper), and the
  // DOM slips and paper dabs follow the garden's light from then on (ADR 0121)
  ambience.revealLightAfter(landscape);
  void landscape.then(() => ambience.onLight((grade) => (applyUiLight(uiRoot, grade), followPaper(uiRoot))));
  mark('done');
  // the account layer (ADR 0408); the env test lets the bundler drop the import without an API URL
  if (import.meta.env.VITE_API_URL && accountsOn(location)) {
    const stage = { view, whenReady: () => sceneryHost.whenReady(), draw: drawOverview };
    void import('./account').then((m) => m.start({ store, clock, dev: speedClock !== null, stage }));
  }
}

// a task of its own: the modules' evaluation and the boot's first stage do not add up;
// a garden on its way from the old address comes in before anything reads the storage (docs/systems/move.md)
void nextTask()
  .then(() => (__TAKES_GARDENS__ && ARRIVING.test(location.hash) ? import('./move/arrive-page').then((m) => m.receive()) : undefined))
  .catch((error: unknown) => console.warn('[move] nothing was taken in', error))
  .then(boot);
