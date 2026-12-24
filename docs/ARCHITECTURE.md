# Architecture

> Source of truth for module boundaries and shared contracts. If you change a contract,
> update this file in the same commit and add an ADR.

## Stack
- Vite + TypeScript (strict, ES2022, no framework). `npm run dev | build | preview | typecheck | test |
  test:watch | e2e | shots`. Testing layers and conventions: `docs/TESTING.md`.
- Canvas 2D for the garden; plain DOM (+ CSS) for UI overlays.
- Vitest (`src/**/*.test.ts`, jsdom where DOM needed), Playwright (`tests/e2e/*.spec.ts`, Chromium).
- Vite `base: '/Ssprout/'` for GitHub Pages.

## Directory layout
```
src/
  main.ts                 bootstrap: load state, create renderer + systems + UI
  core/                   pure, framework-free, fully unit-tested logic (no DOM, no canvas)
    clock.ts              Clock interface; real clock + dev speed clock (?dev&speed=N)
    rng.ts                seeded RNG (mulberry32) + helpers; string seeds hashed
    events.ts             typed event bus
    state.ts              GardenState types, defaults, createReducer(world)/actions, store
    persistence.ts        localStorage load/save, schema version + migrations, export/import validation
    session.ts            session phases (idle/focus/break/paused), timeline + growth maths, goal clamp, weather,
                          the automatic focus-watering schedule
    session-log.ts        history queries (day/week/month, local calendar) and the v1 back-fill
    schedule.ts           scheduled sessions: the rule + notes model, local-calendar recurrence expansion,
                          due / missed / done status, the start prefill (ADRs 0170–0173)
    schedule-reducer.ts   schedule/* reducers; "only this one" / "this and following" edits as actions
    schedule-controller.ts the scheduler: the API for schedules, the due tick, `schedule:due`
    rewards.ts            tier from minutes, selectable species per total
    plans.ts              study plans: recommendPlans(total), plan validation
    placement.ts          slot compatibility (habitat + size class + site, ADR 0383), swap candidates
    fauna-unlocks.ts      which rows of a scenery's unlock table a garden has unlocked (generic, ADR 0248)
    tips.ts               tooltip registry + seen/retired logic
    controller.ts         session controller: the single API the UI/widget call (no DOM)
    testing.ts            unit-test helpers (fixtures for states and sessions)
  paint/                  watercolour engine (pure canvas drawing utilities) — see docs/systems/paint.md
    persist.ts            persistent paint cache: finished paintings as PNG in IndexedDB (ADR 0227)
    paint-version.ts      build-time only (vite.config.ts): the paint version hash
  scene/                  the static painted landscape, scene geometry, slots — docs/systems/scene.md
  scenery/                the scenery contract, its ids and registry, one folder per scenery
                          (japanese-garden/, waterfall/) — docs/systems/scenery.md
  plants/
    types.ts              SpeciesDef contract (below)
    registry.ts           auto-discovers species via import.meta.glob('./species/*.ts') (not *.test/*.studio);
                          main thread: metadata (`?meta`) + painters per species on demand (ADR 0348)
    painter.ts            lazySpecies / painterReady / loadPainter: a main-thread species' painter chunk
    painters.ts           every species with its painter, eager: the sprite worker's registry
    build-registry.ts     buildRegistry (id = file name, sorted), shared by both
    species/<id>.ts       one file per species, default export SpeciesDef (25 real species)
    species/<id>.test.ts  the species' family suite (lib/suites.ts: smallSuite, shrubSuite, treeSuite)
    notes/<id>.ts         the species' plant-card note, default export { note, in? } (globbed by notes.ts)
    lib/                  shared species helpers (small-*, shrub-*, tree-*)
    sprites.ts            renders + caches plant sprites per instance & growth step (workers, LRU)
    hit-test.ts · notes.ts  painted-pixel hit-test (alpha masks); a note per species for the plant card
    sprite-worker.ts      the module worker that paints sprites
    system.ts             PlantSystem: garden drawables, growth, sway, bloom, wither, watering, reflections
    draw.ts · watering.ts · wither.ts · reflection.ts · highlight.ts · bounds.ts · wind-adapter.ts
    view.ts               renderPlantView (widget, previews) — docs/systems/plants.md
    debug.ts              ?dev hooks (window.sprout.plants, plantsReady)
  fauna/                  creatures (creatures/<kind>.ts, one default-exported def each; one lazy
                          chunk per garden, creatures/sets/, ADR 0346) + FaunaSim + FaunaSystem — docs/systems/fauna.md
  ambience/               session weather (sun/rain/mist), motes, wind field, the daylight (sun times,
                          four phases, the shared source, light plates) — docs/systems/daylight.md
  render/                 Renderer, layers, viewport (world↔screen), camera (zoom/pan over it), System interface, frame loop
  account/                accounts client, its own lazy chunk (flags, api, account-store, sync engine, debug) — docs/systems/accounts.md, sync.md
  ui/                     the page: garden stage overlay (pill, corner tools, markers, labels, zoom chips,
                          plant card), the dock of sections (Study, Your plant, Calendar, Garden tools) and
                          its guiding path, the planting and schedule sheets, tips, herbarium, smooth
                          scroll + scrollbar — docs/systems/ui.md, docs/systems/calendar.md
  widget/                 Document PiP widget, title/favicon fallback, notifications, timer worker,
                          the service worker's registration and preload recovery (service-worker.ts)
  audio/                  procedural Web Audio ambience + chime
  dev/                    ?dev debug API (window.sprout) used by e2e tests: debug.ts (base), core-,
                          camera-, schedule- and ui-debug.ts; fixture species (fx-*, placeholder-sprout
                          for unit tests); fill-garden (addPlants), fill-history (past sessions),
                          local-time (advanceTo)
  studio/                 studio.html page: discovers every *.studio.ts and paints the cards lazily (ADR 0006)
tests/e2e/                Playwright specs + helpers (fixtures.ts, ui-helpers.ts) — docs/TESTING.md
  build/                  build-time only (Node, imported by vite.config.ts): sw-manifest.ts, the
                          service worker's precache manifest (ADR 0229)
scripts/                  shots.ts — capture screenshots to artifacts/ (gitignored) for review
public/sw.js              the service worker: notifications (ADR 0092) and caching (ADR 0230); the
                          build writes its precache list and version into two placeholder lines (ADR 0229)
studio.html               second Vite entry (deployed at /Ssprout/studio.html)
docs/                     SPEC, ARCHITECTURE, ART_DIRECTION, ROADMAP, adr/, systems/, devlog/
```

## World coordinates & viewport
- Logical world is **1600 × 1000** units (`WORLD_W`, `WORLD_H` in `src/render/viewport.ts`).
  All scene geometry, slots and creature positions are in world units.
- Viewport uses **cover** scaling with a focus point (pond centre) so portrait screens crop the
  sides rather than squash, but never shows less than `MIN_VISIBLE_W` = 600 world units of width:
  tall phones get paper above and below instead (ADR 0123). `viewport.worldToScreen(p)`,
  `screenToWorld(p)`, `scale`, `visible` (the world rect on screen).
