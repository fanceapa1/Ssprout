# Scenery

`src/scenery/` — a scenery is one place to grow a garden: the Japanese garden (the default) and the
rocky waterfall, both offered to everyone since S17 (SPEC §1a). The contract (ADR 0241) lets every
system take its data from the current scenery instead of module constants. Plants, spots and
wildlife progress belong to a scenery; the timeline, the weather and the daylight clock are shared
(owner decisions, phase 10).

## Files
| File | What |
|---|---|
| `ids.ts` | re-exports `SCENERY_IDS` (`japanese-garden`, `waterfall`, `oasis`, `coast`), `SceneryId`, `DEFAULT_SCENERY`, `isSceneryId` from `src/core/sceneries.ts`, where core keys plants, sessions and slots by them (ADR 0240; docs/systems/core.md › Gardens) |
| `types.ts` | the `Scenery` contract and its parts: `ScenerySky`, `SceneryAmbience`, `SceneryView`, `SceneryMotion` (and `SceneryFauna` from `src/fauna/habitat.ts`) |
| `fauna.ts` | `faunaTable(id)`: every scenery's unlock table without loading its painting (the quiet line's arrival lines) |
| `japanese-garden/fauna.ts` | `JAPANESE_FAUNA`: the garden's unlock table (SPEC §4, ADR 0248) |
| `registry.ts` | `getScenery(id)` (the default for an id not registered yet), `hasScenery(id)`, `sceneries(flags?)` (available ones, in `order`: all four are offered without a flag; the oasis was behind `?dev&scenery=oasis` until O8, devlog 140, and the coast behind `?dev&scenery=coast` until devlog 265) |
| `host.ts` | `createSceneryHost({ store, view?, renderer, getScenery })`: follows `state.scenery` and calls `renderer.setScenery` (see Switching, Visits) |
| `host.test.ts` | the host follows the store; a session from another garden brings its garden into view first |
| `japanese-garden/fauna.test.ts` | the garden's table is SPEC §4's plus the silent leaf |
| `japanese-garden/index.ts` | `JAPANESE_GARDEN`: gathers the garden's geometry, painting, sky, light art, ambience numbers and view |
| `japanese-garden/sky.ts` | `GARDEN_SKY_LAYOUT`: horizon y 368, sun x 966 rising / 556 setting, its sun side (rising right, setting left; ADR 0284), the moon's arc, where stars may be |
| `japanese-garden/light.ts` | `GARDEN_LIGHT_ART` (trees, shrubs, sky) and `ENGAWA_LIGHT`, the engawa's own light marks (its cast shadow, the lamp-lit shoji) |
| `japanese-garden/ambience.ts` | `GARDEN_AMBIENCE`: dew boxes on the near banks, dawn mist bands 1–3, the veil to y 592 |
| `japanese-garden/view.ts` | `GARDEN_VIEW`: focus (800, 560), the stepping stones' near edges for the guiding path |
| `japanese-garden/flora.ts` | `GARDEN_FLORA` (a cultivated garden in warm Japan, see Flora) and `GARDEN_HABITAT_WORDS` ('on the water', 'at the pond’s edge'…; the UI's default) |
| `waterfall/flora.ts` | `WATERFALL_FLORA`: a wild, cool montane gorge in Japan, see Flora |
| `flora.test.ts` | each scenery's flora: the offer rule, every species has a home and a slot there, `also`/`except` ids, the garden's 25, the waterfall's 17 (12 own, 5 shared), both released sceneries' balance (ADR 0250) |
| `waterfall/layout.ts` | the waterfall's skyline (`SKYLINE`, `skylineAt`, `openSky`), `CLIFF`, `FAR_RIDGE`, `LEDGES` (with their scale), `CROWN_SCALE`, `WATERFALL_SKY_LAYOUT`, `FOCUS`, `WATERFALL_AMBIENCE`, `WATERFALL_HABITAT_WORDS` |
| `waterfall/geometry.ts` | `FALLS`, `POOL`, `WATERLINE`, `STREAM_LINE` and `STREAM`, `ROCKS`, `TRAIL`, `waterfallScene` |
| `waterfall/slots.ts` | `WATERFALL_SLOTS`: 49 slots, explicit scale on the cliff |
| `waterfall/fauna.ts` | the waterfall's wildlife (ADR 0248): `WATERFALL_FAUNA` (its unlock table), `FOAM`, `waterfallPerspective(x, y)`, `WATERFALL_WILDLIFE` (`Scenery.fauna`: still pool minus the foam, the stream, ledge and wet-rock perches, heron stands) |
| `waterfall/fauna.test.ts` | the table: ids, lines, shared kinds in their gorge variants, thresholds, rows without a module skipped |
| `waterfall/index.ts` | `WATERFALL` (offered to everyone), `waterfallSteps` (the land, the rock, the vegetation and the water; the sky is the daylight's plates), re-exports `WATERFALL_SKY` and `WATERFALL_LIGHT_ART`, `WATERFALL_VIEW` |
| `waterfall/sky.ts` | the daylight's sky (S10, ADR 0247): `WATERFALL_SKY` (`paintWaterfallSky`, `paintWaterfallWaterSky`), `plateSky` (the washes' clip), `WATERFALL_SKY_RECT`, `WATERFALL_SUN_SKY` (the layout with its sun side, right at both low suns; ADR 0284) |
| `waterfall/light.ts` | `WATERFALL_LIGHT_ART`: no trees or shrubs; `shadows` (ledges, cliff foot, notch, left cliff) and `lights` (warm rock at sunrise and sunset, moonlit falls at night) hooks |
| `waterfall/daylight.studio.ts` | studio `waterfall-daylight` (109): the four phases, dusk, and each phase's sky, water and light plates |
| `waterfall/daylight.test.ts` | the lights in open sky per phase, the plate's lower edge, plate keys carry `waterfall` |
| `waterfall/paint-rocks.ts` | the rock's painters (S6): `paintGorge`, `paintCliff`, `paintButtress`, `paintLedges`; `cliffBody`, `buttressShape`, `ROCK_LIGHT` and the rock pigments |
| `waterfall/water-form.ts` | the shores as data (PV2): `POOL_EDGE`, `STREAM_EDGE`, their shore points, `gravelAt`, the shore stones and sedge, `streamAt` |
| `waterfall/paint-pool.ts` | the plunge pool and the banks (PV2): `paintPool`, `paintPoolShore`, `paintShore`, `stoneInto`; `DEEPS`, `SHORE` |
| `waterfall/paint-stream.ts` | the stream and its banks (PV2): `paintStream`, `paintStreamShore` |
| `waterfall/paint-water.ts` | the falls' painter (S7): `paintFalls`; `sheetAt` (a point on the falling sheet) and the `WATER` pigments |
| `waterfall/land-forms.ts` | the ground as a solid (PV2): `BANKS`, `lightAt`, `waterDist`, `calmAt`, `bareAt`, `TUFTS`, `FIELD_STONES`, `THICKETS` |
| `waterfall/paint-land.ts` | the ground's painters (PV2): `paintBanks`, `paintMoss`, `paintSprigs`, `paintTrail`, `paintTrailStones`, `paintBankTufts` |
| `waterfall/paint-distance.ts` | right of the buttress (PV2): `paintDistance` (ridges, mist, cedars), `paintThickets` |
| `waterfall/paint-woods.ts` | the woods (AW2): `paintCrownWoods`, `paintOverhang`, `paintFerns`; `WOODS_TREES`, `OVERHANG`, `FERN_SPOTS` |
| `waterfall/veg.studio.ts` | studio `waterfall-veg` (108): `veg-banks`, `veg-woods`, `veg-ferns`, `veg-scene` |
| `waterfall/veg.test.ts` | the vegetation's steps, ferns off the slots, hash pins, slice bounds, parts |
| `waterfall/water.studio.ts` | studio `waterfall-water` (106): `water-falls`, `water-pool`, `water-stream`, `water-scene` |
| `waterfall/water.test.ts` | the water's steps, the sheet's edges, hash pins, slice bounds, parts |
| `waterfall/falls.ts` | the falls in motion (S9, ADR 0282): `createFallsMotion` (`WATERFALL.motion`), `dropAt`, `FALL_TOP`, `FALL_FOOT`, `FALL_S`, `MOTION_BOUNDS` |
| `waterfall/falls.studio.ts` | studio `waterfall-falls-motion` (107): `falls-sheet` and `falls-foot` (animated), `falls-sprites` |
| `waterfall/falls.test.ts` | the motion: pure in `t`, frozen, nothing under reduced motion, skipped off screen, always falling, the fall's speed |
| `waterfall/sprites.ts` | `WATERFALL_ROCKS` (`art.rockSprites`): `paintWaterfallRock`, `isWetRock`, `waterfallForm`, `turnedForm` |
| `waterfall/rocks.studio.ts` | studio `waterfall-rocks` (104): `cliff`, `ledges`, `boulders`, `scene` |
| `waterfall/rocks.test.ts` | the rock's steps, wet and mossy boulders, hash pins, slice bounds |
| `waterfall/map.studio.ts` | studio `waterfall-map` (103): the composition map and the placeholder painting |
| `thumbnail.ts` | the Gardens cards' thumbnails (ADR 0285): `createThumbnails` (sources live › stored › painted › waiting, `THUMB_RANK`, `replaces`), `cacheStore` (`scenery-thumb`, `thumbKey`), `prepaintThumbnail` (pre-paint a garden not on view and make its thumbnail from that painting, ADR 0339), `paintThumbnail`/`thumbnailView`/`composeThumbnail` (any painting at the thumbnail framing; painted small without a paint cache) |
| `thumbnail.test.ts`, `thumbnail.studio.ts` | the sources and the cache key; studio `garden-thumbnails` (110) |
| `registry.test.ts` | ids, registry, each scenery consistent with itself, the garden's numbers, `PAINT_ROOTS` |
| `waterfall/waterfall.test.ts` | the waterfall's composition, slot, spacing and sky invariants |

The Japanese garden's painters stay in `src/scene/` (docs/systems/scene.md): its geometry
(`gardenScene`), its painting (`GARDEN_ART`, `gardenSteps`) and its sky (`GARDEN_SKY`).
| `oasis/index.ts` | `OASIS` ("Ksar oasis", offered to everyone since O8), `OASIS_ELEMENTS` (the elements and the draft steps each runs: the seams O2–O4 swap), `oasisSteps`, `OASIS_ART` (seed 13), `OASIS_VIEW` |
| `oasis/layout.ts` | draft A's shapes re-exported, `SKYLINE`/`skylineAt`/`openSky`, `LIFT` and `terraceScale` (ADR 0300), `copingAt`, `FOOTPATH`, `OASIS_SKY_LAYOUT` (both low suns on the right), `FOCUS`, `OASIS_AMBIENCE`, `OASIS_HABITAT_WORDS` |
| `oasis/geometry.ts` | `BASIN_WATER` (the pond), `BASIN_STONE`, `WATERLINE`, `SEGUIA`, `SLUICE_WATER`, `OUED_WATER`, `BAR`, `oasisScene` |
| `oasis/slots.ts` | `OASIS_SLOTS`: 47 slots, terrace lift in scale; `SLOT_TERRACE` |
| `oasis/flora.ts`, `oasis/fauna.ts` | `OASIS_FLORA` (offers nothing yet); `OASIS_FAUNA`: the unlock table, data only (the shared creatures and its own eight) |
| `oasis/wildlife.ts` | where its wildlife lives (ADR 0304): `OASIS_PERCHES`, `OASIS_GROUND`, `OASIS_WALLS`, `OASIS_STANDS`, `oasisPerspective(x, y)`, `KSAR_SCALE`, `NEST`, `OASIS_WILDLIFE` (`Scenery.fauna`) |
| `oasis/wildlife.studio.ts` | studio `oasis-wildlife` (142): every target over the painting with a creature of its size, whole and close |
| `oasis/fauna.test.ts`, `oasis/wildlife.test.ts` | the table (ids, kinds, thresholds, skipping) and the targets (each in its shape, perspective) |
| `oasis/sky.ts`, `oasis/light.ts` | placeholders until O5: one golden wash per phase cut to the skyline, a plain basin sky; a shade at the bluff's foot and warm light on the ksar |
| `oasis/map.studio.ts` | studio `oasis-map` (141): the composition map over the painting, and the painting under the midday plate |
| `oasis/oasis.test.ts` | see Tests |
| `coast/index.ts` | `COAST` ("Greek coast", offered to everyone, `order` 3, `still` `coast/thumb.webp`), `COAST_ELEMENTS` (the paint steps by element, back to front), `COAST_ART` (seed 15), `COAST_SKY`, `COAST_LIGHT_ART`, `COAST_VIEW`, `COAST_PAINTERS` |
| `coast/layout.ts` | the composition (ADR 0360): `FAR_HILL`, `VILLAGE`, `CHAPEL`, `PROMONTORY`, `STYLOBATE`, `COLUMNS`, `ARCHITRAVE`, `DRUM`, `PROMONTORY_PINES`, `CAIQUE`, `SHORE_EDGE`, `WATERLINE_EDGE`, `BEACH`, `SHELF`, `POOLS`, `SPLASH_ROCKS`, `SHORE_BOULDERS`, `SHORE_SCRUB`, `WALLS`, `LAND`, `OLIVE`, `PINE`, `PATH`, `STEPS`; `TEMPLE_SHAPES`, `silhouetteAt`, `SKYLINE`/`skylineAt`/`openSky`, `COAST_SKY_RECT`, `LIFT`, `WALL_TERRACE`, `terraceScale`, `copingAt`, `COAST_SKY_LAYOUT` (both low suns on the left), `FOCUS`, `COAST_AMBIENCE`, `COAST_HABITAT_WORDS` |
| `coast/geometry.ts` | `SEA_WATER` (the pond), `POOL_WATER`, `coastScene` |
| `coast/slots.ts` | `COAST_SLOTS`: 48 slots, terrace lift in scale; `SLOT_TERRACE` |
| `coast/flora.ts`, `coast/fauna.ts` | `COAST_FLORA` (ADR 0361; 21 species); `COAST_FAUNA` (the unlock table; the hoopoe and gecko rows wait for modules) and `COAST_WILDLIFE` |
| `coast/painters.ts` | the lazy chunk: `coastSteps` runs each element's paint steps; `COAST_PAINTERS_LOADED` |
| `coast/paint-shore.ts`, `coast/shore-shapes.ts` | the shore (GB2): the beach and the rock pools painted over the water's and the rock's steps; their placement, data with fixed seeds |
| `coast/sky.ts`, `coast/light.ts` | the daylight (G5, ADR 0372): the four skies, the sea's mirrored sky, shadows and low-sun light |
| `coast/swell.ts`, `coast/motion.ts`, `coast/pose.ts`, `coast/motion.studio.ts` | the sea in motion (G6, GS1; ADRs 0282, 0374, 0362): the swell's crest schedule (eager data: `SWELL`, `arrival`, `crestDepth`, `swellAt`, `swashLimit`), the motion (`createCoastMotion`), the caique's pose, studio `coast-motion` (159) |
| `coast/sea.ts`, `coast/paint-water.ts`, `coast/boat.ts`, `coast/water.studio.ts` | the water (G3, ADR 0366): its shapes (eager data: depth lines, seabed, reflections, the caique, foam and wrack lines), its painters (`paintSea`, `paintBeach`, `paintPools`, `paintCaique`), studio `coast-water` (153) |
| `coast/map.studio.ts` | studio `coast-map` (152): the composition map over the placeholder painting (`map`), and the painting under the midday plate (`painting`) |
| `coast/coast.test.ts` | see Tests |

## The contract
```ts
interface Scenery {
  id: SceneryId; name: string; blurb: string; order: number;
  still?: string;                               // a shipped card picture (ADRs 0399, 0446)
  prepaint?: boolean;                           // false: never painted ahead (the coast, ADR 0399)
  available(flags: URLSearchParams): boolean;   // a scenery in progress hides behind a dev flag
  geometry: SceneGeometry;                      // pond, waterline, streams, falls, rocks, path, structure, lights, eave, slots, skyBand
  art: SceneArt;                                // scenery id, seed, painting layout, steps(art, only?); art.scene === geometry
  sky: ScenerySky;                              // layout: SkyLayout; rect; shape(below?); paint(p, rng, phase); paintWater(p, rng, phase, box)
  light: LightArt;                              // trees, shrubs, sky?, shadows?(p, rng, scene, shadow, pigment) (may return PaintParts, ADR 0390), lights?(p, rng, scene, phase)
  ambience: SceneryAmbience;                    // dew: Rect[]; mistBands: number[]; veilTo: number
  view: SceneryView;                            // focus: Pt; pathOut: Pt[] (nearest first)
  flora: SceneryBiome;                          // realm, biomes, climate, cultivated, also?, except? (ADR 0250)
  habitatWords: Record<Habitat, string>;        // how the planting sheet and placement name each habitat
  fauna: SceneryFauna;                          // unlocks: FaunaTable; water?, perches?, stands?, perspective?(x, y) (ADR 0248)
  sound: SoundSceneryId;                        // its sound profile in core/soundscape.ts SCENERIES: 'pond' or 'waterfall' (ADR 0283)
  motion?: () => SceneryMotion;                 // moving water over the painting: prepare() in parts, draw(ctx, t) pure in t (ADR 0282)
}
```
A scenery is consistent with itself: `art.scenery === id`, `art.scene === geometry`,
`light.sky === sky.layout` (`registry.test.ts` checks every registered one).

**Thumbnails** are not part of the contract: `thumbnail.ts` makes them from the renderer's overview,
the paint cache or the garden's pre-painted overview (S5b, ADRs 0285, 0339). The shipped one
(`thumb.webp`, ADR 0446) is taken with `npm run stills -- <garden>`: run it after changing how a garden's
overview looks, or `garden-stills.spec.ts` fails. The
sound profile became `sound` (S15, ADR 0283; `coast` is a profile without a scenery yet), and the
per-frame water animator became `motion?` (S9, ADR 0282).

## Flora (ADR 0250)
Each scenery offers its own species, from where they really grow. Its `flora` is its place in the
world: a realm, its biomes, a climate, whether people plant it (`cultivated`), and two escape
hatches, `also` and `except`, for what biology alone cannot say (each id with a comment why). A
species is offered when its `range` matches (docs/systems/plants.md › Flora). `main.ts` builds
`floraLookup(species, id => getScenery(id).flora)` once: the controller's `speciesIn`, the
reducer's `grows` and the dev hooks take it. The slot habitats (`water`, `shore`…) still decide
*where in a scene* a plant goes; the flora decides *which scene*.

| Scenery | Flora | Offers |
|---|---|---|
| Japanese garden | `japan · garden · warm-temperate`, cultivated | the 25 garden species (all `cultivatedIn: ['japan']`) |
| Waterfall | `japan · montane-stream, wet-cliff, temperate-forest · cool-temperate`, wild; `except: ['wisteria']` (the sprite hangs from a trellis) | 17: its own iwatabako, daimonjisō, iwakagami, wasabi, kurinsō, baikamo, mizubashō, hototogisu, yamabuki, taniutsugi, katsura, tochinoki; shared by biology: maidenhair fern, Japanese maple, violet, wild strawberry, silver grass |

**Adding a scenery**: give it a `flora` (extend `REALMS`, `BIOMES` or `CLIMATES` in
`src/plants/biomes.ts` if it needs a new tag, one line each) and its `habitatWords`, then check
`src/scenery/flora.test.ts`: once it is released (`available(new URLSearchParams())`) it needs
10–30 species, at least 2 per tier, at least 2 for each habitat its slots have, and at least 6
offered nowhere else. Its own species carry a wild `range` without `cultivatedIn`, so they stay
out of the Japanese garden.

## Who reads what
Each consumer takes the scenery's part as an option and defaults to the Japanese garden's; at
runtime the renderer passes the scenery on view down (`SystemContext.scenery`, see Switching).

| Consumer | Reads | Option |
|---|---|---|
| background (`scene/background.ts`) | `art.steps`; `GardenPainters.rock` (the boulder sprites; their atlas boxes are `rockBox`); `art.scenery` in `paintingKey`/`spritesKey` | the `SceneArt` (`createSceneSystem({ art })`) |
| sky light (`scene/sky-light.ts`) | `sky.rect`, `sky.shape`, `sky.paint`, `sky.paintWater`, `sky.layout`; the id in `skyPlateKey` | `createSkyLight({ sky, scenery })` |
| sun, moon, stars (`ambience/sky-layout.ts`) | `SkyLayout` | `sunDisc(s, sky)`, `moonDisc(s, sky)`, `stars(n, seed, sky)` |
| light plates (`ambience/cast.ts`) | `light` (trees, shrubs, sky, hooks), `geometry.lights`; the id in `lightPlateKey` | `createCastLight(scene, light, seed, { scenery })` |
| grade wash (`ambience/lighting.ts`) | `geometry.lights` (reserve radius `r`), `geometry.structure` (water hidden under it) | the geometry |
| ambience (`ambience/ambience.ts`) | `light`, `ambience` (dew, mist bands, veil), `geometry.eave`, `geometry.lights` (flame) | `createAmbience({ scenery })`, `addAmbience(renderer, { scenery })` |
| viewport (`render/viewport.ts`) | `view.focus` | `DEFAULT_FOCUS`; the renderer's `focus` option |
| wayfinding (`ui/wayfinding.ts`) | `view.pathOut` | `createWayfinding({ pathOut })` |
| watering can (`plants/system.ts`) | `geometry.structure` | the geometry |
| fauna (`fauna/system.ts`, `fauna/sim.ts`) | `fauna` (unlock table, water, perches, stands, perspective), `geometry` (pond, streams, rocks, path, slots, sky band) | `SystemContext.scenery`; `FaunaSim({ habitat })` (default: the Japanese garden's table, everything else from the geometry) |
| quiet line (`ui/format.ts`) | the table's arrival lines | `faunaTable(id)` |

## Switching (ADR 0243)
`src/scenery/host.ts` (`createSceneryHost({ store, renderer, getScenery })`) follows
`state.scenery` and calls `renderer.setScenery`; `main.ts` gives it the sceneries the URL flags
offer (an unavailable id reads as the Japanese garden). The renderer covers the stage with its
last frame, cuts the camera to the overview, re-inits every system with `SystemContext.scenery` and
cross-fades over 0.9 s once the new garden is ready (a cut under reduced motion); docs/systems/render.md.

| System | On a new scenery |
|---|---|
| scene (`scene/system.ts`) | puts its painting, sky, water and motion aside until the switch is over (`arrived`), for the way back; drops its jobs; paints `scenery.art` (or takes it from the paint cache) with `scenery.sky`; init blocks until painted |
| ambience (`ambience/system.ts`) | builds its engine again with the scenery's `light` and `ambience`; the weather, the time override and the reveal carry over |
| plants (`plants/system.ts`) | shows `gardenOnView(state, id)`: the finished plants and seedlings of that garden only; sessions elsewhere keep growing in state; watering applies only to a seedling on view |
| fauna (`fauna/system.ts`) | the new scene and the scenery's `fauna` (`setScene(scene, habitat)`), `resetResidents()`, that garden's unlocked rows and targets (ADR 0248) |
| audio (`main.ts` subscription) | `audio.setScenery(scenery.sound)`: the beds glide to the new profile and the mixer shows its palette (ADR 0283) |

A session from another garden that becomes active (started or switched to) dispatches
`scenery/view` first, in the same dispatch, so its garden is cut in before the glide to its
seedling. The timeline and the weather are shared: the active session's weather shows in any garden.

From the page: the dock's **Gardens** section (docs/systems/ui.md › Gardens, ADR 0244) lists
the available sceneries and calls `controller.showScenery(id)`. The UI reads the viewed
scenery's slots and habitat words through getters, so placement, the planting sheet, the
seedling framing, labels and the dev `slots()` hooks follow a switch.

Dev API: `sprout.scenery()` → `{ viewed, available, fade }`; `sprout.showScenery(id)` resolves
once the garden is ready (rejects an unavailable id). All four gardens are offered without a flag.

### Opening (ADR 0429)
`sceneryHost.opening` (`src/scenery/opening.ts`: `get()`, `subscribe(fn)`) is
`{ id, phase }` while a switch is under way, else null. Only the latest switch is reported.
When the scene cannot be painted (its chunk did not load: offline, say), `renderer.sceneryFailed()`
is true and the old frame stays; the host dispatches `scenery/view` back to the last garden that
painted (or leaves the visit) and the state becomes `offline` or `failed` until the next switch.
The scene still holds that garden's painting, so going back needs no download; what else cannot be loaded there is
left out (`renderer.uncover()`) and tried again when the browser reports `online`.
Choosing it again online loads it (Chromium retries the import; a browser that keeps the failure
fires `vite:preloadError` again and the page reloads once, ADR 0230).
The service worker precaches the painters, so this is mostly a first visit's case.

### Visits (ADR 0418)
`createGardenView(home, bus)` (`src/render/view-store.ts`) is what the renderer and the host read.
At home it is the home store. `visit.enter(state, label)` puts any `GardenState` in its place, in
memory; `visit.leave()` returns. Enter again to go straight to another garden.

| Who | During a visit |
|---|---|
| plants, fauna, ambience (through `SystemContext`) | the visited garden: its plants at once, its creatures by the same unlock tables, none announced; your daylight; no session, so no rain |
| scenery host | the visit's `scenery`; `scenery/view` on `view.store` switches among its gardens |
| controller, timer, widget, audio, saver, sync, UI | your garden: a session keeps ticking, chiming and completing |
| Gardens cards | take no picture (`drawOverview` refuses) |
| stage camera | plants cannot be picked; a session at home does not move it |

The change is the scenery switch above, in the same scenery too: the last frame covers the stage, the
systems start over with a new `SystemContext.visit`, then it fades. On return the host cuts the
camera to where it was when the visit began, or stays at the overview when your garden on view
changed meanwhile (a session became active in another garden). Leaving never changes your document.

`main.ts` holds it as `view`; await `sceneryHost.whenReady()` after `enter` or `leave`. Dev API:
`sprout.visit.enter(state, label?)`, `.view(sceneryId)`, `.leave()` (each resolves when ready) and
`.current()`. `sprout.state()` stays your garden; `sprout.plants` and `sprout.fauna` report what is shown.

### Switch times (S17, devlog 95)
Measured on the production build (`vite preview`) in headless Chromium on the owner's laptop while
it was loaded (everything under `nice -n 19`). *Ready* runs from the dispatch until `showScenery`
resolves (the new garden painted or taken from the cache); *settled* adds the 0.9 s cross-fade.
Three runs on desktop, two on the phone.

| Switch | Desktop 1440×900: ready (settled) | Phone 390×844: ready (settled) |
|---|---|---|
| cold: first visit to the waterfall, nothing cached | 5.8–7.0 s (6.7–7.9 s) | 2.4–2.8 s (3.5–3.8 s) |
| cold: first visit to the Japanese garden (booted on the waterfall) | 4.5–4.9 s | — |
| warm: back to the Japanese garden (paint cache hit) | 0.18–0.29 s (1.08–1.18 s) | 0.01–0.09 s (0.93–0.99 s) |
| warm: to the waterfall again (paint cache hit) | 0.38–0.57 s (1.24–1.46 s) | 0.16–0.20 s (1.03–1.09 s) |
| after a reload, to the waterfall (persisted cache) | 0.49–0.56 s (1.35–1.44 s) | 0.20–0.22 s (1.07–1.10 s) |

Every warm switch was one cache hit and no paint. The waterfall's warm switch is a little slower
than the garden's: its falls' motion paints its sprites (about 90 ms of parts) before the scene is
ready. The cold paint runs in parts between frames, so the page stays responsive while it waits.

## Paint cache (ADR 0242)
Every key starts with the scenery id: `japanese-garden|s7|normal|0,0,1600,1000@1.5|2400x1500`
(`scene`, `scene-detail`), `japanese-garden|s7|normal@1.5` (`scene-sprites`),
`japanese-garden|s7|midday|…` (`sky-plate`), `japanese-garden|ambience-cast|sunset|…` (`light-plate`).
`src/scenery` is one of `PAINT_ROOTS`.

## Lazy painters (ADR 0341)
Each scenery's painters are a chunk of their own, loaded the first time one of its paints has to
run. With a warm paint cache they are never requested.
- `<id>/painters.ts` exports its `GardenPainters`: `steps(art, only?)`, `rock?`/`tuft?` sprites,
  `sky: { paint, paintWater }` and `light: { shadows?, lights? }`. Nothing imports it statically.
- `index.ts` (the Japanese garden's `art.ts`) makes one handle,
  `lazyPainters(() => import('./painters').then((m) => m?.X_PAINTERS_LOADED))`, and puts it on
  `Scenery.painters`, `art.painters`, `sky.painters` and `light.painters`.
- `motion` imports its own module (`motion.ts`, `falls.ts`): the motion's sprites are painted on
  every visit, so they do not drag the landscape painters in.
- What stays eager is data: geometry, layout, slots, flora, fauna habitat data, the sky's layout,
  rect and shape, the light's trees, shrubs, sky layout and grades. Keep painting code out of the
  modules these import, or it lands in the first view again.
- Sync painting (`paintSceneSync`, `paintJob`, `backgroundSteps`, the studio, unit tests) needs
  `await scenery.painters.load()` first; `paintScene` loads them itself.
- **The oasis's shared shapes** live in `oasis/shapes.ts` (devlog 149): `WALL_FACES` and
  `copingLine`, `FALLEN_STONES`, `NEAR_STONES`, `BASIN_STEPS`, `SLUICE_GATE`, `planPalm`,
  `BIG_PALM_SHAPES`, `GROVE_PALMS` and the `PalmShape` type. The wildlife data, daylight, the
  motion and the painters read them from there, so the oasis's `paint-*` modules are only in its
  lazy chunks. A shape eager code needs goes into `shapes.ts` (or `layout.ts`, `geometry.ts`),
  never into a `paint-*` module. `lazy-painters.spec.ts` checks that a Japanese garden visit,
  first or warm, loads none of the oasis's paint code.

## Adding a scenery
1. A folder `src/scenery/<id>/` with its geometry, painting data (`SceneArt`), `ScenerySky`,
   `LightArt`, `SceneryAmbience` and `SceneryView`, gathered in `index.ts`, and its painters in
   `painters.ts` behind a `lazyPainters` handle (see Lazy painters).
2. Register it in `registry.ts` and its unlock table in `fauna.ts`, and name its `sound` profile;
   keep `available` false behind a dev flag until it is done (the waterfall's was
   `?dev&scenery=waterfall` until S17), then return true and check `flora.test.ts`. Its
   wildlife: `<id>/fauna.ts`, a table (rows name creature kinds; rows without a module are skipped)
   and, where the geometry alone is not enough, water, perches, stands and perspective
   (docs/systems/fauna.md › Sceneries).
3. Studio entries for everything it paints (`*.studio.ts`).
4. Nothing else changes: the consumers above already read the scenery.

## Waterfall (ADR 0245)
A rocky waterfall in the same watercolour style, offered to everyone since S17. S4 set its
geometry, slots and numbers; its painters are S6–S8, the animated falls S9, its daylight S10, its
wildlife S11 and the C tasks, its own species the W tasks and its sound S15. Its composition map
is in the studio: `waterfall-map/map` (and `waterfall-map/placeholder`, the flat shapes it began
with).

```
y    0 ┌───────────────────────────────────────────────────────────────────────────┐
       │ · stars (y 26–186) · · ·                    ·   · moon arc (990→1150→1300)│
  200  │ crown woods ▲(60,200)            buttress ▲(780,214)        · open sky ·  │
       │ ╲___ cliff-3 L      notch 250  ╱╲ cliff-5     ╲ sunset ○980    ○1270 sun- │
  296  │     ╲___ ledge hi ═  ┃lip┃  ═ ledge hi          ╲_______________ rise ____│
  336  │ cliff    ledge mid ═ ┃   ┃  ═ ledge mid          far ridge 344–372 (pale)  │
  448  │ face     ledge lo  ═ ┃fal┃  ═ ledge lo           far plain (bank-17/18)    │
  530  │  (stone)            ┃ls ┃                  ╲flank                        │
  598  │──cliff foot──╮ ╭────┸foot┸── plunge pool ───╮        rock-right (1340,650) │
       │ cliff-1 T    │ │ pool-3   pool-4  pool-1 L  pool-2 L╲                      │
  748  │ bank-5 L     ╰─┴──────────────── near edge ─╯  ╲ stream                    │
       │ bank-6 L    trail ▒ (650,760)…(680,968)    bank-10    ╲  (S, widening)    │
       │ bank-7 M         ▒ ▒ ▒                     bank-11 L   ╱  bank-13/14 L     │
 1000  └──────────────────▒─────────────────────────────────╱──────────────────────┘
```
- **The falls are the subject, so they sit off centre** (x 542–688, about a third of the way in),
  between a broad cliff on the left and a narrower buttress on the right. They drop one sheet
  (296 → 606) from a notch in the cliff top. The lip is about 37 units under the notch's skyline,
  so the upper gorge shows behind it and the water does not pour out of the sky.
- **The skyline is broken rock** (S6b): the crown steps down toward the falls in blocks, the
  notch's skyline is the far gorge's top, the buttress's crest steps up, and its flank steps down to
  the ridge in jointed blocks of uneven size. `BUTTRESS_END` is the buttress's right edge under the
  skyline, where the far ridge meets it; `FAR_RIDGE` and the sky plate follow it.
- **The skyline decides the light.** The crown woods are highest at the left edge (y 200), and the
  buttress beside the falls is the tallest rock there (y 214). Its flank falls away to a low far
  ridge (y 344–372). The right 40 % of the frame is open sky for the daylight phases: the sun sets
  at x 980, on the buttress's right shoulder (`WATERFALL_SUN_SKY`; the layout still says 1040), and rises at x 1270 over the far ridge (horizon y 384,
  under the ridge, so the sun climbs out from behind it). The moon arcs between them. The stars
  stay above the crown (y 26–186), with a gap round the moon's arc. `WATERFALL_SKY_LAYOUT`.
- **The plunge pool** (x 452–1010, y 597–748) lies against the cliff's foot: its back edge is the
  cliff's base, and the waterline (598) is the far edge the cliff's reflection mirrors about. The
  falls' foot (615, 608) is in its back-left. The calm right half holds the large water slots.
- **The stream** leaves the pool's right end at (985, 704) and winds toward the viewer in an S,
  widening from 48 to 120 units, and leaves the bottom at x ≈ 1080. It is moving water: no
  reflections, no striders (`streams`). Its banks are `stream-*` shore slots.
- **Six ledges** at three heights either side of the falls (`LEDGES`) carry the `ledge-*` rock
  slots. The trail's six stepping stones climb from the bottom (680, 968) to the pool's near edge.
  Their near edges are `view.pathOut`, where the guiding path leaves the painting.
- **Portrait crop**: focus (760, 560). Phones see x 460–1060: the whole falls, most of the pool,
  the ledges beside the falls, the trail, the stream's start and the setting sun.
- **Depth on a cliff** (ADR 0245): ground slots use `perspectiveScale(y)` as in the garden. A
  plant on a ledge stands at the cliff's depth, not at the depth its y would give on flat ground.
  The cliff's foot is at 0.76 and it leans back, so the low, mid and high ledges are 0.72, 0.68
  and 0.64, and the crown is 0.6 (`CROWN_SCALE`). Each slot carries its scale. `Slot` is unchanged.

### Slots (49)
| Habitat | Count | Where | Sizes |
|---|---|---|---|
| water | 4 | `pool-1…4`, the pool's calm right half, ≥ 80 from the falls' foot | 2 large (the lotus's), 2 medium |
| shore | 9 | `bank-1…4` the pool's rim, `stream-1…5` the stream's banks | 1 large, 7 medium, 1 small |
| meadow | 12 | `bank-5…16` the grassy banks left of the trail, between the trail and the stream, right of the stream | 1 tree (`bank-16`, the right edge), 5 large, 6 medium |
| path | 6 | `trail-1…6` beside the stepping stones | 1 medium, 5 small |
| back | 7 | `cliff-1` (tree, the left foot), `cliff-2` (the buttress's foot), `cliff-3…5` the crown, `bank-17/18` the far plain | 1 tree, 2 large, 3 medium, 1 small |
| rock | 11 | `ledge-1…11` on the six ledges | 2 medium, 9 small |

Every species has a compatible slot. The lotus has 2 (`pool-1`, `pool-2`). The black pine has 1
(`cliff-1`), and the other trees have 2. Ledge plants never stand over the base of a plant higher
up, and no plant box covers more than a fifth of the falls. Tree crowns keep clear of the ledges
and the sun's paths. Plants at the same depth overlap by at most half their footprint at 1.25×.

### Painting
Steps, back to front (`only` filters by element):

| Step | Element | Who | What |
|---|---|---|---|
| `far-ridge` | `ridge` | S8, PV2 | two forested ridges, mist, stands of cedar |
| `banks` | `banks` | S8, PV2 | the moss ground, one light field (soft) |
| `meadow` | `banks` | S8, PV2 | the moss itself: short dabs, off the cliff and the water |
| `grass` | `banks` | S8, PV2 | wisps of grass, young ferns, seedlings |
| `thickets` | `ridge` | PV2 | azalea and dwarf bamboo on the far banks |
| `trail` | `path` | PV2 | the trail's damp earth, litter and gravel |
| `gorge` | `gorge` | S6 | the upper gorge behind the lip |
| `cliff` | `cliff` | S6, AW1 | the cliff left of the falls, the alcove behind them, the crown's lip |
| `buttress` | `cliff` | S6, AW1 | the buttress right of the falls |
| `ledges` | `ledges` | S6, AW1 | the six ledges and their moss |
| `crown-woods` | `woods` | S8, AW2 | fir, cedar and broadleaves along the cliff top, roots and turf over its lip |
| `overhang` | `woods` | S8, AW2 | a pine and a maple leaning out over the cliff edge |
| `ferns` | `ferns` | S8, AW2 | sword ferns at the ledges' ends, in clefts and at the cliff foot |
| `pool` | `water` | S7, PV2 | the plunge pool: shade, deep heart, bed, reflections, churn |
| `stream` | `water` | S7, PV2 | the outflow stream: channel, cobbles, current, riffles |
| `shore`, `stream-shore` | `water` | PV2 | the banks of pool and stream: moss lips, stones, gravel, sedge |
| `falls` | `falls` | S7 | the falling sheet (still) and the foam at its foot |
| `foreground` | `near` | S8, PV2 | stones lying in the moss, grass tufts |
| `margins` | `near` | S8 | the garden's unpainted-paper margins (soft) |
| `stones` | `path` | S6, PV2 | the trail's stepping stones (the garden's slabs, wetted and mossed) |

**The rock (S6, repainted in AW1: `cliff-form.ts`, `paint-rocks.ts`).** Painted on white like the garden
(ADR 0021), lit from the upper right (`ROCK_LIGHT`, −0.95: the sun sets and rises right of the
buttress), in parts.
- *The form* (`cliff-form.ts`) is data, fixed by name; only the brushwork follows the art seed. The
  rock is jointed volcanic stone: near-plumb joints at uneven spacing cut each face (`LEFT_FACE`,
  `BUTTRESS_FACE`) into columns, beds cut the columns into blocks, and each block has a depth (how far
  it stands out) and a tone. Three beds each side are the ledges, exact along `Ledge.edge` and wandering
  only past its ends. The buttress's joints drop from the risers of its stepped skyline.
- *Shading follows the depths* (`paintFace`): where a block stands out, its left side and the rock left of
  and under it are in shade, its right edge and its top are lit. A block that sits back is therefore a dark
  recess with no mark of its own. Finer cooling joints run part way through the wider blocks.
- *Wet and dry* (`wetAt`): the spray reaches 28 units from the falls at the lip and 74 at the foot. In it
  the stone is dark and greenish, stains are wet runs and moss is thick; the outer ends are warm and dry,
  with rust and grey streaks. The dark either side is what makes the falls read as white.
- *The exact edge* (S6b): a wash smooths its outline, so the rock is an opaque fill of a hand-cut outline
  (`rough`) and every wash is clipped to it.
- *Gorge*: the notch is cut out of the cliff's body down to the lip (`cliffBody`). Three spurs overlap from
  either side, the farthest a cool haze, with mist at each foot, a crease and beds on the near ones, and
  far trees. All of it is clipped under the notch's skyline: above it the sky plate darkened the haze into
  a hard blue band.
- *Crown lip*: earth and moss hang over the rock's top edge where the woods stand.
- *Buttress*: its flank turns under toward its foot in three soft shades; the treads of the stepped flank
  are lit.
- *Ledges*: a hard slab broken into blocks of uneven height, some fallen away; a lit tread of uneven depth
  with a thin shade where the wall meets it; an undercut deep in places and gone in others; moss in uneven
  runs with tongues, thickest toward the falls. The lip stays on `Ledge.edge`: slots and perches are
  unchanged.
- *Cost*: marks of all pigments go wet into one layer per kind (`mixBatch`, `liftBatch` in
  `rock-marks.ts`) and dry once. Those helpers copy the coast's `rock-kit.ts`: importing it would make
  every visitor of this garden load the coast's chunk (`prepaint.spec.ts`).

**Boulders (`sprites.ts`, PV2).** `SceneArt.rockSprites` replaces the garden's boulder for this
scenery (same `rockBox`, so the atlas layout is unchanged in shape). The stones are cut and painted by
the garden's `paintBoulder` (docs/systems/scene.md › Boulders) with a `BoulderLook`: this garden's nine
forms, its volcanic stone (`bank`, warm grey; `river`, near slate) and a cooler moss. `paintBoulder`
lights from the upper left and this garden from the upper right, so a form is turned over
(`turnedForm`), painted, and the picture flipped. A boulder within 24 units of the pool or the stream
is *wet* (`isWetRock`): its foot stands in the water, dark, with moss only on top. The others are mossy
from foot to crown. Their reflections mirror the flipped outline.

Studio: `waterfall-rocks/cliff`, `/ledges`, `/gorge`, `/buttress`, `/boulders` and `/scene` (the whole painting so far).

**The water (S7, `paint-water.ts`).** On white, in parts, in a cooler, bluer celadon than the
garden's still pond (`WATER`: light, mid, deep, a warm `shallow` and the sheet's grey-blue).
The pool and the stream come after the ledges and before the stepping stones; the falls come
after both, so the sheet lies over the cliff's alcove and its foam over the pool's back edge.
Boulders are sprites, drawn over the whole background, so every boulder sits on the water.
- *Falls*: the sheet's paper is reserved by two lifts (0.8 over the outline, full over its inner
  80 %), so the alcove's dark glaze shows faintly through the thin edges. `WET_ROCK` washes in
  broken vertical runs down both edges are the cliff glimpsed through the thinnest water. A soft
  glaze shades the left half (the light comes from the upper right). Then vertical strips
  (`sheetAt` follows the sheet as it widens) in the sheet's grey-blue or the water's mid, each
  faded at one end, leave white paper between them; thin lifts pull a few bright threads back
  out. The lip is a darker glassy roll with a lifted gleam. The foam at the foot is nine soft
  lifts in a flat mass, a cool shade under it and a misty lift up into the sheet's base.
- *Pool* (PV2, `paint-pool.ts`): one wet layer, as in the garden's pond: shade from the cliff along the
  back, thin under the falls; a deep green heart round the plunge; the warm bed rising toward the near
  edge. Then the cliff's blocks as wavering upright passages, the boulders' reflections and the cobbles
  of the bed; then light: the falls' broken white column, rings of churn, foam carried to the outflow. A
  dark wet line closes the join where the cliff stands in the water. There is no pale rim: the reserve
  is exactly `POOL_EDGE`, which water and shore share.
- *Shores* (`water-form.ts`, `paintShore`): damp moss lost outward, a lip that overhangs where the bank
  faces the viewer, gravel where the trail arrives and inside the stream's bend (`GRAVEL`), stones in
  clusters, sedge. Stones and sedge keep clear of the slots; none where the cliff meets the pool.
- *Stream* (PV2, `paint-stream.ts`): shallow water over cobbles, deepest on the outside of each bend.
  Everything on it is drawn along the flow (`thread`, on the curve `streamAt`), white at four riffles
  and round each standing stone. Its first water is lifted into the pool's in soft steps, so no line
  crosses the outflow.

Studio: `waterfall-water/water-falls`, `/water-pool`, `/water-stream` and `/water-scene`.

**The ground (PV2, `land-forms.ts`, `paint-land.ts`).** Painted first, under the cliff and the water's
reserve, neutral daytime only. As in the Japanese garden (docs/systems/scene.md › Ground), washes, dabs
and grass all ask one function how light a place is (`lightAt`), so no bank has an outline.
- *The light*: `BANKS` are low rises lit on the right; the hollow behind each crest is dark, and the edge
  between them is found in places and lost in others. The cliff's foot is in shade and the soil darkens
  within some 30 units of the water (`waterDist`). `calmAt` thins the marks where a plant may stand.
- *Moss*: greener and cooler than the garden's (`MOSS`), paler with distance, thin toward the margins.
- *Trail*: dark damp earth, needles and leaves trodden in, moss creeping over both edges (`bareAt`). The
  stones are the garden's cut slabs with a wet glaze and moss on their shoulders.
- *Small things*: `FIELD_STONES` sunk in moss, `TUFTS`, young ferns in the shade, all off the slots.

**The distance (PV2, `paint-distance.ts`).** The far ridge keeps its line (the sky's edge) and gets spurs;
a nearer ridge is crested with trees; stands of cedar (`STANDS`) rise from mist at the far meadow's edge,
low behind `bank-17` and `bank-18`; thickets (`THICKETS`) sit on the far banks. All paler than a plant.

**The woods (AW2, `paint-woods.ts`).** A cool-temperate edge: fir, cedar (sugi) and broadleaves (katsura,
horse chestnut) on the lip, a pine and a maple over the drop, sword ferns by the ledges. Lit from the
upper right, like the rock. Leaves and wood dry with `source-over`, so neither sky nor rock shows through.
- *Two sets of leaf tones.* The sky plate is multiplied over everything above the skyline and nothing under
  it. `CONIFER`, `BROADLEAF` and `MAPLE` are mixed light and yellow for above; `HANGING` is the same green
  for turf, trailers and fern hearts below. A mark in the wrong set shows the skyline as a line.
- *Crown woods*: soft shade on the rock, the trees behind (`d` hazes them), the trees on the lip, then roots,
  trailing stems, tongues of turf and low shrubs over the edge, with gaps. `WOODS_TREES` is a fixed list:
  over the crown slots (`cliff-3`, `-4`, `-5`) only hazed trees of 40 units or less.
- *Sprays*: a crown is a set of sprays (`laySpray`): a broken dark heart, then leaves gathered by tone and
  laid dark to light. The mark is what tells the kinds apart: leaf, maple leaf, needle tuft, cedar shoot.
  A fir is tiers of drooping boughs round a visible trunk.
- *Overhang*: `OVERHANG` keeps the trunks and crowns of S8; every spray hangs on a limb from the trunk.
- *Ferns*: `FERN_SPOTS`, uneven in size. A frond is an arching stalk with leaflets that taper at both ends; its
  upper half is light, its lower half dark. More fronds lean to the open side.
- One wet layer a group of neighbours, dried once; a layer outside the view is skipped.

Studio: `waterfall-veg/veg-banks`, `/veg-woods`, `/veg-ferns` and `/veg-scene`.

### Daylight (S10, ADR 0247)
The painting is on white with no sky step; the sky is the daylight's plates (docs/systems/daylight.md
› Waterfall). `sky.ts` paints the four skies in the garden's language, the glows and cloud banks
over the far ridge on the right, clipped to `plateSky()` (7 units under the cliff, down the buttress's
right edge, 40 over the ridge; a longer hang tinted the flank, so it read see-through; each base
wash covers `openSky(48)`, so its smoothed edge falls under the clip, not over the stepped rock), its lower
edge then taken off in one soft ramp (`softenEdge`: 5 units on the rock, 36 down the ridge; the clip alone showed
the plate's pixels as a staircase), then the far ridge's distance glaze unclipped. The pool
plate darkens toward the cliff's back edge. `light.ts` adds the rock's shadows (always to the left:
both low suns are right of the buttress), warm light on the sun-facing rock and moonlight on the falls
and their spray. Grades stay global. Studio `waterfall-daylight`.
`WATERFALL_SUN_SKY` (`sky.ts`) is the layout with its sun side, `{ sunrise: 1, sunset: 1 }`, used as
both `sky.layout` and `light.sky`: the shared plant and boulder shadows fall left and the rims face
right at both low suns (ADR 0284). It also moves the setting sun to x 980 so its whole disc stays
inside a phone's 600-unit crop (x 460–1060) at every altitude it shows (devlog 98).

### Wildlife (S11, ADR 0248)
`fauna.ts` holds the waterfall's whole unlock table: the striders (`margin`: they keep to the
pool's edge), the dipper and a maple leaf from the start; then the damselfly, iwana, a red
dragonfly, swallowtails, bees, a wagtail, the yamame, sawagani, kajika (no water plant needed),
house martins, fireflies (night only), the heron and the rare crested kingfisher
(docs/systems/fauna.md › The waterfall's table). Rows whose creature is not painted yet are
skipped. Still water is `POOL` minus `FOAM` (an 84 × 30 ellipse at the falls' foot); `STREAM` is
moving water; the water layers clip to both. Perches are the six `LEDGES` edges and the four wet
rocks (`rock-foot`, `rock-pool-left`, `rock-outflow`, `rock-stream`). The heron wades at three
stands on the pool's back edge right of the falls. `waterfallPerspective(x, y)` is
`perspectiveScale(y)` outside `CLIFF`; inside it runs from `CROWN_SCALE` under the skyline through
the shelves' mean heights and scales to the cliff foot, within 0.02 of every slot.

### Motion (S9, ADR 0282)
`falls.ts` animates the falls over the still painting, never over a cover of its own. The
painting's streaks stay as the sheet's structure, and three kinds of marks fall down it:
- *Surges*: wide, pale, greyed shades (`SURGE`, the sheet's colour moved toward stone and off the
  cyan), 8–15 % of the sheet's width, overlapping, two per lane, out of phase.
- *Lights*: lifted white spindles between them, which veil the painting's streaks as they pass.
- *Threads*: eight thin bright lines, falling a little faster.

Each mark is a spindle sprite with a long tail that dissolves (faded toward the top) and a short
rounded head with a watercolour edge. A pointed head reads as an icicle. A mark is drawn between
its tail's and its head's heights on `dropAt`. Water leaves the lip at 40 units/s and reaches the
foam at 120 (constant gravity, `FALL_S` ≈ 3.9 s), all played at `TEMPO` 1.25× (the owner's pace, so
about 3.1 s on screen; foam and spray too). The sprite stretches as the water speeds up, and
it is born out of the lip and swallowed by the foam by length and alpha, never cut flat. Lanes
fall at 0.8–1.2× speed, fastest in the middle. Each pass draws its sprite, length, lane jitter and
strength from a 96-entry table (a weak draw skips the pass), so a lane repeats only after 32
passes (about 4 minutes), and the lanes' cycles do not share a period.

At the foot, five cool shades (`FOAM_SHADE`) roll round small loops and breathe in the foam, so it
has body and not just a white band. Twelve white puffs, two out of phase at each of six places,
swell, rise and spread outward, then sink. The spray is three faint wisps (alpha ≤ 0.24, painted
at 1.5 px/unit) rising 50–90 units off the plunge over 11–16 s, drifting right on the draught.

The sprites (20, at 3 px/unit, threads at 5) are painted in about 500 parts (≈ 90 ms in all,
2–3 ms the longest) and sealed into `ImageBitmap`s. A frame only blits them, a few dozen
times. The motion draws on `waterSurface`, under the light plate, so noon, sunset and night tint
it like the painting. It skips its draw when the view misses `MOTION_BOUNDS`. Under reduced
motion the scene never creates it (`still: true` also draws nothing). `freeze()` holds `t`.
Studio: `waterfall-falls-motion/falls-sheet`, `/falls-foot`, `/falls-sprites`.

### Left for later tasks
- S10b: the shared shadows and rim light still follow the garden's sun side (boulder shadows fall
  right, rim light comes from the left, while the waterfall's low sun is on the right).
- S5b: the Gardens thumbnails are camera stills, not painted from each scenery's cached overview.
- A cold first visit paints for several seconds on a loaded laptop (Switch times).

## Oasis (phase 13, ADR 0300)
A tended palm grove in the Draa valley, from draft A ("Ksar & palmeraie", devlog 102): the red
bluff with its ksar on the left, terraces stepping down to a stone basin fed by a seguia, big
palms on the right and the oued bending past the viewer's right foot. O1 (devlog 105) made it a
scenery behind `?dev&scenery=oasis`; O8 (devlog 140) released it to everyone. O2 (devlog 107) reframed it and paints its rock; O3 (devlog 110)
paints its water, O4 (devlog 112) its land and vegetation; no draft step runs any more (`drafts/a` is a record). O5 (devlog 114, ADR 0301)
paints its daylight. O6 (devlog 117) adds `motion`, and O7 adds its own `sound` (it borrows `pond` for now).
O1b (devlog 119) adds medium sand and river slots, lowers the moon, deepens the far range and stills the basin.
Composition map: studio `oasis-map/map`. Rock: studio `oasis-rock`. Water: studio `oasis-water`.

- **Composition** (O2, `layout.ts`, `ksar.ts`): the ksar spans x 430–898 on the bluff's seat at
  y 318. The tallest horn tip is at y 152, so a 16:9 screen (which shows y 70–970 round the focus)
  keeps about 80 units of sky above it, clear of the corner controls. The bluff is a rounded
  conglomerate ridge on the left (top y 216), broken down to the ksar's seat, with a rounded,
  broken shoulder on the right (x 900–1022) falling to its foot by the basin. The basin is seen
  at eye level (O2d, devlog 121): a shallow band whose sides run to `BASIN_VP` (810, 340) on the
  horizon (`towardVp`). Its near rim runs x 506–1114 at y 640, its far rim x 585–1035 at y 562
  (78 deep, the far rim 0.74 of the near's width). `BASIN_RIM`: far coping 6 (a sliver: a thin top
  and the inner face below it), near coping 10, side coping 22 wide at the near rim, near outer
  face 24. The water runs y 568–630. The middle terrace wall runs on to the basin's far-left
  corner, and the sand behind the basin takes a pale trodden patch and two sets of short ripples.
  Grove palms begin at `GROVE_FROM` 1030, right of the notch.
- **Skyline**: `SKYLINE` is sampled every 2 units from the painted silhouette (`silhouetteAt`:
  the bluff, every block's front and flank with its horns and crenels, the far range right of
  x 780). Each sample takes the lowest edge within a step either side, plus 1, so the sky plate
  runs into every gap between the towers. Palm crowns are not cut out: the sky's wash
  multiplies over them, as it does over the waterfall's crown woods. At night that reads as
  the crowns going blue-dark against the sky, which is right, so O5 kept it.
- **Near ground** (shaped by O2, reshaped and painted by O4): `NEAR_PLOTS` either side of the
  footpath, the low `BUNDS` curving across (no change of level, so no lift), wet sand along the
  seguia's last run (`WET_SAND_HALF_WIDTH`), and the footpath's trodden band (`PATH_HALF_WIDTH`).

- **Water**: the basin's water inside its coping is the still pond (`BASIN_WATER`, the reflections'
  waterline at its far edge, y 568). The seguia's three runs, the sluice and the oued are
  `streams`. The sand bars inside the oued are land (`OUED_BARS`, the big one the layout's `BAR`). There are no boulders or stepping stones yet.
- **Terraces** (ADR 0300): ground and copings on a raised terrace take `perspectiveScale(y + lift)`.
  The lifts are high 70, middle 36 and grove 24, the wall drops in front of each.
- **Sun** (ADR 0300): both low suns stand in the notch between the bluff's shoulder and the grove,
  as the painting is lit from the right. Sunset is at x 920 (sinking behind the shoulder right of
  the east tower) and sunrise at x 990, both over horizon y 340.
- **Moon**: its arc runs (1040, 232) → (960, 150) → (926, 200), so its top is at about y 149 (O1b;
  it was 110). On a 16:9 screen (y 70–970) the whole disc stays at least 60 under the top edge,
  clear of the corner controls and the paper's edge.
- **View**: the focus is (730, 520). The phone crop (x 430–1030) holds every tower and house, about
  90% of the basin's water, and both suns. `pathOut` is the `FOOTPATH` from the bottom edge to the basin's near rim. O4 paints it.
- **Flora**: `{ realm: 'n-africa-arabia', biomes: ['desert', 'wetland'], climate: 'arid',
  cultivated: true }`. None of the Japanese species is shared by biology (docs/research/oasis-biome.md),
  so it offered none until the phase 13 art queue landed. The coast's olive is shared back: it is
  the commonest fruit tree of the Moroccan oases (`cultivatedIn` names `n-africa-arabia`, GP1). That is why it stays behind the flag:
  `flora.test.ts` holds its invariants for released sceneries only.
- **Wildlife** (OK0, ADR 0304; docs/systems/fauna.md › The oasis): `fauna.ts` is the table: the
  creatures it shares by biology (striders, a gold leaf, the cabbage white, bees, the swallowtail,
  swallows, a rare heron) and its own eight, from the house bunting at the start to the rare white
  stork at 20 plants. Their rows are skipped until each creature's module exists. `wildlife.ts`
  says where they live, from the real shapes: the basin still and the channels and oued moving;
  perches on the three terrace walls' copings, the basin's rim (near, far and both sides), green
  front fronds of the big and the near grove palms, the middle tower's top (the stork's `NEST`),
  the sluice gate's posts and the painted stones; five damp plots and terrace strips for the
  hoopoe; the terrace walls' faces and the basin's near face for the gecko; heron stands on the
  basin's submerged steps and in the oued. `oasisPerspective(x, y)` is the slots' rule: a raised
  terrace and its coping take its lift, a wall face its coping's scale, the basin's near face its
  rim's; the fronds and the tower carry their own scale.

- **Daylight** (O5, `sky.ts`, `light.ts`; docs/systems/daylight.md › Oasis): four desert skies
  clipped to `plateSky()` (4 under the rock, up to 44 over the far range), a turquoise basin plate
  in every phase, shadows always to the left (bluff, towers, walls, coping, the big palms' long
  diagonal shadows), warm light on the ksar, shoulder and palms at low suns, moonlight on the
  basin, and its own golden grades (`OASIS_GRADES`, `LightArt.grades`, ADR 0301). Plants take
  the sky's sun side (right at both low suns). Studio `oasis-daylight`.

### Slots (55)
| Habitat ("words") | Count | Where | Sizes |
|---|---|---|---|
| water ("in the shallows") | 8 | `basin-1…5` (with `basin-5` in the overflow corner by the sluice, for the cattail), `shallows-1/2` in the oued, `shallows-3` (medium) mid-river above the big bar's head, clear of every bar (O1b) | 2 large, 4 medium, 2 small |
| shore ("by the water") | 13 | `rim-1…5` before the basin's near face and by the sluice, `seguia-1…3`, `oued-1…4` (`oued-1` and `oued-3` large, for the oleander on the oued bank), `bar-1` | 2 large, 4 medium, 7 small |
| meadow ("in the plots") | 13 | `plot-1…7` on the basin terrace, `plot-8/9` on the middle terrace, `bed-1…4` in the beds behind the basin (O12) | 3 large, 5 medium, 5 small |
| path ("on the sand") | 6 | `walk-1…6` either side of the footpath; `walk-3` and `walk-4` (medium, one each side, for the desert hyacinth) stand off the line of `walk-5/6` behind them (O1b) | 2 medium, 4 small |
| back ("under the palms") | 7 | `high-1` (tree, the left edge under the bluff), `high-2`, `grove-1` behind the grove's wall, `palm-1` (tree, among the big palms), `palm-2`, `foot-1` (large) and `foot-2` at the bluff's foot behind the beds (O12) | 2 trees, 1 large, 3 medium, 1 small |
| rock ("on the walls") | 8 | `wall-1…5` on the copings, `talus-1…3` at the bluff's foot | 8 small |

No plant stands over the base of a slot on a terrace or wall behind it, and no tree hides a slot
behind it. `talus-2` stands at the shoulder's foot, right of the basin, on the basin terrace.

**Behind the basin** (O12, devlog 137): the band between the basin's far rim (y 562) and the
bluff's foot (y 460–478) holds four irrigated beds (`BACK_BEDS`, fronts at y 552, backs at 514,
sides running to `BASIN_VP`) fed by a head ditch (`BACK_RUNNEL`) from the pool at the first
fall's foot. `bed-1…4` (meadow, small and medium) stand in the beds; `foot-1` (the band's one
large) and `foot-2` (back) stand above the ditch, and `talus-3` under the bluff between them. The
1.25× box of every slot there stays under the ksar's seat (y 318) and above the far rim, so no
plant covers a tower or the basin. The basin's water plants stand in front of the beds and hide
part of them; the slots sit between the basin slots' x where they can.

### Rock (O2, `paint-rocks.ts`)
Two steps, `bluff` then `ksar`, painted in parts (ADR 0226, 0238). Both use the same golden-red
earth (`EARTH`), so the building grows out of the rock. The sun is on the right (ADR 0300).
- **Bluff** (O10, devlog 131; second pass O13, devlog 138): a hand-cut outline (noise ≤ 1.8,
  inside the sky's hang), painted as a Draa sandstone cliff. Its form is fixed (`BLUFF_FORM`,
  seeded by name, so only the brushwork follows the art seed): seven V gullies (two of them
  shallow creases where buttresses have merged, stopping short of the scree), buttresses 89–162
  wide between them, four hard beds and seventeen soft ones at uneven spacing. The shoulder's
  prow has no gully.
  - A red-ochre body, rosier and deeper on the left, golden toward the shoulder; the left ridge's
    west face a cool shade plane with its crown and stepped east side lit; the prow's face to the
    sun with a core shade further in.
  - **Strata** (`paintStrata`), shared by the whole face, never per buttress: the soft beds as thin
    broken lines that run on over several buttresses and fade, and broad faint bands of redder or
    paler sandstone between beds.
  - **Buttresses by plane** (`paintButtresses`), not rounded: the west side of each a flat
    violet-brown shade plane (`PLANE`) with a crisp arris that leans and jogs back at some hard
    beds, lost toward the foot; the east side a narrow lit plane. Some faces turn through two
    facets (a slanting arris, the west facet half in shade), some are fluted by long soft grooves.
    The arrises catch a broken lit line.
  - **Gullies** (`paintGullies`): a V in shade that tapers to a point over its scree cone, darkest
    high up where it bites deepest, the east wall in shade and the west wall lit. No cleft hangs
    below.
  - **Caprock** (`paintCaprock`): each hard bed, and a cap just under the rim (left of the
    shoulder), runs as long bands across the buttresses, broken where a stretch has fallen: a lit
    top of varying thickness over a dark undercut that is lost downward. The lip stands 2.5 proud
    of each gully wall. Up to five flat-topped alcoves sit under the hard beds, with a lit floor.
  - **Varnish** (`paintVarnish`): soft sheets under the lips and the rim, tapering and lost
    downward, with a few streaks through them.
  - A scree apron at the foot: a pale granulating wash laid over the face's foot, a cone at each
    gully's tip (pale on its sun side, shaded on the west), pebbles, a few fallen blocks; the scree
    spills onto the terrace. A warm bounce along the foot and a lit rim where the skyline turns to
    the sun.
  - Cost: marks of a kind are filled into one wet layer and dried once (`wetBatch`), not glazed
    one by one.
- **Ksar** (`ksar.ts`, deterministic shapes; O9, devlog 130): two courtyard palms, then six
  houses (three far ones stepping up behind three near ones), three pisé towers tapering 9 % a
  side, and three ruined curtain walls. No edge is ruled: the sides carry a slow bulge and a
  little crumble. Towers end in rounded, blunt corner horns with worn round merlons between;
  houses in a low parapet of small rounded merlons; curtain walls in an eroded crest with a
  breach worn to a saddle and sharp notches where chunks came away.
- **Ksar painting**: each block has its own earth (`tintOf`: the towers vary a little warmer or
  redder, the houses paler and cooler as they step back). A block's flank (the face turned to
  the sun) takes the palest gold; its front a wet-in-wet wash from warm upper right to cooler
  lower left, granulating, with pooled edges. An opaque underlayer just inside each outline
  hides what is behind (a wash stops short of its edge, so a paper fill would leave a white rim).
  The parapet gets its own small wash, because a big wash's outline is too coarse for merlons.
  Over that: soft patches of newer and damp mud, a cool shade at the front's left edge and foot,
  short broken formwork courses with a few putlog runs, rain streaks, and broken lit touches on
  the worn tops. Each tower and near house throws its shade left onto the houses behind it.
  Towers carry the carved band as loose brushwork: broken fillets, a zigzag of single flicks, a
  row of lozenges in four flicks each (some faint or missing), and two blind niches on the tall
  ones. Openings (`windows`) are few and placed loosely: slits, small squares and round-headed
  windows, darkest at the top, some with a palm-wood lintel, with a lit sill. Curtain walls get
  a lit crest, a shade under it, rain gullies and a couple of holes (`paintRuin`).