- Device pixel ratio capped at 2. Static layers are re-rendered on resize (debounced 200 ms).
- **The viewport is the stage, not the window** (ADR 0130): the canvas fills `#stage` (~94 % of
  the window's height under a small margin) and the renderer measures the canvas's own box
  (`getBoundingClientRect`, observed with a `ResizeObserver`). Viewport CSS pixels are stage
  pixels; client (window) coordinates = viewport coordinates + the canvas's client rect, whatever
  the page's scroll.

### Camera (`src/render/camera.ts`, ADRs 0160–0168; docs/systems/camera.md)
The cover viewport is the **overview** (zoom 1). The renderer owns a camera — a pose `{ zoom 1–3,
x, y }` (the world point at the stage's centre) — and `composeView(base, pose)` is an ordinary
`Viewport`. **`renderer.viewport` is the camera's view** (DOM overlays and pointer mapping follow
it); `renderer.baseViewport` the overview; `renderer.camera` the controller (`pose()`, `state()`,
`base()`, `setBase`, `update(dt)`, `glideTo`, `focusRect`, `overview`, `zoomTo`, `zoomBy`, `panBy`,
`settle` (jump to the glide's end), `interrupt`, `setInset`, `onChange`, plus the `CameraView`
below). The pose maths is pure and exported: `overviewPose`, `reachRect`, `clampPose`,
`composeView`, `zoomAbout`, `panBy`, `framePose`, `glidePath`, `easeGlide`, `glideSeconds`
(`MIN_ZOOM` 1, `MAX_ZOOM` 3). Views stay inside `reachRect`: the overview's
rect at zoom 1, widening to it ∪ the world by 1.25×. Glides follow van Wijk & Nuij's zoom-and-pan
path with a breathing ease (cuts under reduced motion); gestures follow their target (τ 75 ms).
```ts
interface CameraView { view(): Viewport; detailView(): Viewport /* glide destination, else the view at rest */;
  readonly detailVersion: number; moving(): boolean; isOverview(): boolean }
```
`SystemContext.viewport` stays the overview (camera moves never re-init a system);
`SystemContext.camera?: CameraView` is live; `FrameInfo.view?` is the view a draw is for. Systems
that keep resolution-dependent caches watch `detailVersion` and repaint for the resting view
(scene, sky, light plate, plant sprites — ADRs 0163, 0165).

## Rendering pipeline (back → front)
| # | Layer | Contents | Redraw |
|---|---|---|---|
| 0 | `background` | the scenery's painting (the garden: sky, hills, far trees, pavilion, banks, pond base, path; the waterfall: far ridge, banks, cliff, ledges, woods, pool, stream, falls, trail); then the daylight sky plate multiplied over it, sun and moon left as paper (ADR 0145); zoomed in and at rest, the scene's detail painting and the sky's detail plate (ADR 0163) | cached twice (ADR 0161): at the overview (blitted as a sub-rect while the camera moves) and at the resting view; rebuilt per resize, when the sky moves, when detail fades in |
| 1 | `underwater` | koi, the waterfall's iwana and yamame, a dipper under water — clipped to the still water | per frame |
| 2 | `waterSurface` | first a motion's `under` (the coast's sea plate and the caique's reflection, ADR 0374); the mirrored daylight sky, water shimmer and glints, reflections (trees, rocks, plants near shore), rain rings, eave drips, water striders, floating leaves; the scenery's motion over its painting (the waterfall's falls, foam and spray, ADR 0282) | per frame (reflections cached; motion sprites sealed once) |
| 3 | `entities` | depth-sorted (by base y): foreground rocks/tufts from scene (+ rim light), plants (cast shadow, plant, rim light — ADR 0146), ground fauna (birds on rocks, frog, heron) | per frame (sprites cached; a creature's sharper set painted in idle time, a sprite at a time for `ArtCache.getParts` sets, every creature's, ADR 0391, 0392; a first appearance waits for its sprites, ADR 0394) |
| 4 | `air` | bees, butterflies, dragonflies, flying birds, swallows, falling leaves, the watering can | per frame |
| 5 | `ambience` | the sun's lifted glaze and leaf glints, rain strokes, mist, light motes | per frame |
| 6 | `lighting` | the daylight light plate: the blended phase plates (grade wash, shadows, crown lights, lamp light) with the moving lights lifted out, a night desaturation glaze (ADRs 0082, 0147); zoomed in, a detail plate with the marks repainted for the view (ADR 0163), in parts of 8 ms per idle callback (ADR 0390); the `?dev&slots` overlay | composite rebuilt when the light moves; one blit per frame |
| 7 | `lights` | living lights left as paper over the night (the fireflies' `Creature.drawLights`); nothing large, no glow fills | per frame |
| 8 | `paper` | static washi grain + vignette over everything (multiply); **screen-fixed**, it does not follow the camera | once per resize |

The renderer (`createRenderer` in `src/render/renderer.ts`) owns the frame loop, the cached
`background`/`paper` canvases (paper is composited with `multiply`) and the depth sort; its API
(`add`, `remove`, `start`, `freeze`, `renderOnce`, `invalidate`, `whenReady`, …) is documented
in `docs/systems/render.md`.

**Off-screen stage** (ADR 0224): `renderer.setVisible(bool)` pauses and resumes the frame loop;
`renderer.visible` reads it. `main.ts` drives it with `renderer.pauseWhenOffscreen(#stage)`, an
IntersectionObserver that resumes 160 px before the stage scrolls back into view. Hidden, no system
is updated or drawn; `renderOnce()`, `freeze()` and resize re-inits still draw. The first frame back
continues from the last one (`dt` clamped to `maxDt`) and rebuilds whatever cache went stale.
Nothing outside the canvas may depend on the frame loop: sessions, the title and favicon, the
widget, notifications and audio run on the clock and the worker ticker, and the dock's sections on
their own `requestAnimationFrame`. A background tab gets no rAF anyway.

Scene systems (`src/scene/system.ts`, docs/systems/scene.md): `createPaperSystem()` draws the
`paper` layer (ADR 0040); `createSceneSystem({ invalidate: renderer.invalidate, showSlots?, daylight? })` paints the
cached `background` (repainted only when the scale changes > 10 %, cross-faded, ADR 0041),
animates `waterSurface` and contributes the boulders and foreground tufts to `entities` with
depth = base y (ADR 0042). With the shared `daylight` it multiplies the phase's painted sky over the
cached painting, lays the mirrored sky on the pond and rims the boulders (ADRs 0145, 0146).

Slot markers, the timer pill, the corner tools and all other controls are **DOM** (accessible,
e2e-clickable: `[data-slot-id="..."]`): on the painting inside the stage overlay, the rest in the
dock below the garden (see Page, stage and dock).

### Boot order (`src/main.ts`, ADR 0232)
The landscape comes first, because everything else is drawn on it. `boot()` is async and runs in
stages. Each stage sets `performance.mark('sprout:boot:<stage>')`, and `tests/e2e/boot-order.spec.ts`
checks their order:

| Mark | Task | What |
|---|---|---|
| `start` → `scene` | the first (after the modules' own) | opens the paint cache's store (`paintCache()`, ADR 0228); starts the paint workers (ADR 0426); state, store, controller, renderer; registers `paper` and `scene`; `renderer.start()`, so the scene looks the landscape up or asks the workers for it |
| `ui` | after a frame | creates the plant system (not registered yet); timer surfaces, service worker, scheduler, audio, `createUI` |
| `landscape` | when a landscape shows | `sceneSystem.whenShown()`: the painting from the cache, or a first visit's draft (ADR 0426) |
| `painted` | later, on its own | the first stage's `renderer.whenReady()`: the painting itself and the paper |
| `plants`, `fauna` | a frame and a task each | `renderer.add(plants)`, then `createFauna` + add |
| `ambience`, `done` | the last | `window.sprout` with every extension (`?dev`), `addAmbience`, the light reveal |

The renderer is made with the scenery on view (`scenery`, from `state.scenery` and the URL flags)
and the scenery host right after it, in the first task (ADR 0243).

Rules:
- The waits are `afterPaint()`: a frame and then a task; only a task in a hidden tab, which gets no
  frames; a 100 ms timer when frames stall.
- `window.sprout` is assigned once, in the last task, after every system is registered. Specs that
  wait for it see the whole API, and `sprout.ready()` covers every system.
- What waited for `renderer.whenReady()` before (the dock's `whenGardenReady`, ADR 0225, and the
  service worker's `afterPaint`, ADR 0230) now waits until the last stage has registered every
  system, and then for `renderer.whenReady()`.
- A new system that draws on the garden is registered in the third stage or later, never before
  the landscape.

### System contract (`src/render/types.ts`)
```ts
export type LayerId = 'background'|'underwater'|'waterSurface'|'entities'|'air'|'ambience'|'lighting'|'paper';
export interface FrameInfo { t: number; dt: number; /* seconds */ now: number; /* epoch ms via Clock */ view?: Viewport /* the view this draw is for */; area?: Rect /* world units: only this part is redrawn (ADR 0427) */ }
export interface Drawable { depth: number; draw(ctx: CanvasRenderingContext2D, f: FrameInfo): void; }
export interface System {
  id: string;
  /** called once and on every resize; may prerender caches at viewport.scale */
  init?(ctx: SystemContext): void | Promise<void>;
  update?(f: FrameInfo): void;
  /** draw directly into a layer (ctx already transformed to world units) */
  draw?(layer: LayerId, ctx: CanvasRenderingContext2D, f: FrameInfo): void;
  /** contribute depth-sorted drawables to the `entities` layer */
  entities?(f: FrameInfo): Drawable[];
  /** nothing it draws now moves fast or fades: when every system is calm, every other frame is drawn (ADR 0427) */
  calm?(): boolean;
  /** not calm, but only for a few small things: a world rect round each, where it was drawn and where it is; null: redraw the whole stage */
  patch?(): readonly Rect[] | null;
  dispose?(): void;
}
export interface SystemContext { viewport: Viewport /* the overview */; camera?: CameraView /* live */; store: Store; bus: EventBus; clock: Clock; scene: SceneGeometry /* = scenery.geometry */; scenery?: Scenery /* on view */; visit?: number /* 0: yours */; reducedMotion: boolean; drawable?(): void /* draw me from now on, though init is still under way (ADR 0426) */; }
```
The renderer sets `ctx` to world units before calling `draw`. Systems never touch the DOM.
`init` runs again after `renderer.setScenery(s)` with the new `scenery` (ADR 0243): a system
compares `ctx.scenery.id` with the one it was built for and rebuilds what belongs to the garden.
`ctx.store` and `ctx.bus` are the garden view's (ADR 0418): someone else's garden during a visit, when
dispatches other than `scenery/view` do nothing and the bus is silent. `ctx.visit` is 0 at home and
changes with whose garden it is; a system that keeps plants or creatures starts over when it does.

## Core contracts

### Core types without the DOM
The API server compiles `src/core` with no DOM library (docs/systems/server.md), so what core
imports, type-only imports included, must not lead to browser code. Core's data types therefore
live in pure modules: `src/plants/species-data.ts` (`Tier`, `Habitat`, `SizeClass`, `Site`,
`SpeciesData`: a species without `draw`, and the fit helpers), `src/render/points.ts` (`Pt`, `Rect`),
`src/scene/geometry.ts` and `src/scene/slots.ts`. `plants/types.ts` re-exports `species-data` and adds
`SpeciesDef = SpeciesData + draw(Painter)`; `render/viewport.ts` re-exports `Pt` and `Rect`. Core
takes `SpeciesData`; every other module keeps importing `SpeciesDef`, `Pt` and `Rect` as before.
`src/core/dom-free.test.ts` fails when core reaches a file outside its list.

### Species (`src/plants/types.ts`)
```ts
export type Tier = 1 | 2 | 3 | 4;
export type Habitat = 'water' | 'shore' | 'meadow' | 'path' | 'back' | 'rock';
export type SizeClass = 'small' | 'medium' | 'large' | 'tree';
export type Site = 'wall' | 'ledge' | 'sea-rock' | 'beach'; // a kind of place inside a habitat (ADR 0383)
export interface SpeciesDef {
  id: string;                 // kebab-case, equals file name
  name: string;               // "Japanese Iris"
  nativeName?: string;        // "Hanashōbu"
  nativeLang?: string;        // BCP 47 of nativeName; nativeLang(def) defaults to 'ja-Latn'
  range: Range;               // where it grows wild and is planted: the sceneries that offer it (ADR 0250)
  tier: Tier;
  habitats: Habitat[];
  sites?: Site[];             // the sites it grows on; a slot with a site takes only species listing it (ADR 0383)
  sizeClass: SizeClass;
  /** sprite box in world units at slot scale 1; anchor = base point as fraction of box */
  size: { w: number; h: number };
  anchor: { x: number; y: number };
  description: string;        // one short poetic line for the reward card
  bloomColor: string;         // hex, for UI swatch, petals, bee targeting
  pollinators: boolean;       // attracts bees/butterflies
  reflect?: boolean;          // default true when habitat includes shore/water
  rimLight?: boolean;         // false: no sunrise/sunset rim light (under water, ADR 0281); default true
  in?: Partial<Record<SceneryId, SpeciesWords>>; // a garden's own native name and line (ADR 0385)
  /** paint the plant into p's canvas (w×h px); base at anchor; growth 0..1 (0 = seedling, 1 = full bloom) */
  draw(p: Painter, rng: Rng, opts: { w: number; h: number; growth: number }): void;
}
```
`sprites.ts` renders each placed plant at growth steps `k / 24` (`GROWTH_STEPS`; finished plants only
step 24), cached per instance seed + step + pixel size (`size × plantScale(slot) × resolution bucket`), painted
in module workers; the garden cross-fades (and morphs) between the two nearest steps, so live growth is
continuous (ADRs 0110–0112). `draw` must be deterministic per (seed, growth, w, h), stay inside its box
and not touch the DOM (it runs in a worker). Runtime sway = horizontal skew (a bend for large plants
and trees) about the base, driven by the garden wind (ADR 0113). Details: `docs/systems/plants.md`.

**Lazy painters (ADR 0348).** In a production build the main-thread registry imports each species as
`species/<id>.ts?meta`: the build (`src/build/species-meta.ts`) answers with the definition minus
`draw`, as JSON, so every field but `draw` must be plain data. Its `draw` runs the species' painter
chunk once `loadPainter(def)` has landed (`painterReady(def)`); before that it throws. The worker
(`painters.ts`), the dev server, Vitest and the `?fixtures` species hold full definitions (always
ready). Main-thread paints wait or hand over: the sprite cache's idle fallback waits for the chunk,
`ensureSync` queues the sprite in the worker (`renderPlantView` then returns false once), previews
return null uncached. `loadPainters(ids)` / `loadAllPainters()` (registry) preload: main.ts loads the
species of in-progress sessions and pressed flowers before the UI is made, and on every state change;
the studio loads all of them.

A species is only added files (ADR 0251, `docs/systems/species-recipe.md`): `species/<id>.ts`,
`species/<id>.test.ts` and `notes/<id>.ts`. `speciesNote(id, sceneryId?)` (`notes.ts`, main thread
only) returns the note's `in[sceneryId]` when it has one, else `note`; null for an unknown id.

**A garden's words (ADR 0385).** A species shared between gardens may give one of them its own
native name and line: `SpeciesWords = { description?: string } & ({ nativeName: string; nativeLang:
string } | {})` (a native name always with its language). `speciesWords(def, sceneryId?)` returns
`{ nativeName, nativeLang, description }`, each the garden's where it gives one, else the species'
own; the language goes with the name it came from. Every card reads it with the plant's garden: the
plant card (the plant's or session's `sceneryId`), Your plant, the herbarium (the pressed flower's)
and the planting sheet (`state.scenery`). The English `name` is one per species.

**Flora** (`src/plants/biomes.ts`, `src/plants/flora.ts`, ADR 0250). The vocabulary is `REALMS`,
`BIOMES` and `CLIMATES` (one line per tag; a new scenery extends them there), and
`Range = { realms; biomes; climates; cultivatedIn? }`. A scenery's profile is
`SceneryBiome = { realm; biomes; climate; cultivated; also?; except? }`. A species is offered when
`!except.includes(id) && (also.includes(id) || (realm ∈ realms && biomes ∩ scenery.biomes ≠ ∅ &&
climate ∈ climates) || (cultivated && realm ∈ cultivatedIn))` (`growsIn(id, range, profile)`).
`floraOf(all, profile)` keeps the registry's order; `floraLookup(all, profileOf)` caches one list
per scenery as `{ of(id), grows(speciesId, id) }`. `EVERYWHERE` is the fixtures' range. The sprite
worker still paints any species by id.

### Plant view (`src/plants/view.ts`, ADRs 0003, 0094, 0220, 0221, 0222)
One species at an arbitrary growth, optionally mid-watering or wilting — used by the widget card,
the planting-sheet previews and the studio (the garden draws through the plant system, with the
same growth steps, watering and wither):
```ts
export interface PlantViewOptions { speciesId: string; seed: number; growth: number; watering: number | null /* 0..1 */; wilt?: number /* 0..1 */; framing?: 'species' | 'growth' }
export function renderPlantView(canvas: HTMLCanvasElement | OffscreenCanvas, opts: PlantViewOptions): boolean; // false: unknown species
// opt-in, never paints a sprite on the main thread (ADR 0221):
export type PlantViewDraw = { state: 'drawn' } | { state: 'pending'; ready: Promise<boolean> } | { state: 'unknown' };
export function drawPlantView(canvas: HTMLCanvasElement | OffscreenCanvas, opts: PlantViewOptions): PlantViewDraw;
export function prewarmPlantView(size: { width: number; height: number }, opts: Pick<PlantViewOptions, 'speciesId' | 'seed' | 'growth' | 'framing'>): Promise<boolean>;
export function plantViewSprites(size: { width: number; height: number }, opts: PlantViewPrewarmOptions): SpriteSpec[]; // what a first frame looks up
export function whenPlantViewsReady(): Promise<void>; // no view sprite queued or in flight
```
Clears the canvas, contains the species with its base at the bottom centre (`plantLayout`) over a soft
ground wash (`framing: 'growth'` frames what has grown instead, up to 8× larger (`MAX_GROWTH_ZOOM`, devlog 25): small thumbnails,
ADR 0189), and draws the same cached growth steps as the garden (`GROWTH_STEPS = 24`, morphing
cross-fade), the painted watering animation (jōro, droplets, damp soil, leaves lift) and the wither
(ADR 0118). `setPlantViewSpecies(fn)` adds species the registry lacks (main passes its `getSpecies`, so
`?fixtures` render). Keep the signature. `renderPlantView` always draws now: a missing lower step is
painted synchronously. The view's cache paints queued sprites in one lazily spawned worker (ADR 0220).
`prewarmPlantView` queues exactly the sprites a later draw of that size looks up, at `PRIORITY.idle`, which
waits while the garden's cache has work. `drawPlantView` draws only from cached sprites and otherwise
returns `pending` with a `ready` promise, leaving the canvas untouched (ADR 0221). The planting sheet
uses only these two (through `src/ui/previews.ts`, ADR 0222).

### Scene geometry & slots (`src/scene/geometry.ts`, `src/scene/slots.ts`)
```ts
export interface Slot { id: string; x: number; y: number; habitat: Habitat; maxSize: SizeClass; scale: number; /* perspective, ~0.55 far … 1.15 near */ site?: Site; }
export interface SceneGeometry {           // one per scenery (ADR 0241)
  pond: Pt[];                 // still water (pond, plunge pool): closed polygon, world units
  waterline: number;          // y used for reflection mirroring (per point: reflect about local shore y)
  streams: Pt[][];            // moving water: no reflections, no striders
  falls: { outline: Pt[]; lip: Pt[]; foot: Pt } | null;
  rocks: { id: string; x: number; y: number; w: number; h: number; perch: boolean }[];
  path: { x: number; y: number; rx: number; ry: number }[]; // stepping stones
  structure: Box | null;      // a building's bounding box (the engawa)
  lights: { id: string; at: Pt; r: number /* reserve radius */ }[]; // night lights (the lantern)
  eave: { a: Pt; b: Pt; ground: number } | null; // where rain drips from, onto `ground`
  slots: Slot[];
  skyBand: { top: number; bottom: number }; // where flying creatures travel
}
pavilionOf(scene): Pavilion | null           // structure + the 'lantern' light: what the engawa's painters take
```

A slot fits a species when its habitat is one of the species', the species is no larger than its
`maxSize`, and, if the slot has a `site`, the species lists that site in `sites` (`isCompatible`,
`fitsSite`; ADR 0383). Only the coast sets sites (its walls, the bastion's ledge, the splash rocks,
the beach); a slot without one takes any species of its habitat, as before.

The Japanese garden's instance is `gardenScene` (`geometry.ts`; its scenery's `geometry`): 52 slots,
11 rocks, 6 stepping stones, the engawa (`structure`), one lantern, the eave (`EAVE`), no streams
and no falls (the engawa stands on the bank, the path winds up to the water — ADR 0122).
`main.ts` still reads `gardenScene` directly until runtime switching (S3).
A slot's `scale` is its own, explicit, and every consumer reads it rather than recomputing it
from y (ADR 0245). In the Japanese garden, and on the waterfall's ground, it is `perspectiveScale(y)`
(0.55 at y 400 → 1.15 at y 960). The waterfall's ledge and cliff-crown slots take the depth of the
cliff they stand on (0.72 → 0.6), since a cliff breaks "scale is linear in y". And
`PLANT_SIZES` gives the canonical plant box per size class at scale 1 — small 86×86 (tier-1
plants draw in a 70-unit design box scaled up, ADR 0125), medium 120×160, large 200×220,
tree 380×460 (`slots.ts`, ADR 0043). **Garden plants are drawn `GARDEN_PLANT_SCALE` (1.25) larger**:
a plant's box is `size × plantScale(slot)` (`plantScale(slot) = slot.scale × 1.25`, ADR 0148) —
`plantWorldBounds` (`src/plants/bounds.ts`) is the one place that computes it; `slot.scale` itself
stays the ground's perspective. Creatures read `w.perspective(y, x)`: a scenery may give its own
(`Scenery.fauna.perspective`, the waterfall's knows the cliff); otherwise a line fitted through the
slots' scales.

### Sceneries (`src/scenery/`, ADRs 0240–0245, 0247, 0248, 0250, 0282, 0283, 0301, 0341, 0372; docs/systems/scenery.md)
```ts
export const SCENERY_IDS = ['japanese-garden', 'waterfall'] as const;  // core/sceneries.ts (ADR 0240); ids.ts re-exports
export type SceneryId = (typeof SCENERY_IDS)[number];
export const DEFAULT_SCENERY: SceneryId = 'japanese-garden';
export interface Scenery {                    // types.ts
  id: SceneryId; name: string; blurb: string; order: number;
  still?: string;                               // a shipped card picture; such a garden is not pre-painted (ADR 0399)
  available(flags: URLSearchParams): boolean;  // all four registered sceneries: always; a scenery in progress hides behind a dev flag
  geometry: SceneGeometry;
  art: SceneArt;                              // seed, painting layout (art.scene = geometry), painters
  sky: ScenerySky;                            // layout (SkyLayout, with its sunSide: ADR 0284), rect, shape(below?), painters, waterAlpha? (per phase, ADR 0372)
  light: LightArt;                            // trees, shrubs, sky, grades? (its own phase grades, ADR 0301), painters?
  painters: Painters<GardenPainters>;         // painters.ts (ADR 0341): { get(): T | null; load(): Promise<T> }, one lazy chunk per scenery
  ambience: SceneryAmbience;                  // dew: Rect[], mistBands, veilTo
  view: SceneryView;                          // focus (portrait crop), pathOut (guiding path origin)
  flora: SceneryBiome;                        // its place in the world: the species it offers (ADR 0250)
  habitatWords: Record<Habitat, string>;      // how the planting sheet and placement name each habitat
  fauna: SceneryFauna;                        // fauna/habitat.ts: unlocks (FaunaTable); water? { still, moving, avoid? }, perches?, stands?, ground?, walls?, regions?, carriers?, perspective?(x, y)
  sound: SoundSceneryId;                      // the sound profile it plays (core/soundscape.ts SCENERIES; ADR 0283)
  motion?: () => Promise<SceneryMotion | undefined>; // moving water over the painting (ADR 0282), its own lazy chunk (ADR 0341): { prepare(): Generator (sprites, in parts); draw(ctx, t, light?) (world units, pure in t and the scene's DaylightState, ADR 0362); under?(ctx, t) (drawn before the mirrored sky and water.ts, ADR 0374) }
  pondSurface?: number;                       // how much of the generic water surface (water.ts: shimmer, rings, glints) plays on its pond: 1 when left out, 0 a still mirror (ADR 0302)
}
getScenery(id): Scenery /* the default when not registered */; hasScenery(id); sceneries(flags?)  // registry.ts
interface GardenPainters {                    // a scenery's painters.ts, the chunk behind `painters` (ADR 0341)
  steps(art, only?): PaintStep[];             // the landscape's paint steps, back to front
  rock?(rock, seed, scale, quality): Generator<void, Sprite>; tuft?(tuft, i, seed, scale, quality): Sprite;
  sky: { paint(p, rng, phase); paintWater(p, rng, phase, box) };
  light: { shadows?(p, rng, scene, shadow, pigment): PaintParts | void; lights?(p, rng, scene, phase): PaintParts | void };  // shadows in parts: ADR 0390
}
```
**Lazy painters (ADR 0341).** Everything that only paints sits in the scenery's `painters.ts`, a
chunk of its own that nothing imports statically. `art.painters`, `sky.painters`, `light.painters`
and `Scenery.painters` are the same handle. `paintScene` awaits `load()` before its first step;
`paintJob`, `paintSceneSync` and `backgroundSteps` need the painters loaded (`get()` not null) and
throw otherwise. The scene system starts the load as soon as the paint cache's index (`has`) says
the landscape or its sprites are missing. The sky and light plates start it on a lookup miss. A
plate drawn before the painters land is drawn without the scenery's marks (empty for the sky, the
grade wash for the light), is neither kept nor stored, and is recomposed once they land. With a
warm paint cache, none of this runs, and the chunk is never requested. The sprite atlas layout
needs only `rockBox` and `tuftBox` (`scene/sprite-boxes.ts`). The studio loads every scenery's
painters before its first card.
The scene system calls `motion()` (it loads the motion's chunk) in `init` unless reduced motion is on, runs `prepare` between
frames like a painting (the first `ready()` waits for it) and draws it on `waterSurface` after the
water, under the light plate. A scenery switch drops it. Only the waterfall has one (its falls,
foam and spray, S9).
The scene system passes `pondSurface` to `createWaterSurface` as `strength`, which scales every
shimmer, ring and glint blit's alpha; at 0 the generic surface draws nothing, while the mirrored
sky and the scenery's motion still draw. Only the oasis sets it (0: its basin is a still mirror
but for the inlet's rings, ADR 0302).
`JAPANESE_GARDEN` (`japanese-garden/index.ts`) and `WATERFALL` (`waterfall/index.ts`, ADR 0245)
are registered, in that order, and both are offered to everyone (S17): `sceneries()` lists both
without any flag, and a new garden opens on `DEFAULT_SCENERY`. The waterfall is complete: its land,
rock, vegetation and water steps, its daylight plates (ADR 0247), its own boulders and its falls in
motion.
`GardenPainters.rock` (a generator returning the `Sprite`, covering `rockBox(rock)`) paints a
scenery's boulders for `geometry.rocks`, and `tuft` its foreground tufts; the sprite pass throws when
a scenery has rocks or tufts and no painter for them. The garden's painters stay in `src/scene/`,
gathered in `japanese-garden/painters.ts`; its folder holds its numbers (`sky.ts`, `ambience.ts`,
`view.ts`), its sky and light data (`art.ts`) and the engawa's light marks (`light.ts`).
The consumers take a scenery's data as an option and default to the Japanese garden's:
`createSkyLight({ sky, scenery })`, `createCastLight(scene, art, seed, { scenery })`,
`createAmbience({ scenery })` / `addAmbience(renderer, { scenery })`, `gradeFor(weights, art.grades)`, `sunDisc(s, sky)`,
`moonDisc(s, sky)`, `stars(n, seed, sky)`, `createWayfinding({ pathOut })`, `DEFAULT_FOCUS`
(= the default scenery's `view.focus`).

**Wildlife** (ADR 0248). A scenery's `fauna.unlocks` is its unlock table, data in
`<id>/fauna.ts` (`JAPANESE_FAUNA`, `WATERFALL_FAUNA`; `scenery/fauna.ts › faunaTable(id)` without the
painting). Rows name creature kinds (`src/fauna/creatures/<kind>.ts`); rows without a module are
skipped. Each garden's creatures load as one lazy chunk (`creatures/sets/creatures-<id>.ts`), and
the fauna system applies a garden only once its set is loaded (ADR 0346). The optional `water`, `perches`, `stands` and `perspective` replace what the fauna sim
would derive from `geometry` (the Japanese garden gives none; the waterfall and the oasis give all
four). `ground` (open patches a walking bird forages over, `GroundSpot`: an ellipse) and `walls`
(upright faces a lizard clings to, `WallFace`: outline, top edge, height) default to none and reach
creatures as `FaunaWorld.ground` / `.walls` (ADR 0304). A `Perch` (`fauna/targets.ts`) is a rock,
stone, ledge, wall coping, basin rim, palm frond, tower top or gate post, and on the coast a tree
limb, jar rim, temple ruin, boat or far crown; it may carry a `slope` (`perchY` follows it), its own
`scale` where what stands there is not at the ground's perspective (a palm crown, a far tower) and
a `carrier` (ADR 0373). `regions` (`Region { id, kind, outline, holes?, scale? }`: shallows, pools,
a far bay, the sky, bark; `inRegion`, and `regionScale` for a far stage's own scale) and `carriers`
(`Carrier { pivot, pose: { dx, dy, angle } }`, a moving body under perches whose animation writes
its pose; `carried(q, c)`) default to none and reach creatures as `FaunaWorld.regions` /
`.carriers`.

**Switching at runtime** (ADR 0243). `src/scenery/host.ts` follows `state.scenery` (only the
sceneries `sceneries(flags)` offers; others read as the first) and calls
`renderer.setScenery(scenery): Promise<void>`. The renderer keeps its last frame over the stage,
sets the focus and the camera's base, cuts the camera to the overview and re-inits every system
with `SystemContext.scenery` (the resize path). Once `whenReady()` resolves the old frame fades
out over `SCENERY_FADE_S` (0.9 s); a cut under reduced motion, frozen, stopped or hidden.
`renderer.scenery` and `renderer.sceneryFade()` (0..1) report it.
`renderer.drawOverview(target): boolean` draws the garden on view at the whole world fitted to
`target` (cover), whatever the camera shows: background, underwater, water surface, entities, the
paper multiplied last. It skips the air, the ambience and the light plate, and returns false
before sizing, while switching or while a system is not ready. The Gardens thumbnails use it (ADR 0285). A session from another
garden that becomes active (start or switch) dispatches `scenery/view` to its garden first, in
the same store dispatch, so the camera's glide to its seedling (ADR 0168) runs after the cut.
The scene takes `art` and `sky`, the ambience its `light` and `ambience` (weather stays global),
plants show `gardenOnView(state, id)`, fauna takes the scenery's `fauna`, resets its residents
and follows that garden's unlocked rows. `main.ts` calls `audio.setScenery(scenery.sound)` when
`state.scenery` changes (ADR 0283), so the sound and the mixer's palette follow the garden on view.

**Visits** (ADR 0418). `createGardenView(home, bus)` (`src/render/view-store.ts`) returns the `store`
and `bus` the renderer and the scenery host read, and `visit: { enter(state, label), leave(),
isVisiting(), current(), id(), subscribe(fn) }`. Everything else keeps the home store.
`renderer.setScenery(scenery, visit = 0)` switches when the scenery or the visit changes. The host
puts the camera back where it was on return. docs/systems/scenery.md › Visits.
The switch under way is `sceneryHost.opening` (`UIDeps.opening`); a `System.required` whose init
fails keeps the old frame, `renderer.sceneryFailed()` is true and the host goes back (ADR 0429).

### State (`src/core/state.ts`, ADR 0003, ADR 0036, ADRs 0150–0154, 0170, 0240, 0402)
Each session is one plant, chosen at start, growing live in its slot. Up to three sessions are in
progress: `session` is the **active** one (the timer, weather, motes, audio and widget follow it),
`waiting` holds the others, all paused, in the order they were left (ADR 0150). Ended sessions go
into the `log` (ADR 0151; only task names can later change through ADR 0219).
**Each scenery has its own garden** (ADR 0240): plants, pressed flowers, seedlings and log entries
carry a `sceneryId`; a slot is `(sceneryId, slotId)`; `scenery` is the garden on view. Sessions,
history, schedules, stats and settings are shared. A session keeps growing in its garden while
another is on view.
**Schema v5 gives merging two devices' gardens what it needs** (ADR 0402): every pressed flower
has an `id`, every session in progress an `activeSince` (the active one always the latest), and a
session a merge could not place is `unplaced` (it holds no spot and completes into `pressed`).
After a merge up to `MAX_IN_PROGRESS` (9) sessions may be in progress; starting needs fewer than 3.
```ts
export type PlanBlock = { kind: 'focus' | 'break'; minutes: number };
export interface StudyPlan { id: string; name: string; blocks: PlanBlock[] } // core/plans.ts
type SceneryId = 'japanese-garden' | 'waterfall' | 'oasis' | 'coast';     // core/sceneries.ts SCENERY_IDS
export interface PlantInstance { id: string /* = session id */; speciesId: string; sceneryId: SceneryId; slotId: string; seed: number;
  plantedAt: number /* session start */; sessionMinutes: number /* total */; taskName: string; completedAt: number; }
export interface PressedFlower { id: string /* unique in pressed: the pressed plant's id; from v4 `pressed-<species>-<seed>-<removedAt>` */;
  speciesId: string; sceneryId: SceneryId; seed: number; plantedAt: number; removedAt: number; taskName: string; }
export type Weather = 'sun' | 'rain' | 'mist';
export interface ActiveSession { id: string; taskName: string; goalMs: number /* total incl. breaks */; plan: StudyPlan;
  speciesId: string; sceneryId: SceneryId; slotId: string; seed: number; displacedPlantId: string | null /* in its garden */;
  startedAt: number; pausedAt: number | null; pausedTotalMs: number; skippedMs: number; weather: Weather;
  waterings: number[] /* watered break block indexes */; focusWaterings: number /* automatic ones done (ADR 0153) */;
  activeSince: number /* last became active: start, switch to, resume (ADR 0402) */;
  unplaced?: true /* set only by a merge: holds no spot, completes into pressed (ADR 0402) */; }
export interface SessionLogEntry { id: string; outcome: 'completed' | 'cancelled'; taskName: string; speciesId: string;
  sceneryId: SceneryId; slotId: string; seed: number; plan: StudyPlan | null /* null: back-filled */; goalMinutes: number; focusedMinutes: number;
  startedAt: number; endedAt: number /* wall clock */; backfilled?: true; }
export interface GardenState {
  version: 5;
  createdAt: number;
  scenery: SceneryId;           // the garden on view (ADR 0240)
  plants: PlantInstance[];      // finished plants only, of every garden
  pressed: PressedFlower[];
  session: ActiveSession | null; // the active session
  waiting: ActiveSession[];     // other sessions in progress, all paused (≤ MAX_SESSIONS − 1; ≤ MAX_IN_PROGRESS − 1 after a merge)
  log: SessionLogEntry[];       // ended sessions, oldest first
  schedules: Schedule[];        // scheduled sessions (core/schedule.ts, ADR 0170); absent in older v2 docs → []
  stats: { totalMinutes: number /* focused */; completed: number; cancelled: number };
  faunaSeen: string[];          // creature ids already announced; outside the Japanese garden `<scenery>:<id>`
  tips: Record<string, 'seen'>; // retired tips
  settings: { muted: boolean; lastGoalMinutes: number; notifications: 'unasked' | 'granted' | 'denied';
    soundscape?: SoundscapeSettings /* core/soundscape.ts, ADR 0213; absent → original living-garden mix */ };
}
```
`Store` = `{ get(): GardenState; dispatch(action): void; subscribe(fn): unsub }` where
`fn(state, prev, action)`. `createStore(initial, reducer, onChange?)`: `onChange` runs on every
state change before subscribers (the persistence hook — every dispatch persists, debounced).
A reducer returning the same reference means "no change" (no notifications). Dispatches made
from inside a listener are queued and applied after the current delivery (ADR 0011).
Reducers are pure and live in `core/`.

The app reducer is `createReducer(world)` with
`ReducerWorld = { getSpecies(id): { habitats, sites?, sizeClass, tier } | undefined; getSlot(sceneryId, slotId): { id, habitat, maxSize, site? } | undefined; grows?(speciesId, sceneryId): boolean }`
so `session/start` can enforce the earned tier, slot compatibility and the garden's flora (core never imports
`src/scenery`: `main.ts` injects `slotLookup(id => registered ? getScenery(id).geometry.slots : [])` and
`floraLookup(species, id => getScenery(id).flora).grows`). `grows` is checked only at `session/start`:
loading, importing and plants already in a garden are never checked against it (ADR 0250); `reducer` is
`createReducer()` (no world: any species/slot accepted). **Invalid actions are no-ops returning the
same reference** (ADR 0030). Every rule is listed in `docs/systems/core.md`.

#### Actions
Every impure input (time, ids, seeds, weather) is carried in the action, so reducers stay pure and
deterministic. `type Action =`

| type | payload | meaning |
|---|---|---|
| `session/start` | `id, taskName, goalMinutes, plan, speciesId, sceneryId?, slotId, seed, now, weather` | plant a seedling in `sceneryId`'s garden (default `state.scenery`) and make it the active session, `activeSince = now` (fewer than 3 in progress; plan sums to the total; species tier ≤ earned; the garden grows it (`world.grows`); compatible slot of that scenery not held by another session there; that garden's occupant becomes `displacedPlantId`; sets `settings.lastGoalMinutes`); the previous active one moves to `waiting`, paused at `now`, keeping its `activeSince` |
| `session/switch` | `id, now` | the waiting session `id` becomes active and resumes (its wait goes into `pausedTotalMs`, `activeSince = now`); the active one waits, paused |
| `session/pause` | `now` | pause the active session (focus or break); `activeSince` unchanged |
| `session/resume` | `now` | resume it; adds the paused span to `pausedTotalMs`; `activeSince = now` |
| `session/rename` | `id, taskName` | rename an in-progress session or finished garden plant, normalizing the task name and updating the matching log entry; unknown ids and unchanged names are no-ops; time, growth, species and statistics are preserved |
| `session/water` | `blockIndex, now` | water the active session's current break (once) |
| `session/focusWater` | `now` | record the automatic focus waterings now due (`focusWaterings = dueFocusWaterings`) |
| `session/skipBreak` | `now` | skip the rest of the current break (`skippedMs +=` remainder) |
| `session/cancel` | `now, id?` | (default: the active session) seedling withers, displaced plant stays, `stats.cancelled++`, a `cancelled` log entry; the others untouched |
| `session/complete` | `now, id?` | plan finished → finished plant (id = session id) in the session's garden, displaced plant (or anything in that garden's slot) → `pressed` (flower id = the plant's id, made unique by `uniquePressedId`), a `completed` log entry; nothing else resumes. An `unplaced` session's plant goes straight to `pressed` and the spot's plant stays |
| `scenery/view` | `id` | show another garden (a known id other than the current one); sessions untouched |
| `tip/retire` | `id, reason?` | mark a tip as seen; `reason` `'used'` (default) or `'dismissed'` (its ×, ADR 0211) is not stored |
| `settings/update` | `patch: Partial<Settings>` | merge settings |
| `fauna/seen` | `id` | creature announced (the key `faunaSeenKey(scenery, id)`) |
| `state/replace` | `state` | import / load a whole state |
| `state/reset` | `now` | fresh default state |
| `sync/apply` | `state` | the sync engine's merged garden (another device or tab), applied like `state/replace` but an outside change: listeners may skip planting animations and camera glides; only `src/account/sync.ts` dispatches it, always with a validated state (ADR 0409) |
| `schedule/add` | `schedule` | add a validated schedule (new id) — ADR 0170 |
| `schedule/update` | `id, patch` | edit the whole rule (notes on dates it no longer has are dropped) |
| `schedule/remove` | `id` | remove a schedule |
| `schedule/note` | `id, date, note \| null` | replace one occurrence's note (skip, let pass, linked session, overrides) |
| `schedule/split` | `id, date, newId, now, patch` | "this and following": end the series before `date`, a new one from it — ADR 0171 |

Types exported alongside: `Settings`, `GardenStats`, `Action`, `ActionType`, `Reducer<S, A>`,
`Listener<S, A>`, `Store`, `createStore`, `createDefaultState(now)`, `STATE_VERSION` (5),
`DEFAULT_GOAL_MINUTES`, `MAX_SESSIONS` (3), `MAX_IN_PROGRESS` (9), `createReducer`, `reducer`, `ReducerWorld`, `mergeSettings`,
`logEntry`, `uniquePressedId(base, taken)` (`base`, else `base-2`, `base-3` …), and the selectors `inProgressSessions(state)` (oldest start first), `canStartSession`
(fewer than `MAX_SESSIONS`), `lastLeftSession`, `sessionsIn(state, sceneryId)`, `heldSlotIds(state, sceneryId)` (unplaced sessions hold none), `plantsIn(state, sceneryId)`.
`core/sceneries.ts`: `SCENERY_IDS`, `SceneryId`, `DEFAULT_SCENERY`, `isSceneryId`, `SlotsOf<S>`,
`slotLookup(of) => { of, get(sceneryId, slotId) }`, `slotsOfAny`. Wildlife (`core/fauna-unlocks.ts`):
`FaunaUnlock { id, kind, variant?, rule, arrival, announce, unlocked(counts), boost? }`, `FaunaTable`;
`unlockedFauna(state, lookup, sceneryId, table)` (the rows that garden's plants unlock),
`newlyArrived(state, lookup, sceneryId, table)`, `faunaRow(table, id)`, `gardenCounts`,
`faunaSeenKey(sceneryId, id)`, `faunaSeenIn`. The tables live with the sceneries (ADR 0248); core
imports neither `src/fauna` nor `src/scenery`.

### Session log (`src/core/session-log.ts`, ADR 0151)
`state.log` is the history for the calendar: oldest first, appended by the reducer on
complete and cancel. Pure queries over it: `entriesBetween(log, { from, to }, { outcome? })`
(half-open ranges; an entry is in a range when its `[startedAt, endedAt)` span overlaps it),
`dayRange(t)`, `weekRange(t, weekStartsOn = 1)`, `monthRange(t)` (local calendar),
`entriesOnDay | entriesInWeek | entriesInMonth(log, t, q?)`, `dayKey(t)` (`YYYY-MM-DD`),
`groupByDay(entries)` (by start day), `focusedMinutes(entries, q?)`, `backfillLog(plants)`.

### Scheduled sessions (`src/core/schedule*.ts`, ADRs 0170–0174)
A schedule is **a rule plus per-occurrence notes**; occurrences are never stored.
```ts
type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly';
interface OccurrenceNote { skipped?: true; dismissed?: true; sessionId?: string; name?: string; time?: string;
  lengthMinutes?: number | null; planId?: string | null }
interface Schedule { id; name /* ≤ 40 */; date /* local YYYY-MM-DD, first occurrence */; time /* local HH:MM */;
  lengthMinutes: number | null /* null: chosen at start */; planId: string | null /* needs a length */;
  repeat: Repeat; until: string | null /* exclusive */; notes: Record<string /* date */, OccurrenceNote>; createdAt }
interface Occurrence { key /* scheduleId@date */; scheduleId; date; at; end; name; time; lengthMinutes; planId; repeat;
  first: boolean; note: OccurrenceNote | null }
type OccurrenceStatus = 'upcoming' | 'due' | 'missed' | 'dismissed' | 'started' | 'done' | 'ended';
```
**Recurrence contract** (pure, `schedule.ts`): `occursOn(rule, date)`, `occurrenceOn(s, date)` (notes
applied; null when skipped), `expandSchedule(s, range)` / `expandSchedules(list, range)` (occurrences
whose `[at, end)` overlaps the half-open range, by start; local wall time, calendar-day steps, DST-safe),
`occurrenceStatus(o, { now, inProgress, log })` (derived, never stored), `dueUntil(o)` (= `at` +
length (30 when open) + 30 min, ADR 0172), `viewOccurrences`, `dueOccurrences`, `nextOccurrence`,
`startPrefill(o)` (ADR 0173), validation (`scheduleProblem`, `noteProblem`, `lengthPlanProblem`,
`makeSchedule`), local-calendar helpers (`parseDate`, `localTime`, `addDays`, `weekdayOf`, `daysBetween`,
`timeOfDay`). Edits: `planEdit(s, date, edit, 'this' | 'following', ids)` and `planRemove(s, date, scope)`
return the `schedule/*` actions (`schedule-reducer.ts`, table in ADR 0171).

**Scheduler** (`createScheduler({ store, clock, bus, ticker?, seed? })`, `schedule-controller.ts`) — the
API the calendar, the waiting card and `?dev` use: `add(input) => Schedule | null`, `edit(ref, edit, scope)`,
`remove(ref, scope)`, `dismiss(ref)`, `link(ref, sessionId)`, `get(ref)`, `occurrences(range)`, `due()`,
`next()`, `check()`, `onChange(fn)` (the due set changed with time), `onTick(fn)`, `setTicker`, `setSeed`,
`dispose()` (`ref = { scheduleId, date }`). It ticks while any schedule exists (main gives it the widget's
Web Worker ticker) and emits `schedule:due` once per occurrence per page.

### Study plans (`src/core/plans.ts`, ADR 0036)
`recommendPlans(totalMinutes): StudyPlan[]` — 2–4 plans (only `unbroken` below 30 min), each summing
exactly to the total and ending with focus; `unbroken` always first; plans with the same blocks are
offered once. Ids: `unbroken`, `pomodoro`, `long-focus`, `deep-work`, `two-deep`. Also `findPlan`,
`planProblem` (sum, ends with focus, positive blocks), `focusMinutes`, `planMinutes`, `hasBreaks`,
`unbrokenPlan`.

### Session maths (`src/core/session.ts`)
Session time `elapsedMs(s, now) = max(0, (pausedAt ?? now) − startedAt − pausedTotalMs)`; plan
position `planPositionMs = min(goalMs, elapsed + skippedMs)`; complete when `elapsed + skippedMs ≥
goalMs`. All time comes from the injected `Clock` — never `Date.now()` directly.
```ts
export interface SessionTimeline { elapsedMs: number /* plan position */; blockIndex: number; block: PlanBlock;
  blockElapsedMs: number; blockRemainingMs: number; totalRemainingMs: number; focusDoneMs: number;
  focusTotalMs: number; growth: number /* focusDone ÷ focusTotal */; progress: number; watered: boolean; complete: boolean }
export function sessionTimeline(s: ActiveSession, now: number): SessionTimeline;
```
Automatic focus watering (ADR 0153): `focusWateringTimes(seed, focusTotalMs)` (focused-time offsets,
seeded 4–10 min apart, none in the last minute), `dueFocusWaterings(s, now)`, `nextFocusWateringIn(s, now)`.
Also: `sessionPhase(state, now)` (of the active session) → `'idle' | 'focus' | 'break' | 'paused'`, `remainingMs`, `progress`,
`growth`, `pausedFor`, `isLongPause` (≥ 30 min), `completionTime`, `blockStartMs`, `clampGoalMinutes`
(10–180, step 5), `normalizeTaskName` (≤ 40 chars, empty → "Study session"), `pickWeather(rng)`
(sun .6 / rain .25 / mist .15), `formatClock(ms)`. Tiers: `tierForMinutes`, `selectableSpecies`
(`core/rewards.ts`).

### Session controller (`src/core/controller.ts`, ADRs 0032, 0036, 0150–0153, 0240)
`createSessionController({ store, clock, bus, species, speciesIn? /* sceneryId => its flora; default every species */, slots? /* sceneryId => Slot[], or the default scenery's list */, ticker?, seed? })` is the **single
API the UI and widget use**: `start({ taskName, goalMinutes, planId?, speciesId, sceneryId?, slotId }) => boolean`
(the new session becomes active; the active one waits), `pause()`, `resume()`, `rename(id, taskName)`, `switchTo(id)`,
`water()`, `skipBreak()`, `cancel(id?)`, `check()`, `nextFocusWatering()`, `recommendPlans(min)`,
`selectableSpecies(min, sceneryId?) => { species, locked, requiredMinutes, earned }[]` (that garden's flora, default the one on view; tiers stay global),
`placementOptions(speciesId, sceneryId?) => { slot, occupiedBy? }[]` (that garden, default the one on view; held slots left out; `[]` for a species it does not grow),
`showScenery(id)`, `retireTip(id, reason = 'used')`, `updateSettings(patch)`, `announceFauna(id, sceneryId?)`,
`status() => { phase, session, timeline, pausedForMs, longPause, sessions, canStart, maxSessions }`
(`sessions`: every session in progress, oldest first, as `{ session, sceneryId, timeline, active, running,
pausedForMs, lastLeft }`; `phase`/`session`/`timeline`/`longPause` are the active session's),
`onTick(fn)`, `setTicker(t)`, `setSeed(s)`, `dispose()`. The action methods (`pause` … `announceFauna`)
return `boolean` (false = nothing changed). It supplies time/ids/seeds/weather, emits the bus events
(including block transitions of the active session and the automatic focus watering), completes due
sessions on every tick and once at creation (closed-app completion), and retires tips automatically.
It ticks **only while an active session exists** (waiting ones are paused).
`Ticker = { start(tick): stop }` (default `createIntervalTicker`, 1 s). Full table in
`docs/systems/core.md`.

### Persistence (`src/core/persistence.ts`, ADRs 0033–0034, 0154, 0213, 0240, 0402)
Key `studysprout:v1` (stable; the document's `version` drives `MIGRATIONS`). Schema v5, plain JSON;
`MIGRATIONS = { 1: migrateV1toV2, 2: migrateV2toV3, 3: migrateV3toV4, 4: migrateV4toV5 }`, each
`(doc, { now? }) => doc` (`migrate(raw, { now })`; `loadState` and `importState` pass their `now`)
(v1 → v2: the v1 session stays the active
one, `waiting: []`, `log` back-filled from the plants; v2 → v3: only the version, ADR 0213; v3 → v4:
`scenery` and every plant, pressed flower, session and log entry tagged `'japanese-garden'`, ADR 0240;
v4 → v5: pressed ids `legacyPressedId(f)` (`pressed-<speciesId>-<seed>-<removedAt>`, `-2`, `-3` … in
list order on a collision), `activeSince` = `startedAt` for waiting sessions and
`derivedActiveSince(session, waitingStarts, now)` for the active one, ADR 0402).
Validation: a `sceneryId`/`scenery` must be in `SCENERY_IDS` (absent → the Japanese garden); one plant
and one placed seedling per `(sceneryId, slotId)` (`unplaced` sessions hold none); at most
`MAX_IN_PROGRESS` sessions in progress; pressed ids unique (absent → derived as the migration does);
`activeSince` finite (absent → derived); sound levels missing a layer read as 0 (`readSoundscape`). `loadState(storage,
now, opts)` never throws (`fresh | loaded | migrated | recovered | unavailable`; corrupt data is
copied to `studysprout:corrupt:<ts>`). `createSaver(storage)` debounces saves (300 ms; `main.ts`
flushes on `pagehide` and when the page becomes hidden). `exportState`/`exportFileName`/`importState` (typed errors; unknown species
kept and flagged).

### Events (`src/core/events.ts`)
`session:start | session:pause | session:resume | session:switch | session:cancel | session:break |
session:focus | session:water | session:complete | plant:placed | plant:swapped | fauna:arrived |
tip:retired | settings:changed | schedule:due`. Payloads are typed in `EventMap`: `'session:break' | 'session:focus':
{ blockIndex, sessionId }`, `'session:water': { blockIndex, sessionId, auto }` (`auto`: the automatic
focus watering, ADR 0153), `'session:start': { session, pausedId? }` (`pausedId`: the session that now
waits), `'session:pause': { sessionId, at, reason? }` (`'user'` or `'switch'`), `'session:resume' |
'session:cancel': { sessionId, at }`, `'session:switch': { from, to, at }` (after the pause/resume it
implies; `from` null when nothing was active), `'session:complete': { sessionId, plant, unplaced?, pressed? }` (an unplaced session, ADR 0402, has no plant: `plant` is `null`, `unplaced` is `true` and `pressed` is the flower that went straight to the herbarium; ADR 0424), `'plant:placed': { plant }`
and `'plant:swapped': { plant, removed }` (both on completion of a placed session; swapped first; neither follows an unplaced one), `'fauna:arrived': { id, sceneryId }`,
`'tip:retired': { id, reason }` (`'used' | 'dismissed'`, ADR 0211), `'settings:changed': { settings }`, `'schedule:due': { occurrence }` (an
`OccurrenceView` whose time has come, from the scheduler's tick, ADR 0172). `fauna:arrived` is emitted by the fauna
system the first time a newly unlocked creature is actually in view in a garden (ADRs 0120, 0248); the UI's
quiet line announces it in that garden's words and records it there with
`controller.announceFauna(id, sceneryId)`, which emits it again with the same payload.
`createEventBus()` → `{ on, once, off, emit, clear }`; `on` returns an unsubscribe function;
delivery is synchronous to a snapshot of handlers; a throwing handler does not stop the others.

### Clock & Rng (`src/core/clock.ts`, `src/core/rng.ts`)
`Clock = { now(): number }`; `realClock`; `createSpeedClock(speed, base?)` (anchored at
creation, `setSpeed(n)` without jumps, `advance(ms)` dev jump — ADR 0035); `createManualClock(t)` for tests.
`createRng(seed: number | string)` → `{ seed, next, range, int, pick, shuffle, gaussian, chance,
fork(label) }`. `int` is inclusive; `shuffle` returns a copy; `fork` derives from the stream's
*seed* + label, not its position (ADR 0012).

### Wind field (`src/ambience/wind.ts`, ADR 0083)
```ts
export function wind(t: number, x: number, y: number, boost?: number /* 0..1 */): { sway: number /* -1..1, + = toward +x */; gust: number /* 0..1 */ };
export function windBoost(phase: SessionPhase): number; // focus 1, break 0.5, else 0
```
Pure, fixed seed (`createWind(seed)` for others); gust fronts travel toward +x. Plants use `sway`
for their skew; fauna could use both (not wired). Ambience/lighting dev hooks and internals:
`docs/systems/ambience.md` (`setTime`, `setWeather`, `settleAmbience()`, `ambience()`).

### Ambience system (`src/ambience/system.ts`, ADRs 0080–0084, 0121, 0147)
`addAmbience(renderer, { dev, daylight, scenery? /* default: the Japanese garden */ })` registers the system and returns it;
the scenery gives the light art, the dew, mist and veil numbers and the light plates' cache keys. Besides the
`System` hooks it has `setTime(v)` (sets the shared daylight's override), `setWeather(w)`,
`settle()`, `debug()` (with `sprites`, the sprite groups built so far: each is painted on first use, ADR 0232), `daylight` (the source it paints with), `now()` (last frame's clock time), `sky()` (the viewed scenery's `SkyLayout`, ADR 0284),
`onLight(fn)` (the blended phase grade, each time the light recomposes) and
`revealLightAfter(promise)` (the lighting is drawn at alpha 0 until the promise resolves, then eases
in over 1.4 s, at once under reduced motion or on a frozen frame). `main.ts` passes
`renderer.whenReady()`, so the light never lies on bare paper.

### Daylight (`src/ambience/daylight*.ts`, `solar.ts`, `zones.ts`, `sky-layout.ts`; ADRs 0140–0143)
Four phases (`sunrise | midday | sunset | night`) on the real sun at a location guessed from the
time zone, blended over 40 min around civil dawn, sunrise + 60 min, sunset − 60 min and civil dusk.
```ts
export type DayPhase = 'sunrise' | 'midday' | 'sunset' | 'night';
export interface DaylightState { weights: Record<DayPhase, number> /* sum 1 */; phase: DayPhase;
  blend: { from: DayPhase; to: DayPhase; t: number } | null; sunAltitude: number; sunRising: boolean;
  moonProgress: number /* 0 dusk … 1 dawn */; moonPhase: number; times: SunTimes | null; night: number }
export interface DaylightSource { at(now: number): DaylightState; setOverride(v: TimeOverride): void;
  override(): ParsedOverride | null; location(now: number): Location; setLocation(p: GeoPoint | null): void;
  readonly version: number /* bumps on every change */ }
export type TimeOverride = DayPhase | 'morning' | 'noon' | 'evening' | 'dusk' | 'dawn' | number | { from: DayPhase; to: DayPhase; t: number } | null;
```
`main.ts` creates **one** `createDaylightSource()` and passes it as the `daylight` option to
`createSceneSystem`, `createPlantSystem`, `createFauna` and `addAmbience` (each falls back to a
pinned midday, or the ambience to its own source, without it). Where the light falls — sun and
moon discs, stars, cast shadow, rim light — comes from `sky-layout.ts`, so every painted thing
agrees. Time enters only as the frame's `now`. Details: `docs/systems/daylight.md`.
```ts
export interface SkyLayout { horizonY: number; sunriseX: number; sunsetX: number; moonArc: readonly [Pt, Pt, Pt];
  stars: { top; depth; gap }; sunSide?: SunSide /* without it, the garden's (ADR 0284) */ }
export interface SunSide { sunrise: -1 | 1; sunset: -1 | 1 }  // the side the low sun lights from: −1 left, +1 right
sunDisc(s, sky?) · moonDisc(s, sky?) · castShadow(s, sky?) · rimLight(s, sky?) · sunSide(sky?)  // sky default: the garden's
```
Each scenery's `sky.layout` (= its `light.sky`) states its sun side: the garden `{ sunrise: 1, sunset: -1 }`,
the waterfall `{ sunrise: 1, sunset: 1 }`. The shadows (plants, the light plates' boulders, shrubs and
trees), the crown lights and the rims (plants, boulders) all read the viewed scenery's sky (ADR 0284).

### Audio (`src/audio/`, ADRs 0100–0103, 0213, 0283, 0303, 0376)
`createGardenAudio({ bus, getState, clock, scenery? /* default pond */ })` → `{ unlock(), setMuted(), isMuted(), setWeather(),
setActivity(), setFauna(), setTimeOfDay(), getScenery(), setScenery(id), onSceneryChange(fn),
playBloom(), playComplete(), playPour(), dispose() }`. Muted by
default; it follows `settings:changed` and the session/plant/fauna events on the bus. The UI calls
`unlock()` inside a user gesture. Details: `docs/systems/audio.md`.

`core/soundscape.ts` owns `SoundLayer`, `SoundLevels` (0–100), `SoundSceneryId` (the audio sceneries
`pond`/`coast`/`waterfall`/`oasis`, not a garden's `SceneryId`; ADR 0240, 0303, 0376), `SCENERIES` and
`SoundscapeSettings = { collection: 'standard'|'scenery', volume: number, standard: SoundLevels,
sceneries: Partial<Record<SoundSceneryId, { mode: 'garden'|'custom', levels: SoundLevels }>> }`.
`readSoundscape(v)` reads a stored or patched mix as a complete copy, a missing layer as 0.
Preferences are optional since schema v3 (ADR 0213). `migrateV2toV3` changes only the version,
preserving the original automatic mix and mute choice; v1 gardens chain both migrations.
The reducer validates
and copies them, persistence validates imports, and mixer edits use `controller.updateSettings`.
The controller also emits `settings:changed` when a whole garden is restored or reset, and after a
`sync/apply` that changed a setting (only then; the sync engine's merge of another device's mute or
volume), so the running audio gate and levels follow them immediately.
The viewed scenery is runtime context, not a preference: `main.ts` starts the audio on the viewed
garden's `Scenery.sound` and calls `audio.setScenery(sound)` whenever `state.scenery` changes
(a 2 s glide, ADR 0283); the mixer subscribes with `onSceneryChange`. The `coast` profile is the
Greek coast's (ADR 0376). `fauna:arrived` adds `faunaSeenKey(sceneryId, id)`, so
a creature counts in the garden it was seen in.

`MixParams` also carries `eventLevels: SoundLevels` and `extra: SoundLevels` for Standard beds.
`AudioBackend.play(spec, when, bus, layer?)` optionally routes a sound through the matching dry
and reverb channel gains. Existing events/chime callers stay compatible. Overall volume scales
the existing master fade; per-layer levels glide without restarting the graph.
`?dev`: `sprout.audio` exposes the controller plus `measure(levels, eventLevel?)`, an offline
render of the real graph returning RMS, peak and tail RMS for audio verification, and
`scene({ scenery, to?, switchAt?, seconds?, hour? })`, an offline render of a profile's garden
beds (optionally gliding to another) returning RMS, peak and dB per 250 ms (ADR 0283).

### Persistent paint cache (`src/paint/persist.ts`, ADR 0227; docs/systems/paint.md › Persistence)
`paintCache()` returns the app's `PaintCache`, created on first use, with this API:
`get(kind, key): Promise<ImageBitmap | null>`, `has?(kind, key): Promise<boolean>` (stored or queued, from the index; ADR 0339), `put(kind, key, canvas, { copy? }): Promise<boolean>`,
`putBlob?(kind, key, png)` (encoded in a paint worker, ADR 0426), `clear()`, `stats()`, `settle()` and `version`. None of them throws or rejects. Entries are lossless PNG
Blobs in IndexedDB `studysprout-paint`, stored under `version:kind:key`. The version is
`__PAINT_VERSION__` plus a user-agent hash. `__PAINT_VERSION__` is a build-time `define`
(`vite.config.ts`): a hash of the modules that paint what the cache keeps and all they import
(`src/paint/paint-version.ts`, ADR 0426). It is
`'dev'` on the dev server and in Vitest. Opening the store drops entries of other versions.
`put` copies the canvas synchronously (unless `{ copy: false }`) and encodes it in idle time, one put
at a time. Entries are evicted under a 48 MB cap by tier, then least recently used (ADR 0351):
close views first, then daylight plates, the gardens' landscapes last; a put never evicts a higher
tier than its own (it is skipped instead). `get` decodes with no
colour-space conversion and no premultiplication, and the round trip is bit-exact in Chromium.
The cache is the null cache (`get` → null, `put` → false, `stats().off` says why) on the dev server,
with `?nopaintcache`, without IndexedDB or when it fails to open. Keys must hold everything else the
pixels depend on (seed, view rect, scale, quality…), and **every key starts with the scenery id**
(`japanese-garden|s7|normal|0,0,1600,1000@1.5|2400x1500`; ADR 0242). Store paintings before the paper (ADR 0021).
`createPaintCache({ adapter: PaintStoreAdapter, … })` takes any store (unit tests use a Map).
The scene looks every painting up here before painting it (`scene`, `scene-detail`, `scene-sprites`; ADR 0228, docs/systems/scene.md).
The Gardens section keeps each garden's thumbnail under `scenery-thumb` (`<scenery>|<w>x<h>`). It is the one
kind that is not a pure function of code and seed: the last live overview, with plants, replaced on each take (ADR 0285).

### Sharpening budget (`src/paint/frame-budget.ts`, ADR 0396)
The painting that follows a zoom (the scene's detail repaint, the light plates' detail, the creatures'
sharper sprites) shares `SHARPEN_FRAME_MS` of main-thread time per frame. `sharpenShare(kind)`
(`'scene' | 'light' | 'fauna'`) returns a `FrameShare` (`left()` ms, `spend(ms)`, `nextFrame()`), or null
where there is no `requestAnimationFrame` (unit tests): the kind then runs as before. A kind that has
asked lately and not yet spent in a frame keeps its `SHARPEN_SHARES` entry from the others; a part longer
than the frame leaves debt that the next frames pay. `paintScene(art, view, { share })` paints only while
the share has time and then awaits `nextFrame()` instead of `yieldTo`; the scene system passes its share
for the `scene-detail` paint only (option `detailShare`; a caller's own `yieldTo` turns it off).
`paintDetailStep(budgetMs)` and `ArtCache.paintPending(budgetMs)` take the smaller of their own budget and
the share's `left()`. Pixels never depend on it: only where the painters pause moves.

### Shared helpers
`Pt` lives in `src/render/viewport.ts` (re-exported from `scene/geometry.ts`).
`src/plants/types.ts` also exports `SpeciesDrawOptions`, `TIERS`, `HABITATS`, `SIZE_CLASSES`, `fitsSize()`, `reflects()`.

## Dev / test hooks (`src/dev/`)
Enabled by the `?dev` query param (without it `window.sprout` does not exist). `?dev&speed=60` runs
the app clock 60× (also `window.sprout.setSpeed`). E2E tests and screenshots use these hooks
instead of sleeping (docs/TESTING.md). Modules add methods with `extendDebug({...})` from
`src/dev/debug.ts` and augment the `SproutDebug` interface via declaration merging.

`window.sprout` appears in the last boot task, whole and with every system registered (Boot order,
ADR 0232). The boot stages are `performance.mark`s named `sprout:boot:*`.

Foundation (`src/dev/debug.ts`): `state()`, `ready()` (resolves when all systems are initialised),
`freeze()` (async; resolves after a stable frame is drawn), `unfreeze()`, `setSpeed(n)`, `now()`,
`frameStats()` (`{ frames, workAvg, workP95, workMax, intervalAvg, intervalP95 }`: renderer main-thread
ms per frame and rAF intervals over the last 600 frames; `cachePixels`: backing pixels of its layer caches), `resetFrameStats()`, `stageVisible()` (false
while the stage is scrolled out of view and the garden draws nothing, ADR 0224), `mute({ systemId: layers[] | '*' })`
(leave out what systems draw, to isolate a layer in a probe or a pixel test; `mute({})` restores).

Core logic (`src/dev/core-debug.ts`): `reset()`, `seed(n)`, `start(min?, { taskName?, planId?,
speciesId?, sceneryId?, slotId? })` (`min` defaults to `settings.lastGoalMinutes`, the garden to the one on view; returns the session or null;
with others in progress the new one becomes active, null at the limit), `startSessions(n, min?, gapMs?)`
(ids), `sessions()` (every session in progress: id, task, species, scenery, slot, active, running, elapsedMs,
totalRemainingMs, growth, pausedAt, focusWaterings), `switchTo(id)`, `log()`, `nextFocusWatering()`,
`focusWater()` (jump to the next automatic watering and play it),
`pause()`, `resume()`, `water()`, `skipBreak()`, `cancel(id?)`, `toBreak()`, `skipToBlock(i)`,
`completeSession()` (these jump the dev clock), `plans(min)`, `selectableSpecies(min, sceneryId?)`,
`flora(sceneryId?)` (the ids a garden offers, ADR 0250), `placementOptions(speciesId?, sceneryId?)`,
`addPlants(n, tier?, sceneryId?)` (finished plants with task names, of that garden's flora, in the
garden on view by default; `start` too picks from the garden's flora), `setState(partial)` (validated; a plant's `sceneryId` and a pressed flower's `id` may be left out), `status()`, `flush()`, `exportState()`, `importState(json)`.

Scene (`src/scene/debug.ts`): `slots()`, `sceneStats()` (paints, rescales, per-step timings with
each step's parts and longest part, the paint's `longest` uninterrupted part, ADR 0226; `cacheHits`, `cacheMisses`, `lastLookupMs`: overview paintings taken from the paint cache, ADR 0228),
`scenePainted()` (resolves when no background repaint is pending and the sky's and the light's plates can be drawn, devlogs 152, 155), `skyStats()` (daylight sky plates painted,
composites, paint ms, the detail composite), `sceneDetail()` (the camera's detail painting: view,
painting, fade, its `longest` part, extension, `cacheHits`, `cacheMisses`, `pixels` still held and `freed`, devlog 158), `scenePrepaint()` (gardens not on view
pre-painted into the paint cache: `painted`, `cached`, `cancelled`, `cpuMs`, `longest`, the garden `painting` now; ADR 0339).
`?dev&slots` draws the slot overlay.

Gardens pre-paint (`src/dev/ui-debug.ts`, ADR 0339): `gardens.prepaint()` → `{ state: 'waiting' | 'running' |
'paused' | 'done' | 'skipped', reason: 'save-data' | 'battery' | null }`; `gardens.prepaintReady()` resolves once
the Gardens section has pre-painted every garden not on view (or at once when skipped). The pre-paint starts when
the Gardens cards come near the window (`ui.scrollTo('gardens')`) or with `ui.gardenThumbsReady()`; it pauses while a
session is active, so do not await it with one running.

Sceneries (`src/dev/scenery-debug.ts`, ADR 0243): `scenery()` → `{ viewed, available, fade }`,
`showScenery(id)` (dispatches `scenery/view`; resolves once the garden is ready, rejects an
unavailable id). All four gardens are offered without a flag.
`visit.enter(state, label?)`, `visit.view(id)`, `visit.leave()` (each resolves once ready) and `visit.current()`:
someone else's garden in memory (ADR 0418); `state()` stays yours.

Paint cache (`src/paint/debug.ts`): `window.sprout.paintCache` is the app's `PaintCache` (ADR 0227),
plus `open({ version?, maxBytes? })` for another cache on the same IndexedDB store.

Plants (`src/plants/debug.ts`): `plantsReady()` (resolves once the plant system has picked up the
latest store change, every sprite the garden needs is
painted and new plants have faded in, without snapping growth or blooms — use before screenshots,
ADR 0149) and `window.sprout.plants` —
`state()` (each finished plant with `shown` 0…1; `sun`: the viewed scenery's shadow `dx`, rim side and strength, ADR 0284), `settle()` (snap growth/fades and resolve once their sprites are painted), `whenIdle()`,
`bounds(plantId)`, `boundsFor(speciesId, slotId)`, `toDevice(rect)` (the camera's view), `hitTest(world,
tolerance?)` (front-most painted plant), `perf()`, `resetPerf()`, `ambienceWind()`.

Camera (`src/dev/camera-debug.ts`): `window.sprout.camera` — `state()`, `focusSlot(id)`,
`focusPlant(id)`, `zoomTo(z, about?)`, `glideTo(pose)`, `overview()` (each `{ animate: false }` to
cut), `settle()` (finish the glide and wait for the resting view's detail), `autoFocus(on)` (follow
session starts/switches; tests that read the overview pin it), `toClient(world)`, `openCard(id)`,
`closeCard()`, `glides()` (the last 20 animated glides: `{ reason, from, target, startedAt,
endedAt, end }`, logged as they start; tests read it in the same task as the action instead of
catching `state().gliding`), `clearGlides()`.

Ambience (`src/ambience/dev.ts`): `setTime('sunrise'|'midday'|'sunset'|'night'|{ from, to, t }|hour|null)`
(v1 names `morning`, `noon`, `evening`, `dusk`, `dawn` kept as aliases), `daylight()` (phase weights, sun,
moon, shadow, rim, location, sun times),
`setWeather('sun'|'rain'|'mist'|null)` (preview without a session), `settleAmbience()` (jump
transitions to steady state), `ambience()` (phase, levels, daylight phase and weights, particle counts, ms/frame,
the night edge's canvas bytes and last build; ADR 0350),
`lightDetail()` (the light plate's detail for the camera's resting view: rect, scale, ready),
`lightReady()` (resolves once a garden switch's light is in place, got ready in parts under the renderer's cover;
`ambience().switching` is true until then; ADR 0337).
`setTime` moves the shared daylight: sky, light, shadows, rims and fauna's night (`fauna.setHour` still pins an
hour for fauna; audio keeps the real clock).

Fauna (`src/fauna/dev.ts`, installed by `createFauna({ debug })`): `window.sprout.fauna` —
`kinds()`, `spawn(id, count?)` (a kind or the viewed garden's unlock id; returns creature ids), `list()`
(with `variant`, `inPond`, `edge`), `clear()`, `step(seconds, dt?)`, `setHour(h)`, `night()`, `roster()`
(`{ scenery, ids, residents, visitors, kinds, variants }`), `schedule()`, `pond()` (the still water),
`water()` (`{ still, moving, clip }`), `view()`, `targets()`, `bench(frames?)`,
`art()` (parts' resolution, parts waiting to be painted sharper, parts painted), `settleArt()` (paint them
now) (docs/systems/fauna.md).

Schedules (`src/dev/schedule-debug.ts`): `window.sprout.schedule` — `add(input?)`, `list()`,
`occurrences(from?, to?)`, `due()`, `get(key)`, `jumpToDue(scheduleId?)`, `jumpPast(key)`, `edit(key, edit,
scope?)`, `remove(key, scope?)`, `check()`, `fillHistory(days?, seed?, sceneryId?)` (species of that garden's flora), `demo(opts?)`; `window.sprout.calendar`
— `state()`, `setView(view)`, `go(date)` (docs/systems/calendar.md).

Widget (`src/widget/dev.ts`, `installWidgetDebug`): `window.sprout.widget` — `supported()`,
`isOpen()`, `open()`, `close()`, `tickerMode()`, `title()`, `favicon()`, `bloomed()`,
`lastNotification()`, `mountHarness()` (the floating card in `iframe#sprout-widget-harness`),
`closeHarness()`, `harnessMode()`, `harnessWatering()`. Service worker (`installServiceWorkerDebug`):
`window.sprout.sw` — `ready()` (resolves once the app has tried to register: `{ scope }` or null),
`controlled()`.

UI (`src/dev/ui-debug.ts`): `window.sprout.ui` — `state()` (`UIState`: mode, panel, pill, plantView,
sessions, pillMore, pillAside, confirm, resting, dialogs, tips, markers, line, plantLabel, plantCard,
draft, calendar, due, scheduleSheet), `refresh()`, `setTimeScale(n)`,
`placement()`, `showPlantLabel(world)`, `slotScreen(id)` (client pixels: stage offset and scroll
included), `scroll()`, `scrollTo(y | sectionId, { instant? })`, `dock()`, `dockReady()` (draws the dock's deferred parts, ADR 0225), `previewsReady()`,
`wayfinding({ layout? })` (the guiding path's stops and centre line in client coordinates, the stop
being read, draw state, layout count), `setSectionHidden(id, hidden)`,
`waterPlantView()`, `onZoomGesture(fn)`, `widget` (fake only); `window.sprout.advance(ms)`,
`window.sprout.advanceTo('HH:MM')` (forward to the next local time of day; `E2E_CLOCK=HH:MM` makes
every e2e page do it on open, docs/TESTING.md).
Accounts (`src/account/debug.ts`, only in a build with `VITE_API_URL` and `?dev&accounts`): `window.sprout.account` —
`status()` (the record without its token, plus `hasToken` and `apiBase`), `create(deviceName?)`, `claim(name, password)`,
`signIn(name, password | { gardenKey }, deviceName?)`, `signOut()`, `me()`, `pullGarden()`, `pushGarden(ifMatch?)`; each
resolves to the client's result (`ok | error | outdated | unreachable`) with tokens removed. `sync()` runs the sync engine
now and resolves with its status once done (U8's readiness signal); `syncStatus()` reads it (docs/systems/sync.md › Status).
`friends` is the Friends store; `friends.whenIdle()` is its readiness signal (docs/systems/friends.md › Client).
Query flags: `?fixtures` (dev `fx-*` species, ADR 0055), `?uitime=0.05` (UI delays),
`?widget=fake`.

## UI (`src/ui/`, ADRs 0050–0055, 0121, 0124, 0130–0136, 0156, 0164–0168, 0175–0177, 0180–0181, 0190–0194, 0200–0205)
`createUI({ root, stage?, controller, store, bus, clock, getSpecies, slots, habitatWords?, sceneries?, sceneryFade?, drawOverview?, paintOverview?, viewport, audio?, widget?,
notifications?, isKnownSpecies?, reducedMotion?, timeScale?, schedules?, camera?, whenGardenReady? })` → `{ dock, gardens, stage, scroll, plantView, wayfinding,
calendar, camera, placement: { current(), subscribe(fn) }, state(), refresh(), previewsReady(), dockReady(), setTimeScale(), showPlantLabel(),
dispose() }`. `slots()` and `habitatWords?()` are getters for the garden on view (main: the viewed
scenery's `geometry.slots` and habitat words), re-read at each use so a switch needs no rebuild;
`sceneries?` (id, name, blurb, still?) adds the Gardens section when it lists two or more (ADR 0244).
Its thumbnails come from `drawOverview?(target)` (main: `renderer.drawOverview`) for the garden on view,
the paint cache, or `paintOverview?(id, w, h, yieldTo, thumb)` (main: `prepaintThumbnail` → `sceneSystem.prepaint`), which
pre-paints a garden not on view into the paint cache and, with `thumb`, makes its thumbnail from that painting (ADRs 0285, 0339).
`gardens` gives `thumbs()`, `settle()`, `prepaint()` (`{ state: 'waiting' | 'running' | 'paused' | 'done' | 'skipped', reason }`)
and `prepaintReady()`.
`whenGardenReady` (main: `renderer.whenReady()`) starts the planting sheet's preview
prewarm on the next idle moment; `previewsReady()` resolves once every card on the sheet shows its
preview (the sheet opens at once and fills in, ADR 0222). The dock's sheets, its guiding path and
"Your plant" draw nothing before `whenGardenReady` resolves, then draw as each nears the window, or
on an idle moment (ADR 0225); `dockReady()` resolves once they are all drawn for the page as it is
(after the garden's first paint it draws whatever still waits, and waits for the plant's sprites). With `camera` (`{ camera: renderer.camera, hitTest: plants.hitTest }`) it adds the zoom
gestures and chips, the focus on the growing plant and the plant card (`src/ui/stage-camera.ts`,
`src/ui/plant-card.ts`; ADRs 0164, 0167, 0168); `ui.camera` is then `{ openCard(id), closeCard(),
setAutoFocus(on), state() }`, else null. With `schedules` (the scheduler) it fills the Calendar section, mounts the waiting card
and links a session started from a schedule (ADRs 0173–0177); `calendar` is then `{ state(),
setView(view), go(date) }`, else null. DOM only, drives the app through the controller. `root` is the page (`#ui`), `stage`
the element holding the canvas (default: `root`'s `.stage`). `viewport` is a function returning the
renderer's current `Viewport`. `widget` is the `WidgetIntegration` (`{ supported, open(), isOpen(), onChange?() }`,
satisfied by `surfaces.widget`). `main.ts` passes no `notifications`: the widget surfaces ask for
permission inside `session:start`.
`ui.placement.subscribe` gives the placement markers (world units); `main.ts` connects it to the
plant system (`plants.connectPlacement(ui.placement)`) for the in-canvas highlight (ADR 0117).
Plant labels hit-test with `plantWorldBounds` (`src/plants/bounds.ts`). The DOM slips follow the
garden's light: `main.ts` subscribes `applyUiLight` to `ambience.onLight` once the painting is ready
(ADR 0121). Details: `docs/systems/ui.md`.

## Page, stage and dock (`src/ui/`, ADRs 0130–0135, 0200–0203)
The page scrolls as a document. `index.html`: `#ui` > `section#stage` > `canvas#garden`; `createUI`
adds the stage overlay and puts the dock after the stage.

**Stage** — `ui.stage = { el, onZoomGesture(fn) => unsubscribe }`. Things on the painting live in
`.stage-ui` (absolute, viewport CSS pixels). ctrl/⌘ + wheel over the stage (trackpad pinch arrives
so) never scrolls the page; with a zoom handler registered it gets the event (default prevented),
otherwise the browser zooms the page as usual (the camera registers one: ctrl/⌘ + wheel zooms the
garden). One-finger touch scrolls the page natively at the overview (`touch-action: pan-x pan-y`
on the canvas, so a two-finger pinch reaches the camera); zoomed in it is `none` and a finger pans
the painting (ADR 0164).
The canvas edge dissolves into the page's paper through a CSS mask (ADR 0132).

**Dock** — `ui.dock` (`src/ui/dock.ts`), the contract for features below the garden:
```ts
interface DockSectionDef { id: string /* kebab-case, unique */; title: string; helper?: string /* ADR 0201 */;
  order?: number /* default 100 */; span?: 'half' | 'full' /* kept; every section takes the row since ADR 0200 */;
  backdrop?: 'leaf' | 'firm' | 'none' /* the sheet behind the section, default 'leaf'; ADR 0208 */;
  mount?(body: HTMLElement, section: DockSection): void | (() => void) }
interface DockSection { id; el /* <section data-section=id> */; body; heading /* h2#dock-<id>, tabindex -1 */;
  helper /* p.dock-helper#dock-<id>-helper, describes the section */; backdrop /* Backdrop | null */;
  setTitle(t); setHelper(t | null); setHidden(b) }
interface Dock { el; addSection(def): DockSection /* throws on duplicate/malformed id */; fill(id, mount): DockSection;
  removeSection(id); get(id): DockSection | null; sections(): DockSectionInfo[]; onChange(fn): () => void; dispose() }
interface DockSectionInfo { id; title; helper: string | null; order; span; filled: boolean; visible: boolean }
```
`createDock({ label?, near? })` builds it (`createUI` does, with its `NearView` from `src/ui/near-view.ts`:
the sheets wait for the garden's first paint and draw as their section nears the window, ADR 0225;
`ui.dock` is the instance).
Markup: `section > div.backdrop[aria-hidden]` (the sheet, behind), `header.dock-head > (h2.dock-title,
p.dock-helper)`, then `div.dock-body`. Each section lies on its own sheet of washi (ADR 0208): the
section's padding is the sheet's margin, the heading sits on the sheet, and the path's lane stays
outside its left edge. The sheet is drawn for the section's size and again only when that changes,
never before the garden's first paint, and off-screen only when idle (ADR 0225). It sits behind
the content (absolute), so drawing it late moves nothing.
Order: by `order`, then registration (`orderSections(list)`, pure). A section without `mount` is a hidden placeholder until
`fill`. Registered by the UI: `session` "Study" (10; the waiting cards of due scheduled sessions,
the controls, then the sessions in progress, ADRs 0156, 0176), `plant` "Your plant" (20), `calendar`
"Calendar" (30, full; a placeholder filled by the calendar when `createUI` has a scheduler, ADR 0175),
`gardens` "Gardens" (25, full; only with two or more gardens, ADR 0244), `tools` "Garden tools" (90, full). The calendar's sheet is `firm`, the others `leaf`. One reading spine at every width (ADR 0200): each section
takes the row, in order, on one left edge; wide screens may set two tracks inside a section
(`--dock-main` / `--dock-aside`). The UI keeps the helper lines current from `ui/dock-guide.ts`: pure
`guideLines(input) => { session, plant, calendar, tools }` over a `GuideInput` (panel, confirming, due,
sessions, watered, plant, calendar view), the copy in `GUIDE` (ADR 0201).

**Guiding path** — `ui/wayfinding.ts` (`createWayfinding({ dock, stage, viewport, reducedMotion })`,
ADR 0202), with pure geometry in `ui/wayfinding-path.ts` (`layoutPath`, `brushOutline`,
`stonePath`, `centrePath`, `pointsInBoxes`, `CLEARANCE`). It hooks into the dock registry only: an `svg.wayfinding` as the dock's first child,
one stop per **visible** `dock.sections()` entry, measured at its `heading`. It lays out again
(once per frame) on `dock.onChange`, on ResizeObserver changes of the dock, the stage and every
section and heading, and on window resize. A section added later gets its stop with no change
here. The line starts where the stepping stones (`scene/geometry` `PATH`, through the renderer's
viewport) leave the stage. Widths differ only in custom properties on `.dock`: `--lane`,
`--stop-gap`, `--path-sway`, `--path-rise`, `--path-width`, `--stop-size`. `ui.wayfinding =
{ state(), layout() }`.

**Scroll** — `ui.scroll = { state(): { y, max, target, animating, smooth }, to(y | sectionId, { instant? }) }`
(ADR 0131). Wheel and arrow keys ease, page keys/Home/End/jumps glide, touch is native, reduced
motion lands at once; native scrolls are adopted. The custom scrollbar is `aria-hidden` decoration.

**Calendar** — `ui/calendar.ts` in the `calendar` section (ADR 0175): Daily (default) / Weekly /
Monthly, remembered per viewer (`localStorage` `studysprout:calendar-view`); the pure range, item,
overlap-layout and month-mark maths live in `ui/calendar-model.ts`. The schedule editor is the
`schedule` sheet (`ui/schedule-sheet.ts`, ADR 0177); the waiting card and its slip by the pill (under it on wide screens, ADR 0203) are
`ui/schedule-card.ts` (ADR 0176). Details: `docs/systems/calendar.md`.

**Plant view** — `ui.plantView = { water(): boolean, state() }` (ADR 0134). It shows the active
session's plant and plays on every `session:water` bus event for it — the tap in a break and the
automatic focus watering (`auto: true`, ADR 0153).

## Timer surfaces (`src/widget/`, ADRs 0090–0094)
`createTimerSurfaces({ controller, store, bus, clock, win?, notificationEnv?, openHost? })` →
`{ widget: { supported, open(), isOpen(), close(), onChange(fn), dispose() },
requestPermissionFromGesture(), dispose(), internals }` (`internals` = ticker, tab, notifier, widget
for the dev hooks; `main.ts` also gives `internals.ticker` to the scheduler, ADR 0174). It installs a Web Worker
`Ticker` on the controller (`setTicker`), keeps the tab title/favicon in sync, sends break / focus /
bloom notifications (service worker `public/sw.js` → `${BASE_URL}sw.js`) and opens the Document
Picture-in-Picture card.

**Service worker build contract (ADR 0229).** `public/sw.js` starts with
`self.__SW_VERSION__ = 'dev';` and `self.__PRECACHE__ = [];`. The production build
(`swManifest` in `vite.config.ts`, `src/build/sw-manifest.ts`) replaces them in `dist/sw.js` with
a 12-hex version and the list of absolute URLs the main entry needs (`/Ssprout/` first). The dev
server keeps `'dev'` and `[]`. Keep both lines exactly as written: the build fails without them.
**Caching (ADR 0230):** caches are `sprout-<version>` and `sprout-meta` (the active and previous
version); activation keeps those two versions and never touches other names. Navigations are
network-first with the cached `/Ssprout/` as the offline fallback, `/Ssprout/assets/*` is
cache-first, everything else is not handled; version `'dev'` caches nothing and adds no fetch
listener.
**Registration (ADR 0230 › Registration).** `src/widget/service-worker.ts` owns the page's one
registration: `registerServiceWorker(win?)` registers `${BASE_URL}sw.js` with scope `BASE_URL` once
and returns the same promise to every caller (null when unsupported, blocked or failed); the
notifications env's `prepare()` calls it. `main.ts` calls
`installServiceWorker({ afterPaint: renderer.whenReady() })` → `{ ready(), dispose() }`: in
production builds it registers after the garden's first paint, the `load` event and an idle
callback (`requestIdleCallback`, timeout 5 s; else 200 ms), never on the dev server. It also
installs `installPreloadRecovery`: on `vite:preloadError` the page reloads once per build
(sessionStorage `studysprout:preload-reload` holds the entry chunk's path) and the event is
`preventDefault`ed; a second failure on the same build surfaces. Anything that adds a lazy chunk
gets this recovery for free. It reads the controller through the structural `WidgetController`
(`src/widget/contract.ts`), which `SessionController` satisfies (type-checked in a test). Wiring
and policies: `docs/systems/widget.md`.

## Account layer (`src/account/`, ADRs 0407, 0408; docs/systems/accounts.md › Client)
The browser half of user gardens (phase 16): flags, a typed API client, the device's account
record and a debug hook. **Invisible until released.** `flags.ts` has `accountsBuilt` (true only
when `VITE_API_URL` is set at build time), `accountsOn(location)` (built and `?accounts`, or
`ACCOUNTS_RELEASED`) and `apiBase(location)`. `main.ts` imports only `flags.ts` and, behind
`accountsOn`, the chunk `src/account/index.ts`: `start({ store, clock, dev }) → { api, accounts, sync }`.
Without `VITE_API_URL` the branch is dropped, so the default build has no account code, request,
storage key or CSP. `api.ts` (`createApi({ base, token, fetch?, timeoutMs? })`) resolves every call
to `ok | error (typed by code) | outdated | unreachable` and never throws or retries;
`account-store.ts` keeps the record under `studysprout:account` and tells listeners the status,
never the token; `friends.ts` is the Friends section's store (`layer.friends`; loads on demand and on
visible, never on a timer); `wire.ts` holds the wire types, readers and error codes; `csp.ts` builds the
policy for `vite.config.ts` (builds with `VITE_API_URL` only). `server/` never imports from
`src/account`.

**Sync contract** (`sync.ts`, `sync-meta.ts`; ADR 0409; docs/systems/sync.md › The engine). The
engine is the only code that dispatches `sync/apply`, always with a state that passed
`validateState` (a merge result or a migrated, validated pulled garden). It never waits on the
timer or the UI: the local garden is the working copy. One sync is pull → merge (the local garden
read after the answer) → `sync/apply` and `saveState` in the same task → save the base → push →
save the base; a crash between any two steps loses nothing. Only the tab holding the Web Lock
`studysprout-sync` talks to the server; every tab merges the newest stored garden into its own before it writes, at each change of its own, so the writes form one line (ADR 0409, amended).
The base and its revision live per account in IndexedDB `studysprout-sync` (memory without it),
never in `studysprout:v1`; backups before risky merges are `studysprout:backup:<ts>` (the last 3).
`scenery` and `settings.notifications` never leave the device. Listeners that animate new plants
or glide the camera should treat `sync/apply` as an outside change: the controller emits no
session, plant or fauna event for it, only `settings:changed` when a setting differs. `status()` carries no token
and no document.

## Studio (`studio.html`, `src/studio/`)
A dev page (also deployed at `/Ssprout/studio.html`) showing **every sprite, creature, effect
and paint primitive** for visual review. Any `src/**/*.studio.ts` is discovered with
`import.meta.glob('/src/**/*.studio.ts', { eager: true })` and default-exports a
`StudioSection` **or an array of them** (`src/studio/types.ts`):
```ts
export interface StudioSection { id: string; title: string; order?: number; entries: StudioEntry[] }
export interface StudioEntry {
  id: string; label: string; w: number; h: number; animated?: boolean;
  render(canvas: HTMLCanvasElement, ctx: { t: number; dt: number; seed: number; frame: number; pixelRatio: number }): void;
}
```
`render` fills `canvas.width × canvas.height` pixels (the studio clears the canvas and resets
the transform before each call; `pixelRatio = canvas.width / w`). Animated entries render every
frame, static ones once per seed/scale. Section ids are unique; entry ids are unique per section
and addressed as `<section>/<entry>`; sections sort by `order` (default 100), then title. URL:
`#<section>`, `?entry=<id>` (a bare entry id works when unique), `?seed=n` (default 1), `?t=sec`
(start paused), `?scale=2`, `?bg=paper|white|dark`. Cards paint lazily, near the screen and within a
frame budget (ADR 0006). `window.studio` = `{ ready, entries, errors, renders(), pause(), setT(t),
settle(), pending() }` for tests and screenshots: `settle()` paints every shown card and keeps it
painted (await it before reading pixels), `pending()` counts shown cards not yet painted. All species automatically get a section
(growth stages + grow loop) from `src/plants/species.studio.ts`. See `docs/systems/studio.md`.

## Conventions
- Pure logic in `core/` must have unit tests. Rendering code is verified with screenshots.
- No `Date.now()`/`Math.random()` outside `core/clock.ts`/`core/rng.ts` — everything seeded.
- Each system documents itself in `docs/systems/<name>.md`.
- Every sprite, creature, effect and paint primitive has a studio entry in a colocated `*.studio.ts`.