- **Ksar cost** (Z4, ADR 0345): a block's small marks dry per kind, one wet layer each (patches,
  courses, putlogs, rain, blotted corners, lit tops; a band's fillets, flicks and niches; a
  ruin's gullies, edges and holes; the openings' holes, lintels and sills), as do each palm
  frond's blades and the seat's cracks and lit edges. `ksar-batch.ts` lays the marks
  (`strokeInto`, `washInto`) and gives their drying (`strokeDry`). Most of the step's time is in
  the blocks' big washes, so the fronts' `wetInWet` takes 9 layers and the flanks' 6 (their
  `spread` is 0.02, so more layers added little).
- **Seat**: `SEAT_LINE` runs just above each block's base, with the rock swelling up into the
  walls in outcrops, and carried about 30 higher at the two ends (under the west curtain wall and
  the east tower's foot), where `paintEndOutcrops` models it as the bluff: shade west, sun east, two ledges. Every block is clipped above it, so no wall foot is painted over the rock
  and the bluff's own texture (beds, runnels) runs right up to the walls. The outcrops above the
  bluff's top get an underlayer and a granulating wash in the bluff's tone that is lost down
  into the bluff. Over it: the rock's tone creeping up the wall feet, shaded outcrop faces,
  short beds, a broken seam (a dark crack here, a lit edge there), fallen pisé under the ruins
  and a soft shade below the walls.
- **Seams for O5**: `ROCK_SHAPES` (`bluff`, `ksar` with each block's `front`, `flank` and `top`),
  `bluffTopAt` and `EARTH`.

### Water (O3, repainted in AO2)
Three steps, `basin`, `seguia` then `oued`, painted in parts (ADR 0226, 0238), after the walls.
The shapes are the layout's (`geometry.ts`); `paint-water.ts` holds the palette and the shapes daylight
and motion read, and paints nothing. `paint-basin.ts`, `paint-seguia.ts` and `paint-oued.ts` are the
painters, `water-kit.ts` their shared marks (slivers, reflections, pebbles, reeds; `DEEPS`).
- **How it is laid**: marks go wet into a few shared layers (`layMarks`), as on the land. No edge you can
  see is a canvas `clip()`: some canvases do not smooth it. A layer is cut instead (`layMarks`'s `keep`, which is
  `cutTo`, ADR 0435), and a point that would pass a wall is moved onto it (`Channel.hold`).
- **Basin**: a tank of mud brick under old lime. `basinForm` cuts its lines by hand (at most 3 units off
  `BASIN_STONE`, 1.6 off `BASIN_WATER`): the worn arris, the lower edge of the lime, the foot. Where the lime has
  fallen the courses show, each brick its own tone; streaks run from the coping, damp climbs from the
  foot, highest where the tank weeps; algae above the water. The water is one wet layer: green and deep
  toward the viewer, silt by the inlet, the flight of steps going down, and on it, wet in the same
  layer, the bluff, the houses and two towers (mirrored about y 470, squeezed to 0.185). A second layer has
  the nearest palms, the shade under the far wall and ripples; a third the level light and the inlet's
  rings. `BASIN_STEPS` and `SLUICE_GATE` are in `shapes.ts`.
- **Corner heap** (`paintHeap`, called by the foreground): earth and bricks fallen from the middle wall's
  end against the tank, solid at its heart and thin at its toe; `FALLEN_STONES` (perches) lie in it. `boulder`
  paints them and the near ground's stones.
- **Seguia**: a `Channel` is a line, a half-width and the side facing the viewer. Damp earth, thrown-up clay,
  the far bank's wet face with some of its lining stones, water dark under that bank and silty at the near
  one, lights along the flow, rushes where it seeps (`SEGUIA_RUSHES`). The last run wells up at the tank's foot.
- **Falls**: small drops (`fallSheet`, half-width `fallHalf`: 6.5 at the lip, 9.5 at the foot). A soaked halo
  and moss on the wall; the sheet whole at the lip, then strands of uneven length with the wall between
  them; green in the roll and down the shaded side; loose foam in a dark pool. The last fall's water
  runs on in a short cut (`BASIN_INLET`) through a notch in the coping.
- **Oued**: gravel seen through clear water. A deep thread follows the cut outer bank, others braid round the
  bars (`OUED_BARS`); two of the big palms and the far reeds hang on the water; the inside of the bend ends
  in wet sand, washed stones, salt and plates of dried mud, without a line. Reeds stand on the banks
  (`OUED_REEDS`, `OUED_RUSHES`), clear of the slots and the heron's stands (a test).
  `ouedAt(s, u)` maps along (0 upstream … 1 at the bottom edge) and across (0 left bank).
- **At a low sun** (`light.ts › sunOnWater`): rose where the water lies open, the sun's broken path on the
  basin under it, scattered lights on the oued.
- **Seams for O5 and O6**: `WATER_BOXES` (`basin`, each fall, `oued`, `gate`), `WATER_SHAPES`
  (`basin`, `rim`, `steps`, `gate`, `falls`, `seguia`, `sluice`, `oued`, `bars`) and `WATER`.

### Land (O4, repainted in AO1)
Steps `ranges`, `dunes` (soft), `ground`, `terraces`, `plots`, `footpath`, `walls` and
`foreground`, in parts (ADR 0226, 0238); `margins` is the garden's. Lit from the right.
`paint-land.ts` has the far land, the sand, the yard and the foreground; `paint-plots.ts` the worked
plots; `paint-walls.ts` the pisé walls; `paint-kit.ts` the palette `LAND` and the shared marks.
- **How it is laid** (`layMarks`): the marks of a whole group, whatever their pigments, go wet into
  one layer and dry once, because drying is what costs. A group is three layers: earth (`DRY.body`),
  what is cut into it (`DRY.dark`), then lights, straw and green over them (`DRY.lit`, `source-over`).
  Soft passages without edges dry at 0.35–0.6 of the resolution (`DRY.soft`).
- **Far**: lilac-to-rose flat-topped ranges lost into haze; gold dunes, their west lee flanks rose.
  O1b deepened the range (wash 0.42 → 0.64, from lilac with a third of the deep lilac into deep
  lilac and rose, a fade that keeps 40% at its foot instead of 10%) and started the dunes from plain
  sand, so on wide screens the band holds against the sunset sky instead of reading as a pale strip.
- **Ground**: gold sand with warm, cool and trodden drifts. The channels and the oued wet their own banks (Water).
- **Plots**: a `Field` is ground between a back line and a front line, split by low earth ridges into
  small basins, as the palmeraie floods them one by one. Each plot is at its own moment: `wet` (dark,
  sky glints in the furrows), `shoots` (drifts of low green), `stubble`, `tilled` (furrows and clods)
  or `dry` (a cracked crust). The fields: the two terraces, a fallow field under the lower wall (paler,
  `strength` 0.72), the three near plots behind the layout's `BUNDS`, and the four beds behind the
  basin (O12) with their head ditch. Crops stay low and muted, so plants win over them.
- **Walls**: pisé faces hung from the layout's copings (the grove wall runs 44 further left,
  under the basin's corner): an opaque underlayer, two rammed lifts in board-long panels, level joints
  with rows of putlog holes, rain streaks, a rubble footing, a worn lit coping, a cast shade.
  `WALL_FACES` (`shapes.ts`) is each face, for daylight and the wildlife.
- **Footpath**: worn pale, prints of two walkers, donkey tracks to the sluice and the west field, grit
  and blown straw.
- **Foreground**: a stone inlet where the bund meets the seguia, field stones, the corner heap (Water), a reed mat with dates drying, two baskets and a water jar by the basin, a
  hoe on the middle plot's bund, dry fronds under the palms, halfa tufts.

### Vegetation (O4, `paint-veg.ts`; trunks and orchard AO3, `paint-trunk.ts`)
Steps `grove` (after the ground) and `big-palms` (after the water), in parts. Every palm's crown is the
date-palm species' (devlog 106), planned by `planPalm` (`shapes.ts`): arching rachises,
V-set leaflets, a wet crown wash, a few gold old fronds.
- **Grove**: a shaded floor with light falling through the crowns (`paintDapple`), a hazy back row and a
  nearer row of palms, some with a skirt of dead fronds, their trunks ringed and lit on the right; fig,
  pomegranate and olive as boughs of single leaves (`paintOrchard`); crops as soft green bands before the wall.
- **Big palms**: the four `BIG_PALMS`, planned from fixed seeds: crown wash, back fronds, trunk, the
  crown's heart, front fronds, date bunches on the three near ones, and a shadow cast left. The trunk
  (`paintTrunk`) is a round column, dark on the left; on it the stubs of old leaves climb in a spiral, laid
  from the top down so each stands before the one above, cut across unevenly, with fibre between them and roots at the foot. `SKIRTS` says
  which palms keep dead fronds; two have an offshoot at the foot. The species keeps its own lattice (`palm-paint.ts`).
  Two crowns pass the world's top (to about 80 and 160 units over it): `OASIS_ABOVE` paints them to their end for
  the views that show it, without the paper margin's lift at the top (ADR 0434). Views inside the world are as before.
- **Seams for O5**: `VEG_SHAPES` (`bigPalms` with trunk, width and crown outline, `grovePalms`,
  `groveTrees`, `grove`), `PALM` and `haze()`.

### Paint parts (Z1, ADR 0330)
The oasis steps pause inside their loops so the cooperative painter can yield. Each grove palm's
crown is planned in its own part. Runs of dry-brush strokes, flicks and small glazes pause every
few marks (`pacer()`, `paint-pace.ts`), sometimes inside a clip. A pause adds no canvas call, so the
recording hash pins hold. In the app the cold oasis's longest part is about 18 ms on a quiet
laptop (it was 24–26). That part is Chromium rasterising the job canvas's queued composites, not
oasis code. A new loop of small wet marks should take a `pacer()`. A long run of like marks can instead share a
layer and dry once (`dryBrushInto`, ADR 0343; the land's `layMarks`, which flushes its layer and
pauses every few hundred marks).

### Motion (O6, `motion.ts`, ADR 0282)
`createOasisMotion` is `OASIS.motion`. Like the waterfall's (Waterfall › Motion), it goes over
the still painting and never covers it. About 20 sprites are painted once in parts and sealed into
`ImageBitmap`s. Each frame blits them as a pure function of `t`, played at `TEMPO` 1.25, the
waterfall's pace. Each element is clipped to its own water.
- **Seguia falls** (`FALLS`, from `SEGUIA_FALLS`, `fallSheet` and `fallHalf`): per fall, five
  narrow lanes (0.28–0.32 of the sheet, like the painted strands) with two marks each, out of
  phase, so the sheen never stops. Three are lifted lights and two are long greyed-turquoise
  surges (`SURGE`). The surges run 0.85–1.25 of the fall long, so their heads are lost in the
  splash and never read as drips. There are also four threads, bright or teal, spread across.
  Water leaves the lip at 16 units/s and reaches the foot at 44 (`fallDropAt`, constant gravity,
  about 1.1 s; 0.9 s on screen). Clip: the sheet. At each foot, four pale puffs flicker up out
  of the painted foam across its width (0.7–1.1 s, O11) and a turquoise pool breathes either side. Clip: an ellipse round the foot and the
  channel below it (fall 0) or the inlet (fall 1).
- **Sluice spill** (`SLUICE_GATE.spill`): five glassy lights, each a white dash over a small teal
  trough, slip outward over the board and off its lip (1.1–1.7 s). A small puff pulses where the
  spill drops. Clip: the gate's cut, the spill and the sluice's channel.
- **Basin**: three rings from `INLET` (the notch in the left coping, `BASIN_INLET`), flattened to 0.09 for the low view, 11 s each, spreading ever
  slower to 150 units and fading. Three ring sprites (30, 70, 140 wide) keep the line's width as
  a ring grows. Clip: `BASIN_WATER`. The rest of the basin gets nothing: the oasis sets
  `pondSurface: 0`, so the scene's generic shimmer, rings and glints stay off it and the basin
  is a still mirror (O1b, ADR 0302).
- **Oued**: 56 drifters (glints: a white dash over a teal trough, so it reads on the milky water;
  riffle lines: a teal crescent with a light under it) start each pass at a table-drawn `(s, u)`
  and drift down `ouedAt` at 10–15 units/s, faster and larger toward the viewer. `liveliness`
  skips a pass more often over the deep braids (as `paintOued` lays them, weight 0.35) and less
  near a bar's head (up to 1.6). Four riffles stand at each of the three bar heads, parting either
  side and slipping a little downstream as they pulse. Clip: the oued with the bars cut out
  (even-odd).
- **Cost**: at most 110 blits and 7 clips a frame (tested), with everything in
  view. `MOTION_BOXES` skip any element the view misses, and `MOTION_BOUNDS` skips the whole draw.
  Bench numbers are in devlog 117.
- Under reduced motion the scene never creates it, and `still: true` draws nothing. `freeze()`
  holds `t`. It draws on `waterSurface`, under the light plates, so noon, the low suns and night
  tint it like the painting. White lights turn moonlit blue at night and the teal troughs keep
  them readable. Studio: `oasis-motion/falls`, `/falls-frames`, `/oued`, `/oued-frames`, `/gate`,
  `/inlet`, `/inlet-frames`, `/oasis-motion-sprites`.

## Coast (phase 15, ADR 0360)
A tended clifftop garden stepping down to an Ionian cove, from draft B ("Stepped terraces down to
the shore", the owner's choice; docs/research/coast-biome.md §1). G1 (devlog 170) made it a scenery
behind `?dev&scenery=coast`; devlog 265 released it to everyone. Its painting, sky and light were placeholders: draft B's steps moved
onto the final layout (`paint-placeholder.ts`, deleted in GB2; `drafts/b` is a record). The rock, water, land and
vegetation, daylight and motion tasks replace them; G2 (devlog 175) painted the rock and G2b (devlog 180) gave it a second pass at its seams with the water and the land (Rock below);
G5 (devlog 182) painted the skies and the light (Daylight below).
Composition map: studio `coast-map/map`; the rock: studio `coast-rock`.

```
y    0 ┌──────────────────────────────────────────────────────────────────────────────┐
       │ · stars (y 20–150) ·      moon (524,296)→(640,240)→(770,284)                 │
  200  │ leaning pine crown            ○ suns (8–16°)                olive crown      │
  300  │ far hill, village, chapel ╲   ○  ┃┃┃┃ temple      ___ promontory, pines ___  │
  400  │ ════ sea horizon ═══════════╲  ╱═══════╲ point 636 ‾‾‾ foot y 500 ‾‾‾‾‾‾‾‾‾‾ │
       │      caique (430,500)          ╲ shelf ╲  top terrace · olive (1290,540)     │
  580  │                                 ╲cove ═══ W1 (856→1620, y 578→560, h 40) ═══ │
       │   shallows · splash rocks      bastion ╲  middle terrace                     │
  716  │                                  ╲cove  ═══ W2 (772→1620, y 716→694, h 44) ═ │
  760  │ ‾‾ beach waterline (y 742–812) ‾‾ steps ╲  lower terrace                     │
  850  │   beach · rock shelf · pools (y 807–845)   ═ W3 (690→1620, y 855→834, h 48) ═ │
 1000  │   (paper margin)                 path ▒ foreground: the painting's foot      │
       └──────────────────────────────────────────────────────────────────────────────┘
```
- **Light from the left** (ADR 0360): the sea and the open sky are on the left, and draft B is lit
  from the upper left. `sunSide: { sunrise: -1, sunset: -1 }`; both suns stand over the sea's
  horizon (y 400) between the far hill's foot (x 516) and the temple's point (x 636): sunset x 552,
  sunrise x 636. The moon arcs (524, 296) → (640, 240) → (770, 284) (G8: lower, so a 1470 × 750 window shows it whole), over the bay and the temple,
  inside a phone's crop all night (G5); the stars (y 20–150) keep a gap round it.
- **Skyline**: sampled every 2 units from the painted silhouette (`silhouetteAt`: the far hill, the
  horizon, the promontory and each column), so the sky runs between the columns. The architrave,
  the olive, the leaning pine and the promontory's pines cross it and take the sky's wash.
- **The promontory** (x 636–1620, top y 393 at the temple to 294 at the right, foot y 500) carries
  the temple on its point: a stylobate at y 393 (x 680–830), four columns (two tall under an
  architrave fragment, two broken) and a fallen drum. Its foot is the top terrace's back.
- **The shoreline** (`SHORE_EDGE`) is broken, not one diagonal, and the plantable ground is a rock
  platform above the sea (GO1, ADR 0388; Platform below): the top terrace ends in a headland (west
  corner (764, 552)) whose face drops into the upper cove, the middle terrace ends in the bastion
  (west corner (690, 726)) whose face drops into the lower cove, and stone steps come down from the
  lower terrace to the beach at (684, 812). The line runs along the faces' feet, so the faces are
  land; where it runs down to the left it is the floor's rim over deeper water.
- **Terraces**: three dry-stone walls, each holding the terrace above it (`WALLS`, `WALL_TERRACE`).
  Lifts as the oasis (ADR 0300): lower 48, middle 92, top 132. The big olive stands on the top
  terrace at (1290, 540), right of the path; the gravel `PATH` climbs from the bottom edge (900,
  1000) up the three walls by stone flights (`STEPS`) to the olive.
- **The sea edge** sits above the paper margin (the coast's bottom margin is 66 units deep, GO8;
  the sides lift up to 320 at the right and 224 at the left near the bottom, ADR 0387): the beach's
  waterline runs y 742–812 and its back (`SHELF_TOP`) y 800–848, and three rock pools lie in the
  shelf at y 807–845 (GO8, ADR 0397: basins 30–40 higher than GL1b's, their water within a
  fifth of the stage's bottom dissolve even in the owner's 1470 × 694 window, which shows y
  208–932 and dissolves from y ≈ 823). Splash rocks stand in the shallows.
- **The foreground** below the lowest wall (y 882–1000) is the painting's foot: the wall's footing
  (GO8), packed earth, the path's start, a jar and phrygana, letting go into the paper from y ≈ 925
  (the coast's own 66-unit bottom margin, ADR 0397) and the stage's bottom dissolve. No slot
  stands there (ADR 0384): in a wide window it is under the dissolve or below the window.
- **Water**: `SEA_WATER` (from the horizon to the promontory's foot, the shoreline and the waterline)
  is the still `pond`, waterline y 400. No streams. The rock pools are `POOL_WATER` (not on the
  geometry; their slots are water slots).
- **View** (ADR 0384): focus (760, 570). The phone crop (x 460–1060) holds the temple, open sea
  across more than a third of its width, shallows, splash rocks, beach and pool slots, beds on all
  three terraces and both low suns. The wide window gives up the empty foreground, not the sky:
  | Window | Overview's world rect (y) | Bottom dissolve starts (y) | Dome / temple top under the corner buttons |
  |---|---|---|---|
  | 1470 × 750 | 179–961 | ≈ 844 | 37 / 34 units clear |
  | 1440 × 900 | 41–1000 | ≈ 856 | far below |
  | 1920 × 1080, 1280 × 720, 1366 × 768 | ≈ 135–1000 | ≈ 870 | far below |
  | 390 × 844 (phone) | −136–1136 (paper above and below), x 460–1060 | ≈ 945 | the dome is outside the crop |
  The dissolve is `fadeHeight` (15 % of the stage) and the stage's height is 94 % of the window's
  (ADR 0130); the corner buttons reach 60 CSS px into the stage. Every slot's foot lies within the
  first 30 % of the dissolve in every landscape window (`coast.test.ts` › framing). `pathOut` is `PATH`.
- **Flora** (ADR 0361): `{ realm: 'mediterranean', biomes: ['coast', 'scrub', 'garden', 'marine'],
  climate: 'mediterranean', cultivated: true }`, the research's profile. By biology it offers 21
  species: 15 of its own and 6 shared with the oasis (`flora.test.ts` pins them).
  - **Shared** (GF1, devlog 174): the caper and the ice plant are `cultivatedIn: ['mediterranean']`;
    the pomegranate and the grapevine gained `'mediterranean'` in `cultivatedIn`; the oleander (stream-beds
    and scrub) and the southern maidenhair (seeps on wet sea cliffs) gained the biome `scrub`
    respectively `coast` and the climate `mediterranean` in their wild range. The oasis's and the
    Japanese gardens' offers did not change.
  - The olive and the lavender (paint tasks) add their own `cultivatedIn` or wild range.
- **Wildlife** (GK0, ADR 0373): see Wildlife below.
- **Sound** (G7, ADR 0376): `coast`, its own bed; see Sound below.

### Slots (48)
| Habitat ("words") | Count | Where | Sizes |
|---|---|---|---|
| water ("in the shallows") | 9 | `shallows-1…6` in the cove's near shallows (y 590–706), `pool-1…3` in the rock pools | 1 large (`shallows-1`, the seagrass meadow), 4 medium, 4 small |
| shore ("on the beach") | 6 | `beach-1…5` on the pebble beach, `scrub-2` on its sand at the west end (ADR 0383); site `beach` | 1 large (`beach-2`), 1 medium, 4 small |
| meadow ("in the terrace beds") | 12 | `top-1…3` on the top terrace, `mid-1…5` the middle, `low-1…4` the lower | 1 tree (`top-1`, the top terrace's left end), 1 large (`mid-1`), 3 medium, 7 small |
| path ("along the path") | 5 | `path-1`, `path-3`, `path-4` on the lower terrace's front either side of the path, `path-2` on the middle terrace left of it, `path-5` on the top terrace | 5 small |
| back ("in the scrub") | 5 | `scrub-1` (tree, on the promontory's cliff top right of the olive, G4b), `scrub-3` (medium) at the promontory's foot right of the olive, `scrub-4…6` on the lower terrace (its west end by the shore scrub, by the jar, its east end) | 1 tree, 1 medium, 3 small |
| rock ("on the walls and rocks") | 11 | `wall-1…5` on the copings and `crack-1/2` in the wall faces (site `wall`), `splash-1…3` on the splash rocks (`sea-rock`), `shelf-1` on the bastion (`ledge`) | 2 medium, 9 small |

**Sites** (ADR 0383; docs/systems/plants.md › Sites): every rock and shore slot has one, so a
woodland or garden plant never stands on a rock in the sea or on the beach. Only the caper, the rock
samphire and the sea lavender take the splash rocks; only the rock samphire, the sea holly, the sea
daffodil and the oleander the beach; the caper, the rock samphire, the rock rose and the Jerusalem sage
the bastion. `src/scenery/coast/sites.test.ts` pins each species' coast slots. The sheet and the
placement name a site where a species takes only some of its habitat's: "on the walls", "on the rock
ledge", "on the splash rocks" (ADR 0386). `scrub-2` lies on the
beach's sand (the review saw a cyclamen there), so it is a beach slot under its old id.

**Room for large plants.** `scrub-1` is still the one slot a large wild plant (the Aleppo pine, the
tree spurge, the oleander off the beach) takes, and `top-1` and `mid-1` the cypress's. GL1a (devlog
217) looked for more and found none in the present painting: the bastion as a large slot puts a
tree spurge's dome over the cove; the cliff top left of the olive is the goats' track and behind the
tree slot `top-1`; the cliff foot at the top terrace's east end hides the goats' east ledges; any
large bed on the packed terraces would hide a bed behind it or the olive's trunk.

**Moved for the wide window** (GL1b, ADR 0384; ids kept, saved gardens hold them): the seven
foreground slots went up onto the terraces, where they take the terrace's lift (smaller than before):
`path-1` (790, 975) → (1024, 822) lower, `path-2` (990, 950) → (938, 696) middle, `path-3` (846, 946)
→ (846, 822) lower, `scrub-3` (1300, 965) → (1508, 510) top (the promontory's foot right of the
olive), `scrub-4` (1580, 960) → (1498, 826) lower, `scrub-5` (700, 985) → (1360, 834) lower (by the
jar), `scrub-6` (1180, 960) → (1300, 834) lower. To make room: `path-4` (870, 792) → (882, 822),
`low-1` (812, 826) → (812, 822), `mid-1` (880, 684) → (860, 684); the pools' slots rose with the
pools (868, 876, 876), `beach-2` (300, 822) → (300, 814) with the beach's back. Neighbours on one
terrace share a y where they are closer than half a box, so neither stands over the other's base.
The places were searched against every slot rule and the wildlife's: no slot in front of a scrub
the tortoise rests in, the tortoise's resting places on the walks and the lower wall's coping
perches kept. The phrygana cushion at the promontory's foot moved past `scrub-3` ((1500, 512) →
(1570, 514)) and one more grows at (1330, 513), so the tortoise still grazes there; the grass tuft
(1478, 508) → (1408, 506). The terraces are full: only two places are 50–120 from the path and
clear of every rule, so the path slots stand close on the lower terrace's front.
**The east end** (GA1, devlog 226): `low-4` (1560, 812) → (1542, 812), `scrub-4` (1498, 826) → (1486,
812, beside it) and `mid-5` (1474, 680) → (1460, 676), so `low-4` clears `mid-5` behind it. A full
1.25× medium box on `low-4` now reaches x 1620 (was 1638): still a little into the stage's right
edge in a window that shows the whole width. Further left `low-4` stands over `mid-5` or `mid-4`;
moving `mid-4` too lets it reach 1534 but changes the cat's walk on the middle terrace, so the
cat's tortoise test (`cat.test.ts`) sees no detour. Making the slot small would change the species
that fit (`sites.test.ts`, the Jerusalem sage's own test).

Raised slots (on a terrace, a coping or a face) take their terrace's lift; the rest take
`perspectiveScale(y)`. Each terrace's slots stand in the gaps between those of the terraces
behind, so no plant stands over the base of one higher up, and neither tree hides a slot. The
tree slots' crowns keep clear of the temple and the sun's paths. `scrub-1` (1468, 306) stands on the
cliff top just under its edge (the one slot on the promontory, at `perspectiveScale`, no lift): its
1.25× box lies inside the 16:9 frame, its trunk 60+ right of the scenery olive's limbs and its
crown above them, on a pocket of soil with no maquis on it (`CLIFF_TOP_SLOT`). `shallows-5` (188,
650) stands right of the leaning pine's trunk, on its sand window.

### Platform (GO1, `paint-platform.ts`, shapes in `platform.ts`, ADR 0388)
The owner could not tell whether the terraces were a shore or a rock platform; they chose the
platform. In this view a face shows only where the shoreline runs down to the right (the land
above the water on the screen); where it runs down to the left the face turns away and we see the
floor's rim with water farther off beyond it. So each upper terrace ends in a headland with a
face toward the viewer, and the rims are painted as rims. Step `platform` (element `stones`, after
`cliff-foot`, before `shore-rocks`), lit from the left over the sea.
- **Faces** (`PLATFORM_FACES`): `top` (rim (764, 552) → (856, 578), the coping of W1; foot y 620–634)
  and `bastion` (rim (690, 726) → (772, 716), W2's coping; foot y 778–789), 52–73 units of rock, more
  than the wall each ends. Each is bedded limestone (`FACE_FORM`, seeded `coast-platform-<id>`): an
  opaque underlayer; a cream-to-grey body graded cooler and darker toward the sea; a shade plane on
  the right of each block; hard beds as a thin dark undercut under a lit lip, soft ones faint, some
  overhangs; joints between beds with a lit hairline on the sunward wall; pits; ochre and rust
  stains under the rim; the west corner lit; the rim's lit arris (it continues the wall's coping)
  with dark breaks under it; at the foot a dark wet band wandering in height, black lichen above
  it, weed; on the water under it the face's shade (three bands fading out) and a broken dark
  reflection, then broken foam hugging the foot.
- **The floor's lip**: along every rim a band of bare limestone 6–14 wide where the gravel thins
  out, cracks running in from the edge, the lit arris at the edge.
- **The ledge** (GO8, ADR 0397, `LEDGE_FACE`): the middle terrace's back edge steps out once
  between the top headland's foot and the bastion. From its west corner (750, 660) a rim runs east
  to (812, 668); the face under it (22–32 units, painted as the headlands', its own bedding
  `LEDGE_FORM`) drops to a foot over a sliver of water (`LEDGE_WATER`), where its shade, reflection
  and foam stay. The back edge in front of it (`LEDGE_RIM`) hides its east end and keeps only its
  narrow shade. No laps break on it: `FACE_FEET` are the two headlands'.
- **Back edges** (`BACK_EDGES`, the runs that run down to the left: the top terrace's from the
  cliff's foot to its headland, the middle terrace's from the top headland's foot to the ledge and
  from the ledge to the bastion, the lower terrace's from the bastion's foot to the steps): the lip and arris, a thin dark line
  where the rock drops away, and the water beyond in the rock's shade (GO6: darker and wider, 26
  units). No foam: the sea meets that rock out of sight. GO6: a kerb of set blocks stands on the
  rim (`paintKerb`), each block 2–4 edge samples long, 4.5–6.5 deep and 3.6–5.6 high, its top lit
  with a lit arris on the sea side, its landward face in shade, a joint at its end and its shadow on
  the floor to the lower right; one in seven is missing. The raised top over the drop's dark line
  tells the floor's height where no face can be seen. It is paint only: no slot, ground or anchor
  changed, and it stays seaward of every bed.
- **The beach steps' rock** (`STEPS_ROCK`): the beach flight's stepped side, the platform's corner
  rising out of the sand (limestone lit from the sea, a few beds, sand drifted against its foot);
  the flight's four slabs (`STEPS[3]`, now `n: 4`) are painted over it by `shore-rocks`.
- **Fallen blocks**: `SHORE_BOULDERS` lie in the water at the faces' feet (two large, two small);
  none along the rims.
- **Motion**: the laps run along the faces' feet (`FACE_FEET`, in reaches of about 36 units) and
  the white water climbs the face as a crest arrives and falls back (Motion below).
- **Wildlife**: the faces are land; no scrub spot lies on one (`wildlife.ts`), and `SHORE_SCRUB`'s
  third and fourth spots moved onto the lower terrace by the steps.
- Studio `coast-rock/platform` (the faces and rims close up) and `coast-rock/beach-steps`.

### Water (G3, `paint-water.ts`, `boat.ts`, shapes in `sea.ts`, ADR 0366)
Steps `sea` and `caique` (element `sea`, before the rock) and `beach` and `pools` (element
`beach`, under the `shore` step), in parts. Palettes `SEA`, `SAND` and `BOAT`; lit from the left.
- **Depth** (ADR 0366): `shoreDistance` measures from the near shore (`SHORE_PATH`: the shoreline,
  then the beach's waterline), the vertical stretched 2.4× and the rock's foot made steep.
  `shoreContour(r)` finds, per 6-unit column, the first point down from the horizon nearer than
  `r`, smoothed more the farther out, so the lines round the coves without looping. `DEPTH`:
  shallows 150, turquoise 420, deep 640.
- **Sea**, light to dark, every wash running from above the horizon (clipped to it) past both
  sides, under the promontory, the land and the beach: glassy aquamarine everywhere; a paler
  turquoise and then the strong turquoise out past the shallows' edge; ultramarine into deep teal
  from the horizon, lost downward; ultramarine far out. Then the seabed (`SEAGRASS` meadows and
  `SEABED_ROCKS`, granulating, one layer each; `SAND_WINDOWS` lifted behind the shallows' plants),
  the horizon's haze, the far hill and the village's walls mirrored (`HILL_REFLECTION`), the pale
  cliff mirrored under its foot (`CLIFF_REFLECTION`) with a dark line at the foot (`CLIFF_FOOT`),
  level breaks across both, wind lanes as broken pale streaks in four uneven bands, a few short
  dark ripples, and dry-brush sparkles on the left.
- **Beach**: paper reserved from just above the waterline to the beach's back (`beachBody`; the
  sand's wash runs 8 past it over the shelf's edge), wet sand graded to pale dry shingle, a warm
  glaze up the beach; shingle by spatter in drifts, larger pebbles with a shade to the lower
  right; the wrack line (`WRACK_LINE`) in broken dry brush with shells. At the water: an aquamarine film thinning over the sand, broken
  wet dark sand, and the foam as lace along two scalloped reaches of `FOAM_LINE` with bubbles.
- **Pools**: each `POOLS` outline reserved and washed aquamarine with a dark wet edge, a hinted
  bottom, a soft darker middle, the far rim's shade with its pale reflection under it, and a sky
  glint. The rims (the rock task) are painted before them (ADR 0366).
- **Caique** (`CAIQUE_SHAPES`, about `CAIQUE`, scale 0.85, bow left): the white hull mirrored soft
  and then in broken slices, the red and blue bands and the mast mirrored in pieces, the hull's
  shade on the water; the hull reserved white with a cool shade low and at the stern, the far
  gunwale's wooden inside, a blue sheer strake, a red band at the waterline, the dark gunwale cap,
  blue stem and sternpost heads; the mast, the sail furled on its yard with ties, the mooring line
  to a red buoy with a ring.
- **The generic water surface** (`water.ts`) is off the sea: the coast sets `pondSurface: 0` (ADR
  0302), and its own motion plays the swell (Motion below).
- **Seams for motion and daylight**: `shallowsEdge()` (the pale shallows' edge), `FOAM_LINE` (the
  waterline's foam, left to right), `WRACK_LINE`, `CAIQUE_SHAPES` and `CAIQUE_BOX` (the boat, its
  mast and its reflection: what a rocking sprite covers), `CLIFF_FOOT`, `CLIFF_REFLECTION`,
  `HILL_REFLECTION`, `SEA_RECT`, the seabed patches; `POOL_WATER` (geometry).
- **Cost** (dev server, 1440×900 at DPR 1, overview, `sceneStats().timings`): sea 174 ms in 446
  parts (longest 12 ms), caique 11 ms (190 parts), beach 61 ms (171 parts, longest 6 ms), pools
  19 ms (289 parts): about 265 ms in all.
- Studio `coast-water` (153): `sea`, `cove`, `shoreline`, `beach`, `pool`, `caique`, `scene`.
- GA1 (devlog 226): `COAST_WATER_ALPHA.sunset` 0.78 → 0.7 and `WATER_NEAR` at the low suns (sunset
  0.34 → 0.2, sunrise 0.42 → 0.34), so the turquoise shelf reads under the warm light; at the low
  suns the sea plate has a dark band under the far shore and the point and a bright warm core to
  the light's road under the sun (`lowSunWater`, `sky.ts`). The `sea` step itself is unchanged.

### Rock (G2 and G2b, `paint-rocks.ts`, `temple.ts`, `village.ts`)
Ionian limestone, white-grey to warm cream, lit from the left over the sea; shade planes cool
violet-grey; sunlit planes lifted back toward paper. Palette `LIME` and `MARBLE` (`rock-kit.ts`, with
the shared helpers: `rough` outlines, `wetBatch` and `liftBatch`, which wet a kind of mark into one
layer and dry it once, and `mixBatch` (GO2), which wets marks of several pigments into one layer
so they run together and dries it once: the promontory went from about 36 drying passes to 19).
Steps:
- **Paint time** (GR1, devlog 218; production, cold, 1440×900 @2): the promontory is about 250 ms in
  721 parts, none over 8 ms of its own work. The 56 ms its longest part measures is Chromium's
  raster backlog of the earlier steps landing on one composite, so `cliff-foot` shows 16 ms the
  same way. Over 20 ms in that run: `promontory` (backlog), `land` 37, `maquis` 33, `pine` 24, `shore`
  108 (one part).
- **Paint time, after GR2** (devlog 222; same setup, longest part in ms / parts): `shore` 5.5–13.5 / 245
  (was one part of 108+; then still the draft's shore, replaced in GB2: Shore below), `pine` 15–16 / 154 (the limbs by `skeletonParts`, the species'
  `paintSkeleton` in parts), `land` 35–46 and `maquis` 33–46: backlog, their own longest parts are
  16.6 and 17.8 (a flush after every part, throwaway build). Marks unchanged (recorded hashes);
  guard: `parts.test.ts`.
- **`far-hill`** (`far` element, soft): two headlands as pale blue-violet washes (`HEADLANDS`: a far
  ridge over the hill's left end, a low island behind the temple's point, under the sky's wash), and
  in the gap between the hill and the point the far coast (`GAP_ISLANDS`, GB1): a pale mainland ridge
  and a nearer, darker island in front of it, at most 14 above the horizon and lost into the sea haze
  at their feet, so a sun from about 4° down sets behind them (the sun is reserved paper on the sky
  plate, so the painted island shows through its lower part). Then the far hill in haze (lilac grey
  into greyed maquis, its right slope in shade) and its form (GB1): two gullies, faint shade on
  their right and a lit edge on their left, and the warm ground the village stands on
  (`VILLAGE_GROUND`). Maquis patches; old field terraces (`FIELD_TERRACES`: the hill's contours
  broken into runs, dense on the open slopes either side of the village, sparse in it), each a thin
  shade with a lit riser top; olive groves on them (`FAR_OLIVES`, four groves on the lower slopes
  and the crest, one grey-green crown and a shade each, in rows); the road from the harbour up the
  bare right slope in hairpins and along the crest to the chapel (`CHAPEL_ROAD`), a pale dusty line
  broken where it passes behind a grove or a wall, its downhill edge in a thin shade; a dark line
  where the hill meets the sea. All of it lives in `distance.ts` (data, fixed seeds).
- **`village`** (`rock` element, after the sea so the sea's lobes never cover it; GO3, ADR 0393): a
  Cycladic hill town seen across the water. `VILLAGE` (`layout.ts`) is house blocks on the row grid
  `VILLAGE_BASE`/`VILLAGE_STEP`; `VILLAGE_CUBES` (`shapes.ts`, fixed seed) fills them with cubes,
  back rows first, denser at the harbour and thinning uphill, with lanes where a gap is left (`LANES`,
  pale zigzags painted first, with each block's dry-stone terrace wall). Each row: lit fronts and
  roof planes lifted to white, shade sides receding up and to the right (the scene's light is from
  the left), a pastel glaze on a few walls (`PASTEL_WALLS`), small dark windows with blue shutters and
  blue or brown doors in one mixed layer, barrel vaults (an arched front) and, on a very few houses,
  a low hipped roof of old tiles (`TILED_ROOFS`). Before the rows, the waterfront's broken pale
  reflection under the quay. After them: two windmills on the ridge (`WINDMILLS`: a white tower with a
  shade side, a tiled cap, four spars with pale sails), the chapel at `CHAPEL` (x 266, clear of the
  pine's crown) on a stone terrace with steps, a white cell, a bell wall with its arch, one clear blue
  dome with a lit shoulder and a cross, the bell tower in its lane (`CAMPANILE`), the cypresses
  among the houses, by the chapel and beside the road (`FAR_CYPRESSES`), and the harbour at the hill's
  foot (`HARBOUR`): low rocky points either side (`HILL_SHORE`), a strip of shingle with two boats
  drawn up, the quay under the lower houses with a lamp post (`HARBOUR.lamp`), the mole curving out
  to a white light post, four small boats moored, each over a short dark reflection painted by this
  step (the water painter is not touched), and a far sail in the gap (`FAR_SAIL`). Everything at the
  waterline stays above y 408, clear of the wildlife's bay (from y 412). The far hill's own form
  (`far-hill`, soft) gains a shade band under the right crest, a warm sheen on the left slopes,
  fifteen levels of dry-stone terraces with olive dots on the open slopes and left of the town, and
  the road (`CHAPEL_ROAD`) in hairpins up the right slope and along the crest past the windmills to
  the chapel's steps. Paint (dev server, 1470 × 694 at DPR 2): `far-hill` 40 ms (271 parts, longest
  2.2 ms), `village` 37 ms (1335 parts, longest 1.3 ms); before 38 and 19 ms. Studio `coast-rock`
  `village-close`; at night the lit windows (`LIT_WINDOWS`) are picked across the whole town and the
  quay lamp joins the chapel's and the mole's (`QUAY_LAMP`, `light.ts`).
- **`promontory`**: the layout's outline cut by hand (noise ≤ 1.1, inside the sky's hang), run on past
  the right edge and 16 below the foot where the top terrace overlaps it. An opaque pale underlayer
  first, so no paper shows at the point (the placeholder's sliver). Its form is fixed
  (`PROMONTORY_FORM`, seeded by name), irregular on purpose so it never reads as coursed masonry
  (G2b, devlog 180): fissures at uneven spacing (a quarter of them in pairs 12–26 apart, the rest
  34–95 near the point and 55–210 further on; about a third shallow cracks), leaning −0.22…0.3,
  zigzagging at two scales, some opening below the rim and some with a side branch; beds 5–32
  apart, each with its own tilt on the face's slope (`SLOPE` ± 0.04) and its own wander, stepped
  across the deep fissures, a third of them hard. The form, `bedAt`, `fissureAt`, `topAt` and
  `footAt` live in `shapes.ts` (GK6), so the wildlife reads them by name; the painter imports them.
  The goats' ways (`GOAT_TRACKS`) get an unbroken lip and a thin undercut on their hard beds
  (gaps a hoof can step), painted with the beds' other lips.
  - A cream-to-white-grey body wash; each block between deep fissures lit high on its left (a lift)
    and a shade plane on its right that eases in width, jogs at the hard beds and darkens into the
    fissure (three marks in one layer); a half-tone facet on some.
  - Beds: short faint lines for the soft ones; the hard ones as ledges whose lit lip crumbles into
    pieces over an undercut that thickens and thins; a fifth of them an overhang, its shadow deep
    under one end and lost toward the other.
  - Fissures as broken tapering darks with a lit hairline on the sunward wall, branches and a few
    side cracks.
  - Ochre and rust stains under the rim and the ledges, long grey limestone streaks, fine runnels.
  - The foot: a cool shade low on the face; along the sea (x 636 to the shoreline's start) one soft
    undercut graded darker downward, its depth wandering and pinched where a buttress comes down,
    a lit overhang over it in places, and a dark wet algae band at the water.
  - GB1: under the planes, broad soft patches of warmer cream and cooler grey across the face, so
    the limestone is not one colour; after the stains, scrub caught on the hard ledges
    (`LEDGE_SCRUB`, `shapes.ts`: where a deep fissure crosses one and here and there along it; off
    the goats' ways by 10, 50 from every slot, below the cliff top's maquis): two to four rounded
    tufts on the lip, each shaded on its lower right, now and then a sprig hanging over; after the
    foot, the tide's marks along the seaward foot: a broken band of black lichen above the wet rock
    and loose clusters of orange lichen specks a little above it, and a few orange crusts on the
    point's upper face.
  - GO2 (devlog 232; the owner: "the wall behind the trees is still looking unfinished"): the face
    reads as bedded rock, not a cream wall. **Strata**: the rock between two beds is one band of
    its own tone (warm ochre, grey or cool), broken at the deep fissures, some with a weathered
    darker foot over the bed below; each stratum has its own short **joints**, staggered from the
    next one's (a dark hairline, a shaded sliver on its left, a lit edge on its right; in a thick
    stratum a joint runs only part way), so the face breaks into blocks; the joints are 40–170
    apart, three in four run part way, a third have a shaded side (a denser grid read as
    masonry). The **shade planes** step at the hard beds (each block its own width, a quarter of
    them almost none) and are stronger behind the terrace, the last block (right of the olive)
    turning away at x 1600 as the others do, with a grey weathering wash; the lit lifts at the rim
    are ragged and lost downward. **Overhangs**: east of x 880 about half the hard-bed runs jut
    (16–80 long), a darker undercut, a lit top and two soft shades cast down the face. **Tint**:
    ochre weathering high on the face behind the terrace, grey lower down. **Damp streaks**: 40
    dark seep streaks from the rim and the hard beds behind the terrace; 48 ochre, rust and grey
    stains (was 34). **Hollows** (`CLIFF_HOLLOWS`, `shapes.ts`,
    nine, weathered out just under a hard bed, off the goats' ways, the scrub and the slots): a soft
    pocket deepest under its upper lip, a lit lower lip, a stain run down from it. **Plants in the
    cracks** (`CRACK_PLANTS`, on the deep fissures east of x 880, off the same): caper-like
    cushions with sprigs hanging from the crack, and dry grass (blades in one batched layer). The maquis on the rim and
    two larger fallen blocks at the foot belong to the `maquis` and `cliff-foot` steps (below).
- **`temple`**: a krepis of three steps (the left ends broken away; shadows under the lips that come
  and go, a few joints, chipped arrises), the fallen drum (short, its fluted flat end to the light)
  and four blocks; the four shafts (`columnShapes()`: a slight taper and swell, hand-cut edges, the
  broken ones ending in a jagged slant that stays on or above their skyline shape), each ivory with
  a cool shade side turning toward the right rim, broken flute touches, drum joints that arch a
  little and come and go, rust runs; two Doric capitals (abacus, echinus, necking lines); the
  architrave slumped 2.5 to the left, two fasciae, its right end broken.
- **`cliff-foot`** (`stones` element, before `shore-rocks`; ADR 0370): the cliff's foot over the top
  terrace's back, which the land leaves ruler-straight (`LAND_BACK`, y 496–500). The face's lowest
  35–60 units in a cool violet-grey glaze lost upward, so the lit gravel reads as ground in front
  of a wall of rock; a toe of rock coming down 2–9 over the land's edge, unevenly; the shade at
  the base on the gravel and a broken dark seam where rock meets it; low scree fans of pale grey
  debris under the fissures (and five more places), shaded on the right, with stones on them and
  spilling beyond; `CLIFF_STONES` (seven fallen stones, `shapes.ts`; GO2: the ones at x 946 and
  1088 are fallen blocks, 22 and 24 wide) as boulders on the ground.
  It skips itself when the view does not reach the foot.
- **`shore-rocks`** (a `stones` element after the land, under the shore, before the trees):
  - The rock shelf in front of the beach, with the pools cut out (`POOLS`, the water painter's).
    Its top edge (`shelfTopAt`) is not a line: `SHELF_LOBES` run rock tongues up to 11 into the
    sand and hollows down to 5 where the sand drifts in. Its right end meets the lower wall's
    foot and the flight's landing, so no bare strip is left. Pale slabs with broken crack lines,
    lit lips and shaded fronts, pits, the rock wet round each pool; sand drifted into the hollows
    and the cracks near the beach; a lit arris where it rises out of the sand; pebbles gathered on
    the sand at its foot, each with its shade. A wet rim over each pool's edge, the far inner wall
    in shade and a lit near lip.
  - The shoreline's ledge and worn lip (G2b, GA1) are gone: the platform step paints the
    headlands' faces and the floor's rims (GO1, Platform above).
  - **The cliff's foot on the sea** (GA1, `FOOT_SHELF`): a broken wave-cut shelf in front of the
    face, long low slabs (2.5–5 out), short tall blocks (5.5–9) and gaps where the face drops
    straight in; each a lit top over a wet front with weed, a joint at its end, a broken reflection
    and foam. Five fallen blocks lie in the water in front of it. The face's own wet band wanders
    in height (it was a ruled band). The motion's cliff laps follow the shelf's front (`FOOT_FRONT`).
  - **The shelf and the painting's foot** (GA1): joints across the shelf's beds so it breaks into
    slabs, each with its own grey; eight stones on the shelf round the pools and seven on the
    foreground (`FOOT_STONES`, on the ground, clear of the pools' rims, the slots, the path and the
    jar); low limestone ledges breaking through the foreground's soil and sand drifted against the
    lowest wall's foot (`paintFootGround`); five more grass tufts at the foot (`GRASS`).
  - The beach flight (`FLIGHTS[BEACH_FLIGHT]`, the land's `paintFlight`): four narrow slabs running
    down to the left from the lower terrace onto the beach's sand (ADR 0370), over the stair's
    stepped side (`STEPS_ROCK`, the platform step).
  - Stones at both beach ends (the `stone` recipe), none on the flight.
  - `SHORE_BOULDER_SHAPES` and `SPLASH_ROCK_SHAPES` (`shapes.ts`, `boulderShape`): sea-worn
    boulders seen a little from above, all wet in shared layers each clipped to its own outline
    (`clipBatch`). Each is a squarish dome with rounded shoulders, one shoulder cut by a flat
    facet and a small step in the crown. Its crown is the broad dry top (`top`), whose front edge
    sits 2 below the slot. The rock has a pale lit crown and left shoulder, the right flank and
    the face below the crown turned from the sun, sea-worn pits and a crack. In the water, each
    has a dark wet foot with a weed band and weed tongues, a broken reflection (dark under the
    foot, pale slices further down) and a broken foam ring with a fainter lap mark. On land
    (`ground`) it has a dark contact and a shadow cast right. The shore boulders are the layout's
    (`SHORE_BOULDERS`), dropped 14 into the water at a headland's foot (GO1: two large blocks and two
    small ones, none along the rims). The one on the beach flight is left out.
- **Edges for the other painters**: the sea is under the promontory (its foot and undercut end at
  the layout's foot) and under the boulders (whose wet feet end at each rock's `y` + 3–5); the
  headlands' faces are land, and their shade and reflection are painted on the water by the
  platform step. The land is
  painted over the promontory's foot (16 under it) and under the cliff-foot and shore-rocks steps.
  The pools' water is cut out of the shelf; the rims reach 1.5 over it. The cliff's reflection is
  the water's (`CLIFF_REFLECTION`); the boulders' and the ledge's are the rock's.
- **Cost** (headless Chromium, DPR 1, the overview at scale 0.9, cold then best of three warm, A/B
  against `main` on the same machine): cliff-foot 21 / 19 ms (new), shore-rocks 127 / 117 ms
  (main 160 / 151), promontory 102 / 95 ms (main 98 / 92). The whole coast is 1.40 s cold and
  1.26 s warm, against 1.40 s and 1.28 s on `main`. The longest part of the rock's steps is 6.6 ms.

### Shore (GB2, `paint-shore.ts`, shapes in `shore-shapes.ts`)
Step `shore` (element `shore`, after `stones`, before the trees; devlog 224). It paints over what
the `beach`, `pools` and `shore-rocks` steps leave, so the beach and the pools read as a place and
not as a wash with dots. Until GB2 the step was G1's draft (`paint-placeholder.ts`, now gone) and
ran before the beach, which painted over all of it. Palette `SHORE` beside `SAND` and `LIME`; lit
from the upper left (shades and cast shadows fall lower right). Placement is data with fixed seeds
(`shore-shapes.ts`), so only the brushwork follows the art seed.
- **Wet band**: a cool glaze from the waterline (`FOAM_LINE`) 9–13 units up the shingle
  (`wetWidth`, under half the swash's `SWASH_MAX` 26), lost toward the beach's back, with a few
  lifted slivers of sky sheen in it. The motion's sheet runs past it and leaves its own drying band
  (`motion.ts`), so the static band is only where the sand is always wet.
- **Sorting**: a speckle of fine grains low on the beach, a faint grey cast over the upper half.
- **The berm** (`COBBLES`, about 280): none in the swash, a few small ones up the fine sand,
  packed and coarser toward the back (half-width 0.9–5). Mostly cream, white and pale grey, a few
  ochre, blue-grey, rust and dark. Each is a cast shade on the sand, a body, a shaded underside and
  a lifted lit top. They thin round the six shore slots' feet (none within 16) and stay off the
  beach flight. `BURIED`: five larger stones half sunk in the berm, flat at the sand line.
- **Wrack** (`WRACK_DRIFTS` along `WRACK_LINE`): drifts of dead Posidonia (a soft brown mat thick
  in its middle, short leaves lying along it, dark to bleached), a few stray leaves up the beach,
  and its felted sea balls (`SEA_BALLS`, egagropili), none on a plant's foot. No driftwood (the
  research doc does not name it).
- **Back** (`BACK_TUFTS`): five tufts of bleached grass in the sand against the shelf, none where
  the vegetation step paints its own.
- **Pools** (`POOL_SHAPES`; the places stay `POOLS`). GO8 (ADR 0397): each pool is a basin, its bowl
  and two or three lobes that square its corners, each inside the bowl's box (`Pool.lobes`;
  `pool-shapes.ts`: `basinReach`, `basin`, `inBasin`); the painted water, the rims, the shelf's holes
  and its wet rings follow that outline. `POOL_WATER` stays the bowl's ellipse (inside the basin):
  the octopus and the crab read a pool as an ellipse.
  The far inner wall is deeper (a third of the bowl's depth); the water is deep blue-green in the
  middle, pale and warm over the near ledge where the bottom shows, with floor stones (each with its
  shade), weed tufts and broken streaks of sky; the rock round each pool is wet and dark, a lit lip
  on the near rim, stones left by the sea round it. The shelf's slabs start at its new top. Before GO8: the shelf's smooth ring over each pool's
  edge is covered with paper and the shelf's own first wash again (its pigments over its box,
  clipped to the covers), out past the shelf's wet rings, so the cover reads as the shelf. On it:
  a low pitted platform, damp patches toward the water, the far inner wall in shade with a wet dark
  foot, a wet line and a lifted lip along the near edge, pink-white coralline crusts at the
  waterline. In the water (clipped to its hand-cut edge, always inside the old ring): the turquoise
  deepening under the far wall into a dark hollow (where the octopus hides), floor stones, weed at
  the waterline and a soft sheen of sky. The hand-cut water keeps each pool slot in it; it is 0.56
  (the small `pool-3`) to 0.67 of the old ellipse.
- **Paint time** (devlog 224; production, cold, DPR 2, total / longest part / parts): 97–100 /
  5.3–5.5 / 594 at 1470 × 750 and 98–100 / 5.4 / 594 at 1440 × 900 (the draft: 93–102 / 5.4–8.2 /
  245). `shore-rocks`' longest part is 17–26 ms now, raster backlog (devlog 218).
- **Studio**: `coast-shore` (155): the beach and a pool close up, each painting only the steps
  round the shore, once per seed.

### Land (G4, `paint-land.ts`)
Steps `land`, `walls` and `beds` (element `land`), in parts. Palette `EARTH`, lit from the left
over the sea. Shapes live in `coast/shapes.ts` (data only, devlog 149).
- **Ground** (`land`): `LAND` is reserved, then pale limestone gravel bleeding into dry earth, a
  few broad warm and cool glazes, the promontory's cool shade over the top terrace's back (a narrow band, 24 deep), darker
  earth on the foreground. Raked gravel: broken dry-brush lines along each terrace's walk, between
  the wall above and the beds (one batched layer per terrace, ADR 0343). About 900 grit specks in
  one layer. **Path**: `PATH` lifted pale down its length, a warm glaze, a trodden middle, its
  darker gritty edges in one batched layer. GO1: flagstones (`paintFlags`): rows across the walk,
  each split into one to three flags, about one in five missing so the gravel shows; the joints
  dark, each flag its own limestone with its shade on the lower right; worn pale patches on the
  landings above and below each flight. Twelve more small glazes of packed earth and cool gravel
  across the terraces, so the floor is not one tone.
- **Walls** (`walls`): for each wall, its shade cast on the terrace below, the face reserved and
  washed (warm up top, cool at the foot), then dry-stone work clipped to the face: a coping course
  of broad slabs over rough courses of flat pieces (`wallStones`). Three batched layers: the
  joints (the face dark with every stone lifted out, and a soil pocket at each crack slot), the
  stones (each its own limestone), and each stone's shade on its lower right. Then ochre and grey
  lichen and rain streaks, the coping's broken lit top and the shade line under it (batched), a
  shaded foot, and dry grass tufts (`WALL_GRASS`, away from the wall and crack slots).
  GO1 (ADR 0388): `WALL_FACES` stand full height to the seaward end (`wallDrop` is the wall's
  height), where W1 and W2 meet their headland's face and W3 the beach steps' rock; the end is built
  of quoins, long and short in turn, its edge catching the light. The face stands in a cool glaze
  (deeper toward the foot) under the lit coping, and its cast shadow is dark where it meets the
  terrace below before it softens. `WALL_TOPS` are the copings. GO8: the lowest wall stands on a
  footing (`paintFooting`): a course of large foundation blocks along its foot (each a lit top over
  a face in light shade, dark where it meets the ground; gaps at the flight), packed earth in front,
  all out of the bottom margin.
- **Flights** (end of `walls`; the beach flight is painted by `shore-rocks`, ADR 0370): `FLIGHTS` from `STEPS`, each step a rough slab with a lit tread
  over a shaded riser, a worn lit nose, and the flight's shade cast right; GO1: the flight's west
  cheek, its stepped side lit from the sea with a dark seam on its outer edge.
- **Beds** (`beds`): `BEDS`, ten rounded strips of tilled soil along each terrace's front behind
  its coping, under every bed slot. Each is dug by hand (G4b): its back edge wanders, its ends are
  rounded unevenly, its soil a little warmer or greyer, its furrows at its own spacing and tilt, some
  broken. They share one soil layer (darker toward the coping), one layer of raked furrows and one of
  lit grit lips on the gravel side. GO1: the soil is darker and richer, dug in clods (each a dark
  lump with a lit top), and a ring of small edging stones lies round every bed (put back pale over
  the soil, each its own limestone, its shade on the lower right). GO6: the edging stones vary in
  size (one in seven larger), about a third are sunk low, and runs of two to four are missing; soil
  spills over the near rim onto the gravel, and the damp side toward the coping is darker. GO8: what
  survives at the overview: the furrows wider and darker along the bed's long axis with a lit ridge
  above each, the damp near half darker, a weed tuft or two at a rim. They hold no plants: the player
  grows them. Then the two terracotta pithoi (`JARS`), off every slot.
- Work whose box misses the canvas is skipped (`inView`): a close view paints only what it shows.
  Each wall, bed, flight and jar has its own rng, so skipping one changes nothing else.

### Vegetation (G4, `paint-veg.ts`)
Steps `maquis`, `olive` and `pine` (element `trees`), in parts. Palette `VEG`, lit from the left.
- **Maquis** (`maquis`): `MAQUIS` along the promontory's back (paler toward the temple); GO2: seen
  from below, thickets of two to six bushes of mixed size (7–21) straddling the cliff's rim (most
  of each above it) with bare rock between, small and sparse over the goats' way west of the
  olive (seeded `coast-maquis`; a fixed stride read as a row of beads). The clumps' batched layers
  are grouped by place (`near`, groups at most 320 × 192), so the cushions' layer no longer spans
  the whole land at full resolution.
  GA1 (devlog 226): every clump (maquis, phrygana, shore clumps) is a soft cushion: its body lifted
  where the sun catches the dome's upper left, its shade gathered in its foot and the lowest lobes
  (a crescent on every lobe read as cut paper), softer edges. The ledges' scrub on the cliff face
  (`LEDGE_SCRUB`, the promontory step) is the same: five to eight small soft lobes in a dome, a lit
  top, a shaded foot, its shadow on the rock to the lower right, twig flecks.
  `PROMONTORY_PINE_SHAPES` (G4b: seven small far Aleppo pines of varied height and lean, a few
  strokes each: a slender stem forking into two to four limbs, a pale flat needle cloud at each
  tip with sky between, a lit fringe of needle flicks on top, hazier toward the temple), `PHRYGANA` cushions
  (grey-green or summer rust, a short shadow to the right, twiggy flicks), `SHORE_CLUMPS` in pockets of soil behind the shoreline ledge (G2b moved them off the rock), softening
  the shoreline's edge, and dry golden `GRASS` on the terrace ends and the foreground. Every clump
  is a cloud of scalloped lobes in two batched layers: the lit body, then each lobe's shade on its
  lower right.
- **Olive** (`olive`, ADR 0367): the olive species' tree, `planOlive(OLIVE_TREE.seed)` at growth
  1, at 1.12× its box with its base on `OLIVE.base`, painted with the species' helpers one layer
  per part. The scenery adds paper under the trunk, its shadow on the gravel and a clip at its sole.
  GO2 (devlog 232) adds, from the same plan: the crown in masses (each tuft a soft cloud, a shade
  in its lower right where it is not lit, a darker heart in the shaded ones), so the leaves sit on
  foliage and not a spray of stamps; a silver sheen lifted over the lit tufts' tops after the
  leaves; two narrow hollows along the trunk's flutes (a pocket deepest under its upper rim, a lit
  lower lip); and
  the foot set into a patch of dug earth running into the beds either side with a dark contact and
  dry grass, so the root skirts' flat clip and the gravel gap between the beds no longer read as a
  pale plinth.
- **Pine** (`pine`, ADR 0389, superseding 0380): its own painting from its own data
  (`coast/pine.ts`, `PINE_FORM`, fixed): the species' tree at 1.8× read as a thin pole with the sea
  through it and its crown above the owner's window (GO2, devlog 232). Its foot on `PINE.base` (166,
  762) on a low rock on the beach, the trunk leaning out to the left and easing upright to its fork
  (`PINE.top`, 96, 420), 46 wide above its flared foot and 25 at the fork; five limbs (a flat bare one to the left, the
  birds' perch, and four into the crown), four dead stubs, a twig into each clump, and eleven flat
  needle clumps in tiers: an umbrella crown (y 264–426) under the corner button and left of the
  chapel, over the village's left end. Parts: its shadow cast right on the shingle, the rock; the
  wood (trunk, limbs, stubs, three roots gripping the rock) over an opaque underlayer, a grey-brown
  body, rust plates where the outer bark has flaked and grey flakes, fissures along the stem and
  breaks across it, the side away from the upper-left light in shade with a lit edge, warm light on
  some plates, the limbs and the trunk's top in the crown's shade, a dark grip at the foot, the
  twigs (three layers in all, `mixBatch`); then the crown in two layers: each clump a dense core
  and a cluster of tufts over an opaque middle, every outline edged unevenly with needles that
  stand up on top and droop beneath (`fringe`), a dark flat underside, deep shade under the
  lowest tufts, the upper tufts lit yellow-green on the sun's side. The motion's mask of the
  trunk on the beach follows `PINE_TRUNK`'s half widths. `PINE_TRUNK`, `PINE_BRANCHES` (nine samples a piece of wood, the
  needles over its upper side counted on a 4-unit grid of the clumps) and `PINE_PADS` are computed
  from `PINE_FORM`; `veg.test.ts` checks them, the crown's place in the owner's window, the chapel
  and the village's centre clear.
- Crowns above the skyline (olive, pine, promontory pines) take the sky's wash, as devlog 170
  says. They reserve no paper there, so no white gaps show.
- **Perches for the wildlife** (all in `shapes.ts`): `WALL_TOPS` (the copings), `OLIVE_LIMBS` (the
  olive's trunk, scaffold limbs and boughs at least 2.5 thick), `PINE_BRANCHES` and `PINE_TRUNK`
  as painted (`WoodPt`: nine samples a limb of the painted ribbon, wobble included, each with its
  half width `hw` and the `leaves` round a bird's body above it; `treeWood()` in `paint-veg.ts`
  derives them from the plans, `veg.test.ts` checks them; ADR 0382), `JARS` (rim at `y - h`), and
  `PROMONTORY_PINE_SHAPES`.
- **Cost** (headless Chromium, DPR 1, overview at 0.9, warm, load ≈ 5): land 155 ms, walls 235,
  beds 62, maquis 96, olive 37, pine 48: about 640 ms (900 ms cold). The longest part is 9.6 ms
  (a wall's batched layer). G4b (devlog 190) added nothing measurable; its pine's
  longest part (the species' skeleton or bark, one call each) is the step's longest, about twice the
  wall's at the same load.
- **Cost after GO2** (devlog 232; dev server, 1470 × 694 at DPR 1, overview, `main` alternated in
  one session; total / longest part, ms): `maquis` 113–115 / 6.9 → 71–77 / 6.8, `pine` 46–51 /
  7.2 → 37–45 / 10.1, `olive` 43–49 / 10.4 → 62–68 / 10.5, `promontory` 130–133 / 8.0 → 129–142 /
  8.4: the four about 300 ms against 335.

### Wildlife (GK0, ADR 0373)
`fauna.ts` holds the whole table: the island cat from the start; then the gull, cicada, Balkan
green lizard, cabbage whites, marbled rock crab, bees, swallows, blue rock thrush, swallowtails,
goats, Hermann's tortoise, damselfish, scops owl (night only), hoopoe, house gecko (night only),
octopus, heron and dolphins (the last three rare). Rows whose creature is not painted yet (the
hoopoe and the house gecko) are skipped; the shared bees, butterflies, swallows and heron come (docs/systems/fauna.md › The
coast). `wildlife.ts` reads every place by name from `layout.ts`, `shapes.ts`, `sea.ts`, `slots.ts`
and `geometry.ts`:
- Still water is `SEA_WATER`; the rock pools (`POOL_WATER`) join the water layers' clip as `moving`.
- Perches (133, none within 20 of a slot, all inside `COAST_SEEN`, x 60–1530 and y 240–985:
  what every landscape window's overview shows, out of the margins' deep fade, ADR 0382): the
  copings (`WALL_TOPS`), the olive's fork and limbs and the pine's lower limb on the upper side of
  their painted, bare, thick enough wood (`OLIVE_LIMBS`, `PINE_BRANCHES`, `limbTop`), the jars' rims, the splash rocks' tops,
  the architrave, the broken columns and the drum, the caique's mast top and rail (they ride its
  carrier), the far pines' highest needle clouds (off the slots) and 92 ledge stretches on the
  goats' six ways (`GOAT_TRACKS`, GK6, devlog 195): the cliff top west of the olive and three hard
  beds under it, the lowest running out under the temple to the point above the sea's notch, and two
  hard beds east of the olive to the right edge. Each way is cut into stretches about 10 long,
  split at the deep fissures where the beds step (`<way>-<k>`), and the rock painter lays an
  unbroken lip along every bed way. Far ones carry their own measure: `TEMPLE_SCALE` 0.13,
  `CAIQUE_MEASURE` 0.09.
- Ground: each terrace's gravel walk (three per terrace), the path, the beach and the scrub at the
  terraces' ends. Faces: the three walls where they stand full height, and the splash rocks' fronts.
- Regions: the shallows (water minus rocks), the three pools, the bay far out under the far hill
  (left of the low suns' glitter path; the sea plane's scale, 0.01 → 0.04), the sky over the cove,
  the olive's and the pine's bark.
- The heron wades at three stands off the beach's waterline. `coastPerspective(x, y)` gives the
  terrace lifts and faces on the land and `perspectiveScale(y)` elsewhere; within 0.02 of every slot
  but `crack-1` (0.03: a slot in a face takes its own y's lift, the face its coping's scale).
- Studio `coast-wildlife` (`targets`, `targets-close`, `targets-far`) draws every place over the
  painting; `fauna-coast/all` runs the table over the cove.
### Sound (G7, ADR 0376)
`Scenery.sound` is `coast`, the coast's own bed (docs/systems/audio.md › Coast): the sea breathing
on a pebble beach (a wash up the shingle every 6–10 s, then the hiss and rattle of stones drawing
back, over a far surf and small laps at the rocks), a light breeze in the pines, and a far cicada
chorus that swells toward the hot afternoon and stops at dusk and in rain. Rare voices sit where
the painting puts them: the caique's rope and hull and the chapel's sunset bell to the left, goat
bells on the promontory to the right, a far gull anywhere; at night a Scops owl's spell and a few
crickets. The mixer reads The sea on the pebbles, Breeze in the pines, Cicadas, Gulls and goat
bells, The owl and crickets. A `coast:gull`, `coast:goats`, `coast:scops-owl`, `coast:cicada` or
`coast:swallows` sighting makes its sound more frequent (`fauna.ts` ids).

### Daylight (G5, `sky.ts`, `light.ts`, `daylight.ts`, ADR 0372)
The painting is on white with no sky step; the sky is the daylight's plates (docs/systems/daylight.md
› Coast). Studio `coast-daylight` (158).
- **Cut round the temple** (ADR 0372). `plateSky()` follows the ground without the columns
  (`groundAt`: the far hill, the horizon, the promontory) with a 4-unit hang, 0.5 over the krepis
  and 1.5 over the far hill (GB1: its edge is a soft wash, and the deeper hang read as a dark rim
  along the crest at sunset and at night).
  A second clip takes out `TEMPLE_CUT`: each painted shaft (`columnShapes()`), the two capitals and
  the architrave, 0.7 inside their edges. Each base wash covers `washSky()`, the same line 48 lower,
  so no wet edge shows. The sky reaches every column's edge, runs under the architrave, and covers
  the island behind the base. `SKYLINE` is unchanged (the sun's clip, the stars, the slots).
- **Skies**: midday a clear cerulean overhead thinning to a warm haze on the horizon; sunrise lilac
  into pale peach, a gold glow round the sun, a pearly haze on the horizon, two quiet lilac bars;
  sunset violet over rose, an apricot band low, an ember glow round the sun, three violet bars lit
  apricot underneath; night a deep granulating blue paler over the horizon, the shared 30 stars and
  170 smaller ones (`COAST_NIGHT_STARS`, kept off the pine's pads, the olive and the temple). After
  the clip, the far hill, the headlands and the far islands are glazed in each phase's colour
  (`DISTANCE`).
- **Clouds** (GB1, places in `distance.ts`, the same shapes in every light from fixed seeds): a low
  bank of fair-weather cumulus building over the far hill (`CLOUD_BANKS[0]`, base y 286, tops to
  about 240: the band a 1470×750 window shows above the hill) and a smaller one over the promontory,
  and four high thin streaks drawn out on a slant (`CLOUD_STREAKS`), each two or three broken pieces.
  At midday they are lifted out of the wet blue (lost edges, a soft lilac-grey belly under each
  bank), never cut-out shapes; one of the old small clouds stays high at (940, 118) for tall views.
  At sunrise and sunset the bank over the hill is a soft wash of the shade's colour (lilac, or
  violet-plum into rose) with a lost lower edge and the light's colour dropped into each lobe's
  lower right, toward the low sun, and the streaks a thin tinted glaze; at night the bank is a faint
  indigo and there are no streaks.
- **Sea plate** (`COAST_WATER_SKY`): the horizon's colour and the near water's as two washes lost
  into each other: turquoise at noon, pearl and peach to a softened turquoise at sunrise, apricot
  to dusky teal at sunset, night blue to ink. A broken path of light under each low sun (sheen plus
  soft dashes, `sunPath`) and a moon path at night. The plate then thins toward the viewer
  (`WATER_NEAR`, over `WATER_FALLOFF` 280 units), and lies on the sea at `COAST_WATER_ALPHA`
  (`ScenerySky.waterAlpha`, 0.34–0.78): far water mirrors the sky, the shallows keep their floor.
- **Light** (`light.ts`): shadows to the right and toward the viewer (both suns are over the sea on
  the left): the promontory's face and foot, each wall's face and the strip below it, each column
  along the krepis, the olive's trunk and crown on the top terrace, the leaning pine's on the
  beach; short pools at midday. Sunrise and sunset: warm paper on the temple and each shaft's lit
  flank, the village, the olive's sun side, the pine's trunk and the walls' seaward ends; the
  promontory rose; the near cove lifted so the warm grade does not grey it (midday too). Night:
  cool paper on the temple, the point, the village and the cove, seven lit windows
  (`LIT_WINDOWS`, from the village's painted openings) and the chapel's lamp (`CHAPEL_LAMP`), small
  and steady, the harbour light on the mole's post (`HARBOUR_LIGHT`, GB1) with five warm dabs below
  it on the water as its broken reflection, and the extra stars. All through the existing
  `LightArt.lights` hook, which gets the phase: no contract change.
- **GA1** (devlog 226): at the low suns the light plate rakes the point, the headland's rim and
  the faces east of its deep fissures, and the columns' left flanks (warm), with their right sides
  cool. **Margins** (ADR 0387, `margins.ts`): the coast paints its own margins step (the shared
  field, the left side narrowed to 140 units) and lays the same lift on its sea plates and on what its
  sky plates have of the land (`landShare`: it lets go over 60 units above the ground line), so the land's
  sides dissolve alike in every light and the open sky runs on to the painting's sides; the far headland's wash is
  only what shows over the far hill.
- **The pine through the margin** (GO7, devlog 238): the margin field lets go over the pine's
  wood (`pineHold` in `margins.ts`: a 2-unit mask from `PINE_FORM`'s trunk, limbs and stubs,
  full on the wood and a unit past its edge, gone 5 units out). Both the margins step and the
  plates read the same field, so the trunk is solid from roots to crown and takes each plate's
  tint like the rest of the painting. Only within 24 units of the picture's left edge does the
  hold ease off, so the limb tips and the crown still dissolve into the paper.
- **Grades** (`COAST_GRADES`): the low glows over the sea at each sun's x (glowY 0.4), no lantern,
  sunset apricot 0.34, night a blue 0.5.
- **The temple's shade** starts under the slanted break on the broken shafts, and the architrave's
  is clipped to the fragment (`temple.ts`), so no dark wedge stands against the sky.
- **Cost** (Chromium, dev build, laptop under load, `bench.mjs`-style timing of each plate's own
  painting): sky plates 107–250 ms (night the cheapest, sunset the dearest), sea plates 44–64 ms,
  light plates' marks 72–98 ms (night 1). The oasis's on the same run: sky 105–221, basin 41–70,
  light 70–135. Each plate is one task, as in every garden.

### Motion (G6, GS1, GS2; `motion.ts`, `swell.ts`, `pose.ts`; ADRs 0282, 0374, 0362)
`createCoastMotion` is `COAST.motion`, in the coast's lazy chunk. Like the oasis's (Oasis ›
Motion) it goes over the still painting, about 95 sprites painted once in parts and sealed into
`ImageBitmap`s; each frame blits them as a pure function of `t` (the renderer's animation time,
which `freeze()` holds; tempo 1) and of the daylight the scene passes to `draw` (ADR 0362). The sea
should read as alive at the overview and stay calm: slow, soft, nothing flashing, nothing looping.
- **The swell** (`swell.ts`, eager, pure in `t`): one schedule every moving part reads. Crest `n`
  breaks at `n · 10.6 s` ± 1.6 s (seeded), with a seeded strength 0.35–1 in sets of about seven. It
  is born at the horizon and runs in at `(2 + 0.011 · g) · shoaling(d)` units of depth a second
  (`crestSpeed`; g up from the horizon): slow and close far out, gathering speed as it comes in,
  then over the turquoise shelf (depth under 175) slowing again to 0.68 of that at the beach
  (GS2), so the crests bunch to about 45 units apart before they break instead of spreading to 64;
  some 104 s from horizon to break. `crestDepth`/`travel` read a table of the integrated speed
  (every 0.25 units). The break peels left to right along the beach over 2.6 s (`delayAt(x)`).
  `swellAt(depth, x, t)` gives the water's height anywhere (sharp crests, long flat troughs,
  continuous in `t`). Depth is `depthOf(q)`: the shore distance unstretched (`SEA_STRETCH`);
  `bandDepth(q)` is the depth of the crest line through `q` (the lines wander ±6 %,
  `contourWander`), which the caique's heave reads so it lifts as the band passes it.
- **Crests** (GS2; clip: `SEA_WATER` less every rock outline): each crest is laid in long
  overlapping pieces along a line of equal depth (`shoreContour` at 54 depths, closer near the
  shore, built one per part), so it bends round the coves, wraps a little way round the headland
  (a piece fades only past 0.32–0.62 rad of slope) and slows into the cove. A piece is a band
  sprite (`BAND`, 200 × 40 units, painted at 2 px a unit): a broad soft lighter, greener back
  behind the crest line (aqua toward aqua-pale, lifted source-over) and a darker teal trough ahead
  of it, granulated, uneven along the length and feathered at the ends. It is drawn as wide as
  0.72 of the gap to the next crest (`crestSpeed(d) · period`: tens of units by the beach, a few
  far out), fading in under the horizon and out at the break; each band also swells and fades
  slowly along its length (a sine in x, its number and `t`). About four pieces in ten carry a thin
  broken highlight (`gleam`) on the crest line if the crest is strong: bright by day, at the low
  suns, faint at night; the bands themselves go 45 % quieter at night. Eleven layouts, taken by the
  crest's number.
- **Parting round rocks and the hull** (GS2): every wet rock and the hull is an obstacle at the
  depth of the grid line through its foot (`obstacleDepths()`). Once a crest has passed a splash
  rock or the hull, the stretch of the crest behind it lags (0.6–2.6 s, by its width, a Gaussian
  about twice its width) and thins in its lee, the lag healing over `min(30, 8 + 1.2 × half its
  width)` units of depth: the crest parts round the obstacle and closes behind it. Only that
  stretch is drawn in short spans (7 columns each) from the band sprite's matching slice; the
  rest of the piece stays one blit. (The boulders along the bastion's foot do not part crests:
  the bands have faded there.)
  The rocks' foam and rings and the hull's ring keep the same depth, so a ring starts as the band
  reaches the foot.
- **Catspaws**: 24 short pale streaks (34 before GS2) and 8 troughs drift slowly in (0.6 units/s × `seaScale`),
  each from 29 places picked once, as before (G6).
- **Caustics** (clip: the pale shallows, `shoreward(shallowsEdge())`): a 128 px tile of a net of
  light lines (the edges of cells on a torus) filled twice as a pattern, foreshortened, sliding
  apart at 0.4–0.6 units/s and breathing; alpha 0.26–0.34 at noon, less at the low suns, none at
  night (only the sun nets the sand); under the crests. Two fills, no blits.
- **Glints**: 128 twinkle slots (each a 0.5–1.4 s life on a 1.4–3.6 s cycle) pick, per pass, a
  low-sun road (sunrise + sunset weight), the moon's road (night weight × the moon's light) or a
  scatter over the near water (midday × 0.3), else stay dark. A road lies under `sunDisc`'s or
  `moonDisc`'s x, dense near the horizon and widening toward the beach; a glint is a small hard
  lifted spark or a small cluster, over a teal shade so it reads on bright water. A low sun's glint
  (GS2) is its own sprite: a white core in a pale gold flare (`SUN_GOLD`) over a warm grey shade,
  so under the light plate's multiply (which can only darken) the core stays as bright as the
  plate allows and the flare is the warmest mark on the water. Blue-white at night.
- **The shore break** (GS2; clip: a band along `FOAM_LINE`, 18 units out to 32 up the shingle,
  less the rocks and the pine's trunk): nine overlapping reaches, each with a breaker (a broken
  white lip, 1.8–3 units, over a darker turquoise face), the bore (broken white water in a soft
  white band behind the front), a lace, the lace left at the turn (the same scallops broken into
  holes and bubbles), a wet band (`SAND.wetDark`) and a sheet of water (aqua-pale, from its edge up
  over the waterline, fading upward), their ends feathered. Each reach takes each crest at its
  place on the peel plus a seeded stagger of ±0.45 s of its own (`reachTime`), so the line
  arrives in sections, not all at once. The lip forms 13 units out and comes in over 2.6 s,
  pitches into the bore, then runs on as the sheet's leading edge up the shingle, 9–24 units
  (`9 + 15 · strength`, never past `swashLimit(x)`: `SWASH_MAX` 26, and 12 units short of every
  beach slot) in 2.2 s; the bore thins as it climbs. It rests 0.7 s and slides back over 3.8 s;
  the lace is left at the turn and breaks up there over 3.2 s while a thinner lace follows the
  sheet down; the wet band left at the top dries over 6.5 s. The run never reaches the beach's
  back or the rock pools (tested: 20 units short of every pool).
- **Water meeting stone**: the foam ring at each wet boulder's and splash rock's foot rises and
  swells out with the swell there (`swellAt` at the rock's depth), and each crest leaves a ring
  spreading round the foot over 4.4 s. The cliff's foot laps with the crests that reach it, and
  (GO1, ADR 0388) the swell breaks on the headlands' feet (`FACE_FEET`, in reaches of about 36
  units): a band of white water at the foot and spray above it, which climb the face (3.2 units)
  and brighten as a crest arrives, then fall back. No lap along the rims: the sea meets that rock
  out of sight.
- **Pools** (clip: `POOL_WATER`): still mirrors; now and then (a 29–47 s cycle, about half the
  passes) one small ring spreads over 9 s.
- **Caique** (ADR 0374): `under` draws a plate of the sea painted without the boat (the painting's
  own `sea` step over `CAIQUE_BOX`, 5 px a unit, feathered over 6 units) and the reflection, mirrored
  to the pose (its lifts over the water, its colours multiplied in), before the mirrored sky. `draw`
  then adds a ring spreading from the hull as a strong crest lifts it, the mooring line as a thin
  stroke from the posed stem to the water, the hull and rig carried by the pose and clipped at the
  water line (the keel runs on under it), and the buoy bobbing on its own.
- **The pose** (`pose.ts`, eager): `caiquePose(t, out?)` → `{ dx, dy, angle }` about `CAIQUE`, the
  angle clockwise in radians: the swell's heave at the caique's depth (0.65 units, with a little
  pitch as the crest reaches the bow first), a chop (6.7 and 3.9 s), two rolls (8.3 and 4.7 s) and
  a slow surge on the mooring (23.3 s), within `CAIQUE_SWING` (0.9, 1.25 units, 1.9°).
  `posePoint(q, pose)` carries a point of the boat at rest. Each `draw` writes the pose into
  `COAST_CARRIERS.caique.pose` (ADR 0373), so a perch on the mast or the rail rides the boat via
  `carried`. Under reduced motion nothing writes it: it stays at rest, on the painted boat.
- **Layers**: everything is on `waterSurface`, under `entities`: a plant in the shallows (the
  Posidonia) or a pool is drawn over the marks, which pass under it as if it stood above the
  surface; the marks never draw on a plant. The light plates are multiplied over the marks, so
  noon, the low suns and night tint them like the painting. The fish (`underwater`) are under the
  marks: the caustics and crests are faint enough to leave them readable.
- **The generic surface** is off (`pondSurface: 0`): its shimmer bands and rings landed anywhere on
  the open sea and doubled the swell; with it off, reduced motion leaves the sea a still painting.
- **Cost**: at most 300 blits, 2 pattern fills, 7 clips and 1 stroke a frame (tested), every
  clip a cached `Path2D`, no allocation per mark. `MOTION_BOXES` skip what the view misses and
  `MOTION_BOUNDS` the whole draw. Bench numbers in devlogs 184, 213 and 223.
- **Looking at it**: `sprout.advance` moves the dev clock, not `t`. To see frames at chosen times,
  replace `requestAnimationFrame` with a queue after `sprout.freeze()`, `unfreeze()`, and call the
  queued frame with timestamps 50 ms apart (devlog 213); or the studio's strips.
- Studio `coast-motion` (159): `cove`, `cove-frames`, `beach`, `beach-frames`, `boat`,
  `boat-frames`, `rocks`, `pools`, `swell`, `swell-frames`, `shore-break`, `shore-break-frames`,
  `crest-parting`, `rock-rings`, `caustics`, `glints-sunset`, `glints-night`, `glints-noon`,
  `coast-motion-sprites`.

### Left for later tasks
The acceptance pass (G8, devlog 225) holds the full list of open items, ordered by how much they
hurt a first look. The lasting ones:
- Water (devlog 176): the far hill's reflection is faint; the shingle's spatter reads a little even.
- View (devlog 226): the phone's first view is 40 % sky (one focus for every window shape; a
  per-scenery portrait framing is a contract change); `scrub-1`'s tree cannot show its crown in a
  wide window at its scale; `low-4`'s medium plant still touches the right edge's dissolve.
- Daylight (devlogs 182, 225): the architrave, the capitals and the crowns sit under the sky's
  wash, and the skyline's 2-unit reach either side of each column leaves a pale sky-tinted band
  down the columns' sides; Posidonia stays teal at sunset. (GA1 fixed the left side's veil, ADR
  0387, and gave the sunset its raking light.)
- Motion (devlogs 184, 213, 223): `sprout.advance` does not move the water; no overcast
  light, so glints ignore the weather.
- Wildlife (devlog 183): no perch on the chapel or the village (too far for a bird to read); the
  first splash rock's top is all slot.

## Tests
- `src/scenery/coast/water.test.ts` (G3): the water's steps and their order; recording hash pins
  (overview and a close view of the caique); no part over 130 k calls or 400 k pixels; every step
  in many parts; the sea's washes cover the sea and the beach's runs under the shelf; depth lines
  across the sea, deeper ones farther out, never looping; the shallows' slots in the water, out of
  the deep and off the dark seabed, most on sandy windows; pool slots in a pool; beach slots on
  the beach below the foam; the caique on open water, clear of every slot, the reflections below
  the horizon.
- `src/scenery/coast/motion.test.ts` (G6, GS1): the motion is pure in `t` and the light, holds when
  frozen, always has crests, catspaws, caustics, rock foam and wavelets; breakers, glints, rock
  rings, hull rings and pool rings come and go; every mark in its water and off rock and the boat,
  the shore wave never past its line; glints on a road under the low sun and the moon, scattered at
  noon; every reach breaks once a crest; the caique heaves with the swell at its depth; the pose
  bounded, continuous and inside the plate; the pose written into the caique's carrier (a mast perch
  follows it), at rest under reduced motion, where nothing is drawn; nothing off screen; at most 300
  blits and 7 clips a frame.
- `src/scenery/coast/swell.test.ts` (GS1): crests in order about a period apart in uneven sets; the
  latest crest for any time; a crest's run in from the horizon to the break (slower far out); the
  break peeling left to right; the water's height bounded, continuous, highest under a crest; no
  wave run up to a beach slot.
- `src/scenery/coast/coast.test.ts` (G1): offered to everyone; self-consistency
  with no building, lantern, eave, falls or streams, and its motion; its paint steps by element;
  habitat words; `pathOut` from the bottom edge up the terraces; the framing (the temple, open sea,
  the sea edge's slots and beds on all three terraces in the portrait crop; sky above the temple at
  16:9; both suns in the crop); the broken shoreline; land, beach and shelf against the sea; 45–56
  slots with prefixed ids, every habitat (4+) and size (2+), beds on each terrace, wall, crack and
  splash slots, a tree in the beds and one in the scrub; slots in the world, out of the sky, off the
  promontory and the temple; water slots in the sea or a pool; rock slots on a coping, face, splash
  rock or the bastion; terrace scales and bounds; path slots; spacing at 1.25×; the sun, moon and
  stars in open sky, the sun side, the skyline down to the silhouette and between the columns, the
  plate band; the flora profile and its one species; an empty wildlife table; a v4 garden with
  coast plants validates and round-trips.
- `src/scenery/coast/fauna.test.ts` and `wildlife.test.ts` (GK0): the table (thresholds, one
  arrival per count, shared rows, skipped rows) and every place against its shape, the regions,
  the carrier and `coastPerspective` (docs/systems/fauna.md › The coast).
- `src/scenery/coast/shore.test.ts` (GB2): the shore after the beach, the pools and the shore's rock;
  cobbles up the beach, more and coarser toward its back, off the beach slots' feet; buried stones,
  sea balls and tufts on the beach; each pool's hand-cut water inside the shelf's old ring, its cover
  over the ring, its slot in the water. The shore's marks are pinned in `parts.test.ts`.
- `src/scenery/coast/rock.test.ts` (G2): the rock's steps and where the shore's rock falls in the
  order; pinned recording hashes (overview and a close view of the temple); no part over 60 000
  calls or 400 000 pixels, every step in many parts, few pixel reads per step; the hand-cut outlines
  within the sky's hang; the promontory's top and foot; fissures of uneven spacing and hard beds;
  each column covering its skyline shape; the shoreline's face and lip runs; each splash slot on
  its rock's flat top; every rock wider than tall; the village on the far hill in rows. GO1 (ADR
  0388): each headland's face runs from its rim (west corner to the wall's coping) to a foot on the
  shoreline, at least 45 units of rock and more than the wall it ends, is land and not sea, the top
  one higher than the bastion, and the motion's breaks follow each foot; the back edges run down to
  the left on the shoreline; the fallen blocks lie in the water within 40 of a foot and 40 from
  every water slot; the cliff's fallen blocks off the other rocks.
- `src/scenery/oasis/motion.test.ts` (O6): the scenery's motion; sprites in small parts; pure in
  `t` and held while frozen; every element always moving and passes differing; every mark inside
  its water (the oued's off the bars); the rings spreading from the inlet; livelier at the bars'
  heads than elsewhere; the falls gathering speed; nothing under reduced motion; nothing off
  screen, only what the view sees; at most 110 small blits and 7 clips a frame.
- `src/scenery/oasis/daylight.test.ts` (O5): wiring and the sun side; its grades warmer and
  more golden by day, glowing over the notch, no heavier at night, no lantern, read by
  `gradeFor`; sun, moon and the dense stars in open sky; the washes clear of the plate's lower
  edge and only 4 under the rock; the basin's mirrored sky turquoise in every phase; plate keys
  and the light print (grades only in the oasis's); pinned recording hashes of all three plates
  per phase; plate cost under 1.5× the waterfall's (about 1.1×).
- `src/scenery/oasis/veg.test.ts` and `land.test.ts` (O4): their steps; pinned recording hashes
  (overview and a close view); no part over one big mark's work; many parts per step; the big
  palms from the layout, their crowns round their tops; the grove on its floor; each wall face
  hung from its coping, every wall slot on a face; the near shapes in the world and off the oued;
  few drying passes per group of plots and wall, and the loose things off slots, perches and creatures.
- `src/scenery/oasis/water.test.ts` (O3): three steps, pinned recording hashes, no part over one
  big mark's work (overview and the basin's corner close up), many parts per step, the steps in
  the water and the gate across the coping, each fall off a wall's coping inside its box, each
  fall spilling from its run's end as wide as the channel onto the next run or the inlet (O11), the
  bars in the oued, the big one the layout's bar and none on the shallows' slots, the exported boxes;
  the tank's hand-cut lines near the shared shapes, reeds and rushes off slots and stands (AO2).
- `src/scenery/oasis/oasis.test.ts` (O1, O8): offered to everyone; self-consistency
  with no building, lantern, eave, falls or motion; its own steps in order, by element; habitat words; the portrait crop and `pathOut`; the basin inside its stone and the
  streams to the bottom edge; 40–49 slots with prefixed ids, every habitat (4+) and size (2+); in
  the world at 1.25×, out of the sky and off the bluff; water, land and shore slots against the
  water; rock slots on a coping or the talus; terrace scales (ADR 0300); footpath slots; spacing at
  1.25× (distance, footprints, nothing over a raised slot's base, trees); the sun, moon and stars in
  open sky, the sun side and the plate band; the flora profile offering nothing; the wildlife
  table; a v4 garden with oasis plants validates and round-trips through export. O2 adds: the
  whole ksar and most of the basin in the portrait crop; the ksar under y 150 and clear of the
  corner controls with sky above it at 16:9; the skyline down to the silhouette everywhere and
  within 5 of it over the ksar.
- `src/scenery/oasis/rock.test.ts` (O2): the rock's two steps; pinned recording hashes (overview,
  close view) and the same crumbling per block; the shapes exported for daylight, each foot inside
  the bluff; no part over one big mark's work; both steps in many parts; flanks tucked under the
  fronts, and the hand-cut outline within 3 of the bluff.
- `src/scenery/waterfall/waterfall.test.ts`: offered to everyone; self-consistency; no building,
  lantern or eave; the paint steps' order; habitat words; the falls off centre under the notch, into
  the pool; the pool at the cliff foot and the stream out of it to the bottom edge; the trail and
  `pathOut`; the portrait crop; boulders off the falls; slot counts, ids and prefixes; slots in the
  world, out of the sky and off the falls; at most a fifth of the falls hidden; water slots on the
  water, land slots off it, shore slots near it; ledge, crown and ground slots and their scales;
  stones and boulders; the lotus-sized pool slots; spacing at 1.25×
  (distance, footprint overlap, cliff plants, tree crowns); the sun at 8–16°, the moon's arc and
  the stars in open sky; the sun clear of the tree crowns; the sky plates' band.
- `src/scenery/waterfall/falls.test.ts` (S9): the motion is the waterfall's, painted in parts,
  a pure function of `t` (two motions alike, one moment twice alike), held while frozen and moving
  0.15 s later, always more than 8 falling marks and 8 foam puffs, wisps over a minute, two
  passes of a cycle drawn unlike, nothing under reduced motion, nothing when the view misses the
  falls, the fall from the lip to the foam gathering speed.
- `src/scenery/waterfall/daylight.test.ts`: the sky and light wiring, the sun's centre and the
  moon's disc in open sky in every phase (and the moon along its arc), the stars in open sky, the
  washes' outline clear of the plate's lower edge, `waterfall` in both plate keys.
- `tests/e2e/sceneries.spec.ts` › the waterfall has its own daylight: night darker and bluer than
  noon, sky plates stored under `waterfall|` and taken from the cache on a second load.
- `src/scenery/flora.test.ts` (ADR 0250): the offer rule (`growsIn`, `floraLookup`); every species
  has a range and a scenery, and a slot in every scenery that offers it; `also`/`except` ids exist;
  the fixtures grow everywhere; the Japanese garden's 25 and the waterfall's 17 (pins); released
  sceneries (both): 10–30 species, ≥ 2 per tier, ≥ 2 per slot habitat, ≥ 6
  exclusive; the lotus on the garden's two large water slots.
- `src/scenery/waterfall/fauna.test.ts`, `src/fauna/waterfall.test.ts`, `tests/e2e/fauna-waterfall.spec.ts`:
  the waterfall's table, targets and perspective (docs/systems/fauna.md › Tests).
- `src/scenery/registry.test.ts`: ids, the registry (both offered without a flag, the default
  first) and its fallback, self-consistency, the sound profiles, the Japanese garden's focus, path
  and ambience numbers, `PAINT_ROOTS`.
- `src/core/migration-v4.test.ts` › a real v3 export (S17): a file made with the last v3 build's
  Export button (`src/core/fixtures/garden-v3-export.json`) imports into the Japanese garden with
  every plant, pressed flower, session, log entry, schedule, tip and sound level intact, and
  exports again as v4 unchanged.
- `tests/e2e/garden-import.spec.ts` (S17): the same file through Garden data lands in the Japanese
  garden, which shows its plants while the waterfall shows none; a v4 export with plants in both
  gardens round-trips and each garden shows its own again.
- `tests/e2e/gardens.spec.ts` › released (S17): without `?dev` the Gardens section offers all four, a
  new garden opens on the Japanese garden, a choice is saved and comes back on reload. The rest of
  the spec: listing, switching, planting in the waterfall through the real flow, keyboard, phone,
  each garden's flora, the herbarium.
- `tests/e2e/sceneries.spec.ts`: all four offered without a flag, switching with a cross-fade and back
  to the same pixels, the paint cache on a second switch, each garden's own plants, a session
  counting in another garden, the cut under reduced motion, the waterfall's daylight.
- `src/scene/geometry.test.ts`: the eave matches the engawa's frame; no streams, no falls, one
  lantern; `pavilionOf`.
- `src/scene/scene-cache.test.ts`, `src/ambience/plate-cache.test.ts`: keys carry the scenery.
- `src/ambience/lighting.test.ts`: the reserve follows `lights`; none without lights.
- Pixel identity: the recording-canvas hash pins (`paint-slices.test.ts`, `parts.test.ts`) and the
  `scene-cache`, `plates-cache`, `daylight`, `ambience`, `scene`, `camera` and `wayfinding` e2e specs.
