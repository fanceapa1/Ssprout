# Plant system

`src/plants/` (non-species files) — how species become living plants in the garden: cached
sprites, live growth, sway, the bloom, the wither, the watering moment, pond reflections, the
placement highlight, and the shared `renderPlantView` used by the widget and the planting sheet
(with `prewarmPlantView`/`drawPlantView` for previews painted ahead in a worker).
Species themselves (`species/*.ts`, `lib/*`) only paint; see `types.ts` and ARCHITECTURE › Species.
**Adding a species**: follow [species-recipe.md](species-recipe.md); it only adds files (ADR 0251).

Look at it: studio sections **Plants · watering**, **· wither**, **· growth timelapse**,
**· reflections & placement**, and **Close view · a plant** (`close-view-plants`, ADR 0187)
(`npm run shots -- --studio plants-watering --t 1.6`).

| File | What |
|---|---|
| `sprites.ts` | growth quantisation (24 steps), stage pairs, resolution buckets, sprite keys, `SpriteLru` (byte budget), `createSpriteCache` (priority queue → workers / idle callbacks, the idle lane across caches, `whenReady`) |
| `paint-sprite.ts` | `paintSprite` and its bounds: all that decides a sprite's pixels besides its species (ADR 0433) |
| `sprite-worker.ts` | module worker: answers from the sprite store, else paints into `OffscreenCanvas` (`sprite-painting.ts`, loaded then); transfers `ImageBitmap`s (ADRs 0111, 0433) |
| `sprite-store.ts`, `sprite-version.ts` | sprites kept between visits; each species' version, at build time (ADR 0433) |
| `roomy-canvas.ts` | the worker's work canvases keep their memory (ADR 0433) |
| `picture.ts` | `showPicture`, `keepPicture`: a still picture on a page canvas that outlives a lost GPU |
| `draw.ts` | posed drawing: sway skew, tree bend (seamless slices), lift/droop scale, scratch buffers, exact cross-fade + morph |
| `system.ts` | `createPlantSystem` — the renderer `System` |
| `watering.ts` | the jōro: pure timeline + can pose + droplets, painted/cached can, droplet atlas, damp soil |
| `wither.ts` | wither timeline, ochre pixel pass, `drawWithering` |
| `reflection.ts` | shoreline axis maths, cached reflection images, wavering draw |
| `highlight.ts` | placement dabs and their breathing; the `PlacementSource` shape |
| `shadow.ts` | the cast-shadow blot (`shadowBlot`), `shadowBox`, `drawPlantShadow` (ADR 0146) |
| `bounds.ts` | `plantWorldBounds` / `plantWorldEdges` — world box of a placed plant |
| `hit-test.ts` | painted-pixel hit-testing: per-bitmap alpha masks (`MASK_CELLS`, `HIT_ALPHA`) (ADR 0166) |
| `notes.ts` | `speciesNote(id, sceneryId?)`, `pickNote`, `SPECIES_NOTES` — the plant card's note per species, globbed from `notes/<id>.ts` (`{ note, in? }`); main thread only (ADRs 0167, 0251) |
| `view.ts` | `renderPlantView` (widget, previews, studio; returns `false` for an unknown species or no 2D context), `drawPlantView` / `prewarmPlantView` / `plantViewMeasure` / `whenPlantViewsReady` (ADR 0221), `plantLayout`, `frameInk`, `keepInside` (ADR 0445), `seedBedAlpha`, `setPlantViewSpecies`, `setPlantViewCacheOptions`, `plantViewStats` |
| `wind-adapter.ts` | the garden wind for sway: `src/ambience/wind.ts`'s `wind`/`windBoost` (picked up by glob; a local `createFallbackWind` stays as a stand-in if that module is absent) |
| `debug.ts` | `window.sprout.plants` (?dev) |
| `plants.studio.ts` | studio sections |
| `close-view.studio.ts` | studio: a plant over the hill line, overview sprite vs close sprite (ADR 0187) |
| `registry.ts` | auto-discovery of `species/<id>.ts` (file name = id): `getSpecies`, `allSpecies`, `speciesByTier`, `buildRegistry` |
| `types.ts` | `SpeciesDef`, `Tier`, `Habitat`, `SizeClass`, `TIERS`, `HABITATS`, `SIZE_CLASSES`, `nativeLang(def)`, `speciesWords(def, sceneryId?)` (ADR 0385) |
| `biomes.ts` | the flora vocabulary: `REALMS`, `BIOMES`, `CLIMATES` (one line per tag), `Range`, `EVERYWHERE` (ADR 0250) |
| `flora.ts` | `SceneryBiome`, `growsIn`, `floraOf`, `floraLookup`: which species a scenery offers (ADR 0250) |
| `species.studio.ts` | one studio section per registered species (`GROWTH_STAGES` + grow loop) |
| `flora.studio.ts` | `flora/<scenery>`: each garden's species by tier at full bloom, one world scale (ADR 0251) |
| `test-canvas.ts` | test-only fake canvases (`FakeCanvas`, `fakeContext`, `installFakeOffscreenCanvas`) |
| `lib/` | shared species painting: `small-*` (tier 1–2 plants), `shrub-*` (tier 3), `tree-*` (tier 4); `suites.ts` (test-only: `smallSuite`, `shrubSuite`, `treeSuite`) |
| `species/<id>.test.ts` | each species calls its family suite (ADR 0251) |
| `view-prewarm.test.ts` | the view cache's worker, prewarm and deferred draws, the idle lane (ADRs 0220, 0221) |

## Wiring (`src/main.ts`)
```ts
setPlantViewSpecies(getSpecies);               // the view also knows ?fixtures species
const plants = createPlantSystem({ getSpecies, daylight }); // the shared daylight (shadows, rims)
void renderer.add(plants);
…
plants.connectPlacement(ui.placement);         // in-canvas placement highlight
if (speedClock) installPlantsDebug(plants);    // window.sprout.plants
```

## Pipeline
```
store (plants, session) ──sync──▶ records ──requests──▶ sprite cache ──▶ workers (OffscreenCanvas)
                                     │                       │                 │ ImageBitmap
                                     ▼                       ◀─────────────────┘
       update(f): growth target, eased growth, fades, watering/wither clocks, look-ahead requests
       draw('waterSurface'): reflections (pond clip)   draw('entities'): placement dabs
       entities(f): finished · growing · withering · ghost  (depth = slot y)
       draw('air'): the can + droplets
```
- **Records** are re-synced whenever `store.get().plants`, `.session` or `.waiting` change: one per
  finished plant (`presence` fade, `appear` fade, `bloom`), one growing plant **per session in
  progress** (the active one and the waiting ones, ADR 0155), a list of withering seedlings. A store
  listener sees the *action*: `session/cancel` withers the seedling of the session that ended (any
  of them), `session/complete` hands that growing plant's displayed growth to the finished record
  (bloom), anything else (reset, import, switch) just re-syncs.
- **Waiting seedlings stand calm** (ADR 0155): their session is paused, so their growth holds; they
  get no session wind boost and sway at `CALM_SWAY` (0.6) of a plant at rest. Only the active
  seedling asks for the growth steps ahead. Every in-progress session's displaced plant stays aside.
- **Growth**: `sessionTimeline(session, f.now).growth` (what `controller.status().timeline.growth`
  returns). The displayed growth eases toward it (τ = 0.6 s) so a dev jump or a reload grows the
  plant in; frames with `dt = 0` (freeze, `renderOnce`) snap, so screenshots are exact.
- **Never paint in a frame**: drawables only `drawImage` cached sprites. A missing sprite is
  requested and the nearest cached one is drawn instead (another resolution, or a lower step).

## Sprites (ADRs 0110–0112)
- Key: `speciesId | seed | step | w×h`. `w×h = species.size × plantScale(slot) × resolution` (the
  garden plant scale 1.25 is painted in, never upscaled — ADR 0148), where
  `resolution = resolutionBucket(viewport.pixelScale)` — quarter-octave buckets (≈19 %), capped at
  6 px per world unit (`MAX_SPRITE_RES`), and no side longer than 2048 px (`MAX_SPRITE_SIDE`,
  aspect kept). A resize inside the bucket reuses everything; a significant one queues re-renders
  (priority `rescale`) while the old resolution keeps drawing scaled.
- **The camera** (ADR 0165): plants overlapping the camera's detail view (+12 %) use
  `resolutionBucket(detailView.pixelScale)`, every other plant the overview's. The detail view is a
  glide's destination, so close sprites paint in the workers while the camera travels. On a new
  detail view everything is asked for again in the order below, then sharp renders queued for the old one are dropped (`cache.dropQueued`); once the camera
  rests, high-resolution sprites of plants out of view are evicted (`cache.evictWhere`). Culling
  and `toDevice` use the camera's view. Details: docs/systems/camera.md.
- **Ink** (ADR 0207): `paintSprite` also measures each sprite's ink (`bounds.ink`, `inkRect`: every
  pixel with alpha > 0, padded by `INK_PAD` 2 px, in sprite px). Finished plants, single-step
  seedlings and rim masks blit only that part (`inkCrop` → `drawPlant(…, crop)`), in the same place
  and through the same bend slices (slices that miss it are skipped): about half the fill of the
  whole box. A cross-fade buffer is drawn whole.
- The plant view composes only the part of a framed picture that can show (`visiblePart`, ADR 0427): a
  seed framed by growth is a picture up to 8× the view (4320×3312), nearly all of it bare or outside. A
  wilting plant's picture is composed once and its dried twin made once.
- Growth is quantised to **24 steps** (`GROWTH_STEPS`). Finished plants use only step 24. The
  growing plant draws the two steps around its growth, **cross-faded exactly** (`lighter` into a
  scratch buffer = per-pixel lerp, no double darkening) and **morphed**: the lower step is scaled
  toward the upper one's painted size (measured content bounds) and vice versa, so tips travel
  instead of dissolving. The next two steps are queued ahead (`next`, `ahead`), and the full plant (`ahead`).
- Priorities: `now` (growing plant's current steps, bloom) < `visible` (finished plants, waiting seedlings,
  ghost) < `next` < `rescale` < `ahead` < `idle` (the plant view's prewarms). Duplicate requests merge
  (priority raised, and a raised held job is dispatched at once; `request(…, exact)` lowers it too).
- **The order while the view is close** (ADR 0443): the growing plant, sharp; the plants in the view the camera
  goes to, at the overview's size, so each stands there soon; the same ones sharp (`rescale`); then the rest
  (`ahead`). `askInTurn` sets it on every request and in every draw, so a plant that leaves the view loses its
  turn. At the start plants are asked for from the growing plant outward, and drawing begins at once
  (`SystemContext.drawable`): each shows as its sprite lands.
- The growing plant's next two steps are marked as used each frame. Otherwise a view whose sprites fill the
  budget evicted them, asked again and painted them for ever.
- **The idle lane** (ADR 0221): every live cache is in a module-level set. A cache holds its `idle`
  jobs while another cache has work below `idle` queued or in flight, and wakes the others when
  it goes quiet or is disposed. So prewarmed previews wait for the garden's sprites.
- **Readiness**: `cache.whenReady(spec)` resolves true when the sprite lands, false when it fails,
  is dropped (`dropQueued`, `clear`, `dispose`) or was never requested; `cache.pending(spec)`.
- **Workers**: 4 from 6 cores on, else `min(2, cores − 1)` module workers (`lazyWorkers` spawns them on the first queued
  sprite instead of at creation: the plant view's cache) paint with the same `paintSprite` and transfer
  `ImageBitmap`s. A species a worker doesn't know (runtime-injected) or a failure is retried on
  the main thread; a dead worker's jobs are requeued. Without Worker/OffscreenCanvas the queue is
  drained one sprite per `requestIdleCallback` (≥ 1, more if the idle period allows).
- **LRU**: 96 MB default budget (`budgetBytes`), `w × h × 4` bytes per sprite. Entries used in the
  current frame epoch are never evicted (the budget may overshoot instead); evicted bitmaps are
  `close()`d. 50 finished plants at desktop DPR 2 ≈ 15–25 MB.
- **The sprite store** (ADR 0433): a production build's workers look for a sprite in the IndexedDB `studysprout-sprites`
  before they paint it, and write what they painted as a PNG with its bounds. An entry counts only at its species' present
  version and for this browser. Over 40 MB other versions go first, then growth steps, then finished plants, the longest
  unused first. `cache.stats()` has `fromStore` (read instead of painted) and `stored` (written). Off with
  `?nopaintcache`, on the dev server and in unit tests.
- `init` (every resize) requests everything visible and waits for the queue (≤ 8 s), so
  `sprout.ready()` / `freeze()` screenshots show complete plants.

## Motion
- **Sway** (ADR 0113): `wind(t, x, y, boost)` → a horizontal skew about the base.
  Lean at the top = `amp × (sway + 0.18·gust·flutter)`; `amp` small 0.06 · medium 0.045 ·
  large 0.03 · tree 0.016 (fraction of height). Medium and large plants and trees **bend** (`bend`
1.25 / 1.6 / 2.4:
  displacement ∝ heightᵇ) drawn as 6 slices with piecewise-linear skews that meet at every seam and
  clip bands snapped to device rows — the trunk stays, the crown moves, no seams. `boost` is
  `windBoost(phase)` (focus 1, break 0.5), so plants sway a touch more during sessions.
  Reduced motion: no sway, no reflection waver.
- **Displaced plant** (swap): fades out over 1.6 s at session start, back in over 2.4 s on cancel;
  on completion it is pressed (removed from state) while invisible.
- **Appear**: plants added while running (dev `addPlants`, import) fade in over 0.9 s once painted.
- **Bloom**: on completion the finished record continues from the displayed growth to 1 over
  2.6 s with the breath easing (no overshoot), in one morphing cross-fade from the last painted stage to the full
  plant. The full plant is asked for from the session's first frame, at the overview's size (`ahead`), so it is there when the
  session is done, also after a hidden page or a laptop asleep. Where it is not painted yet, the plant stands as it was
  until it is; the stages between are never painted for a bloom (ADR 0455). With nothing growing, sprites are asked for
  from the newest plant outward, which is the one *Done* tells of after a reload.
- **Wither** (ADR 0115): cancel captures the seedling's current image and over 3 s blends it to a
  dried-ochre twin (`witherPixels`), droops it sideways (bend 2) and squashes it toward the base,
  dissolves it from the top (`destination-out` gradient) and fades it out; then it is dropped.

## Light and shadow (ADR 0146)
Each plant is drawn in the garden's daylight (the shared `DaylightSource`, docs/systems/daylight.md),
lit from the viewed scenery's sun side (`SystemContext.scenery.sky.layout.sunSide`, ADR 0284):
1. its **cast shadow** (`shadow.ts`): one pre-painted watercolour blot stretched from the base away
   from the sun — long and sideways at sunrise and sunset (in the Japanese garden to the left, then
   to the right; at the waterfall to the left at both, its sun standing right), a pool
   centred under the plant at midday, a whisper at night; ≤ 1.3× the plant's visible height,
   about half its width thick, multiplied, `SHADOW_PLANT` 0.6; none for plants on open water;
2. the plant itself (pose, sway, fades as before). Its sprite's **body is laid twice** when it is
   painted (`layBodyTwice` in `paintSprite`, ADR 0187): a single pass of the transparent sprite let a
   third of the landscape through, so the hill line and the banks crossed plants seen close; doubled
   it reads as solid paint at every zoom, at no per-frame cost;
3. its **rim light** at sunrise/sunset: the sprite's sun-facing edge (the same sun side; `src/paint/rim.ts`, cached
   per sprite image, side and colour) drawn with `screen` in the same pose, `RIM_PLANT` 0.85; its
   width follows the sprite's resolution by √k (`RIM_REF_RES` 1.7 px per unit), so a close sprite
   keeps the rim it has at 1×.
   The growing plant uses the nearer growth step's sprite for the shadow extent and the rim. A species with `rimLight: false` (baikamo, under the water; ADR 0281) gets no rim.
   `sprout.plants.state().sun` reads the shadow's `dx`, the rim's side and its strength now.
Reflections are drawn over the mirrored sky the scene lays on the pond.

## One plant set apart
`setEmphasis(id | null)`: with a session's id, every other plant is drawn at `PALE` (0.38) with its shadow, rim light and
reflection, waiting seedlings too. It eases over `EMPHASIS_SECONDS` (1.2; a cut under reduced motion), and on a switch the
two plants trade places as smoothly. A finished plant keeps its session's id, so a bloom stays in full colour. It costs no
extra draws. When it is on: docs/systems/camera.md › The view during a session. `plants.state().emphasis` tells.

## Watering (ADR 0114)
`session:water` (the automatic waterings, in focus and in breaks, or the dev API) starts a
2.5 s animation at the growing plant of the session the event names (`sessionId`; the active one
by default — ADR 0153). `wateringTimeline(u)`: glide in 0–0.26 · tilt 0.2–0.37 · pour 0.29–0.74 · soil darkens
0.36–0.6 · leaves lift 0.42–0.62 (+4 % height, a small nudge) · straighten 0.68–0.84 · lift away
0.8–1. The **rig** is measured from the sprite's content bounds (plant top and width); the can's
body is `0.5 × visible height` (30–54 world units × `plantScale(slot)`, so it still reads on the far
bank), it comes from the right unless its path would cross the pavilion (`scene.pavilion.x`) or
leave the world, then from the left, and pours from above the plant on its own side.
- The **jōro**: copper drum with a domed shoulder, riveted hoops, a lifted highlight streak, a
  breath of verdigris, a brass filler cap, an arched bail handle and a long tapering spout ending
  in a brass rose — painted once per pixel-size bucket with the engine (`paintCan`, can units:
  body width 100).
- **Droplets**: 150 per watering, seeded; each leaves the rose at its emission time on a ballistic
  arc solved to land on the soil (72 %) or vanish into the foliage; elongated blue-grey dabs from
  a painted atlas (a quarter catching the light), never thinner than 1.6 device px. Soil landings
  splash (two micro-drops and a flattened crown).
- **Soil**: a painted damp-earth wash under the plant (not on `water` slots) that darkens with the
  pour and, in the garden, dries over 9 s after the can has gone (`gardenWetness`).
- The can and droplets draw on the `air` layer (never hidden behind a nearer plant); the damp soil
  and the lift are part of the plant's own drawable. Reduced motion: no can/droplets; soil + lift.

## Reflections (ADR 0116)
Plants on `shore`/`water` slots (or species with `reflect: true`) reflect when there is water
below them: `shoreAxis(pond, x, y, halfWidth)` is the base itself inside the pond, else the pond
edge straight below (checked across the foliage width) within 70 world units; front-bank plants
cast nothing (their reflection would fall on land). The reflection image (half resolution,
cached per sprite key) is the sprite flipped, blurred (`ctx.filter`, downscale fallback), tinted
toward celadon, fading with depth and broken by 4–6 ragged horizontal lift strokes. Each frame it
is drawn at 50 % in 7 wavering slices (amplitude grows away from the shore, ≤ 1.3 units) plus the
plant's sway, clipped to the pond polygon on `waterSurface`.

## Placement highlight (ADR 0117)
`connectPlacement(ui.placement)`: while placing, each compatible slot gets a pale sage-gold wash
dab breathing on a 4.2 s cycle (idle 0.2–0.34, focused 0.5–0.6, selected 0.62–0.74), drawn under
the plants; the focused (else selected) slot shows a **ghost** of the species at full growth at
34 % opacity. The DOM markers stay the source of truth for input; this is paint only.

## Plant view (ADR 0118)
`renderPlantView(canvas, { speciesId, seed, growth, watering, wilt?, framing? })`.
Frames what the plant paints, whole and in the middle, 7 % bare on every side (`frameInk`, ADR 0445): the
full-grown plant, at most 3× its box laid in the frame, measured on a small sprite of it — or, with
`framing: 'growth'`, what has grown so far, up to `MAX_GROWTH_ZOOM` (8×; the Sessions rows, ADR 0189).
`keepInside` brings a cross-fade that still reaches the edge back in. Below growth 0.2 a seed painted as a flat dab lies on a small
mound of soil that eases away by its first leaves (`seedBedAlpha`, `SEED_BED_START` 0.06 →
`SEED_BED_END` 0.2; not for water plants) — a soft ground wash, the morphing cross-fade between
the two nearest of 24 steps (lower step painted synchronously on first use, upper step queued and
faded in once ready), damp soil + the can + droplets for `watering` (the rig is
kept inside the canvas with `fitRigToCanvas`, and the can fades by its share inside the frame,
`canVisibility`, so no sliver of it shows at the edge while it glides in or out), and the wither
for `wilt`. Its cache is a separate
24 MB `SpriteCache` with one worker, spawned on the first queued sprite (ADR 0220): queued steps
paint off the main thread, and the fallback (no workers, a species the worker does not know) is
one sprite per idle callback. `setPlantViewSpecies(fn)` adds species the registry lacks.

**Prewarm and deferred draws** (ADR 0221), for callers that must not paint on the main thread
(the planting sheet, task P2):
- `plantViewMeasure(size, opts)`: the sprite the frame is measured on, the first one asked for.
- `prewarmPlantView(size, opts)` queues it at `PRIORITY.idle` (held while the garden paints) and, once it
  lands, those the frame draws (lower step, plus the upper one between steps). Resolves true when a draw will not
  paint; false for an unknown species or a failed render. `size` is a canvas or `{ width, height }`.
- `drawPlantView(canvas, opts)` draws like `renderPlantView` from cached sprites (a nearby lower
  step stands in as usual). If the lower step is missing it is queued at `now` (raising a prewarm),
  the canvas is left untouched, and it returns `{ state: 'pending', ready }`; draw again when `ready`
  resolves. `{ state: 'unknown' }` is `renderPlantView`'s false.
- `renderPlantView` is unchanged: it paints a missing lower step now, even one a prewarm queued.
- `whenPlantViewsReady()`: no view sprite queued or in flight. `plantViewStats()`: cache stats
  plus `syncPaints` (sprites `renderPlantView` painted on the main thread).
  `setPlantViewCacheOptions(o | null)` replaces the cache (fake workers in tests, `createWorker: null`).
- A worker-painted view matches the main-thread one: maximum difference 0 in headless Chromium
  (`sprout.plants.view.parity`, e2e).

## Bounds, hit-test & notes
`plantWorldBounds(def, slot)` — `species.size × plantScale(slot)` (= slot scale × 1.25), anchored on the slot point; the exact
rect sprites are drawn into; `system.plantBounds(plantId)` returns it for finished plants and the
seedlings. `system.hitTest(world, tolerance)` (ADR 0166, `hit-test.ts`) returns the front-most
plant whose **painted pixels** are at a world point (finished plants and every seedling), using a
coarse alpha mask per sprite bitmap (≤ 96 cells, alpha ≥ 28); the hover label and the plant card
use it. Each species has `notes/<id>.ts`, a two-to-three-sentence note on its place in Japanese
gardens and culture, shown on the plant card (ADR 0167). A species shared between gardens may add
`in: { <sceneryId>: '…' }`; `speciesNote(id, sceneryId?)` returns that garden's note, else the
species note (ADR 0251). `notes.ts` globs the files on the main thread only: the sprite worker never
imports it. `notes.test.ts`: every species has a note and no note lacks a species (no count pin),
the style rules (2–3 sentences, ≤ 330 characters, no loud words) for every text, known scenery ids.
The plant card asks for the note of the plant's own garden (`speciesNote(id, plant.sceneryId)`).

**A garden's words (ADR 0385).** A species shared between gardens may also give one garden its own
native name and line in `species/<id>.ts`: `in: { coast: { nativeName: 'Ampeli', nativeLang:
'el-Latn', description: 'Grapevine — …' } }`. `speciesWords(def, sceneryId?)` (`types.ts`) returns
`{ nativeName, nativeLang, description }`, each the garden's where it gives one, else the species'
own; the language goes with the name it came from. The plant card, Your plant and the herbarium
ask with the plant's, session's or pressed flower's garden, the planting sheet with the garden on
view; the studio asks with none. The five species the oasis and the coast share carry the oasis's
words as their own and the coast's under `in.coast` (devlog 227). `words.test.ts` checks every
entry: a garden that offers the species, a native name with its language, a line under 80
characters led by the name.

## Flora (ADR 0250)
Every species has a `range`: the realms, biomes and climates where it grows wild, and
`cultivatedIn`, the realms whose gardens plant it. A scenery's `flora` profile picks the species
whose range matches its realm, one of its biomes and its climate; a cultivated scenery (the
Japanese garden) also takes what is planted in its realm. `also` and `except` on the profile cover
what biology alone cannot say. Tag a species with where it really grows, in the form its sprite
shows (a bred or trained form is cultivated only). The 25 garden species:

| Species | Realms | Biomes | Climates | Why |
|---|---|---|---|---|
| anemone | east-asia | temperate-forest, grassland | warm | Chinese; naturalised near houses in Japan |
| azalea | japan | montane-stream | warm | wild satsuki on river rocks of the warm south-west |
| balloon-flower | japan, east-asia | grassland | warm, cool | sunny grassland |
| black-pine | japan, east-asia | coast | warm | coastal |
| camellia | japan, east-asia | temperate-forest, coast | warm | yabu-tsubaki of warm forest and sea cliffs |
| chrysanthemum | — | — | — | a cultigen |
| cosmos | neotropics | grassland | tropical-montane | Mexican highlands |
| dandelion | europe | grassland | oceanic, cool | the European kind, introduced in Japan |
| forget-me-not | europe | wetland, montane-stream | oceanic, cool | an invasive escape on Japanese rivers |
| ginkgo | east-asia | temperate-forest | warm | relict Chinese forests; planted at temples |
| hydrangea | japan | coast | warm | bred from the coastal gaku-ajisai |
| japanese-iris | japan, east-asia | wetland | warm, cool | bred from nohanashōbu of wet meadows |
| japanese-maple | japan, east-asia | temperate-forest, montane-stream | warm, cool | mountain woods and gorges |
| lotus | japan, east-asia | wetland | warm | still ponds and marshes |
| maidenhair-fern | japan, east-asia | temperate-forest, montane-stream, wet-cliff | cool | spray and wet rock |
| plum-blossom | east-asia | temperate-forest | warm | Chinese, long planted |
| spider-lily | east-asia, japan | wetland | warm | on paddy banks since antiquity |
| susuki-grass | japan, east-asia | grassland, temperate-forest, coast | warm, cool | sunny banks, clearings, cliff tops |
| tree-peony | east-asia | temperate-forest | cool | bred from wild Chinese mountain peonies |
| violet | japan, east-asia | grassland, temperate-forest | warm, cool | roadsides, mountain woods and rocks |
| water-lily | japan, east-asia | wetland | warm, cool | hitsujigusa of ponds and moats |
| weeping-cherry | — | — | — | the weeping form is only planted |
| white-clover | europe | grassland | oceanic, cool | introduced in Japan |
| wild-strawberry | japan | temperate-forest, alpine | cool, alpine | mountain meadows and forest paths |
| wisteria | japan | temperate-forest | warm, cool | wild on valley edges (the waterfall excepts the trellised sprite) |

Every one is also `cultivatedIn: ['japan']`. `nativeLang` (BCP 47, default `ja-Latn`) gives the
native name's language to the planting sheet, the herbarium, the plant card and the plant view
(through `speciesWords`, which takes a garden's own name and language first, ADR 0385).
The dev fixtures (`fx-*`) and the placeholder sprout have the `EVERYWHERE` range. Where each
scenery stands: docs/systems/scenery.md › Flora.

## Sites (ADR 0383)
A habitat can cover places that grow very different plants: the coast's `rock` is its terrace walls,
the bastion's ledge and splash rocks in the sea, and its `shore` is beach sand where the oasis's is a
spring's margin. A slot may carry a `site` (`wall`, `ledge`, `sea-rock`, `beach`) and a species
`sites`; a slot with a site takes only species that list it (`fitsSite`, read by `isCompatible`, so
placement, `session/start` and `addPlants` all follow it). The planting sheet's habitat line names a
habitat only where some slot of it allows the species' sites, and when the species takes only some
of that habitat's sites it names those instead (`placesPhrase`, `SITE_WORDS`: "on the splash rocks",
ADR 0386); the placement markers and prompt name a slot by its site (`slotPlace`). Only the coast sets sites; on the other
gardens' slots `sites` is never read. The coast's species and their sites:

| Species | wall | ledge | sea-rock | beach |
|---|---|---|---|---|
| caper | yes | yes | yes | (not shore) |
| cyclamen, ice plant, southern maidenhair | yes | | | |
| rock samphire | | yes | yes | yes |
| sea lavender | | | yes | |
| rock rose, Jerusalem sage | | yes | | |
| sea holly, sea daffodil, oleander | | | | yes |

The tree spurge keeps `back` only: the bastion is the one ledge and is `medium`.

## How species integrate
Drop `species/<id>.ts` (with its `range`), its `species/<id>.test.ts` and `notes/<id>.ts` (see
[species-recipe.md](species-recipe.md) and ARCHITECTURE › Species). The system relies only on: `size`/`anchor`
(box and base), `sizeClass` (sway), `habitats`/`reflect` (reflections) and `draw(p, rng, { w, h,
growth })` being **deterministic for (seed, growth, w, h)** and painting inside its box (anything
outside is clipped). `draw` must not touch `document`/`window` (it runs in workers). It is called
at growths `k / 24` only. Keep each call under ~100 ms at 600 px.

## Budgets
- Species: all 25 registered species (the 12 shrubs/trees and 13 tier 1–2 plants) paint in
  the worker, deterministically, without touching the box's sides or top, in 4–127 ms at 1.6×.
- Frame: < 2 ms for the plant system (update + all draws). Measured: 0.54 ms avg / 1.8 ms max in
  headless Chromium on the painted scene with 31 plants + 1 growing (e2e); the unit benchmark with 50 plants + 1
  growing (CPU side) passes the same bound. That is command recording: with a CPU rasteriser the
  plants' fill at a resting 2.6× view (desktop DPR 2, 30 plants) costs ~5–9 ms of raster, ~17 before
  the ink crop (devlog 28).
- Painting: off the main thread with workers; the main-thread fallback paints one sprite per
  idle period (a single sprite can still exceed 8 ms there).
- Memory: 96 MB garden + 24 MB view LRU (prewarmed previews included); reflections ≤ 48 cached
  images at half resolution.
- Workers: the garden's (4 from 6 cores on, else `min(2, cores − 1)`) plus the view's one, spawned on its first queued sprite.

## Debug API (`?dev`, `window.sprout.plants`)
`sprout.plantsReady()` resolves once the system has picked up the latest store change (even one made
just before, with no frame in between), every sprite the garden needs is painted and the plants that
just appeared have faded in (ADR 0149), without snapping
growth or blooms; use it before a screenshot (`sprout.addPlants(25); await sprout.plantsReady()`).
`window.sprout.plants`:
`state()` (ready, resolution, finished [id, slot, alpha, shown, drawn, blooming], growing (the active
seedling) [growth, shown, lo, hi, weight, drawn], seedlings (every session in progress: id, slot,
growth, shown, active, calm, drawn), withering, watering [progress, wet, active, sessionId], displaced, reflections,
highlight, cache stats), `settle()` (snap growth/fades, paint what is needed, resolve when idle),
`whenIdle()`, `view.stats()` / `view.whenReady()` (the plant view's cache, `syncPaints`),
`view.parity({ speciesId, seed, growth, width, height })` (one view painted on the main thread and
through the worker, pixels compared; resets the view cache), `bounds(id)`, `boundsFor(speciesId, slotId)`, `toDevice(rect)`,
`hitTest(world, tolerance?)`, `perf()`,
`resetPerf()`, `ambienceWind()`.

## Tests
Unit: `sprites.test.ts` (quantisation, stage pairs, cross-fade weights, buckets, keys, content
bounds, LRU budget/epoch/best, scheduling, workers incl. fallback and death), `draw.test.ts`,
`watering.test.ts`, `wither.test.ts`, `reflection.test.ts`, `system.test.ts` (drawables, sizing,
growth + look-ahead, easing, displacement, wither, watering, bloom, bounds, reflections,
highlight, 50-plant budget, plantsReady waits for the store change, sprites and fade-in, "finished plants sway with the wind, and hold still under reduced
motion", the shadow and rim follow the viewed scenery's sun side), `shadow.test.ts` (cast shadow length, side, pool, a right-hand sun), `view.test.ts`, `hit-test.test.ts`,
`notes.test.ts`, `species/<id>.test.ts` (each species' family suite from `lib/suites.ts`: 115 tests,
726,075 assertions, as many as the family files they replaced), `registry.test.ts` (discovery, well-formed species, tiers, id/file
match), `src/scenery/flora.test.ts` (each scenery's flora, every offered species has a slot there; the lotus's two
garden slots), `view-prewarm.test.ts` (whenReady, lazy workers, the idle lane, prewarm =
draw specs, pending → drawn, growth-framing follow-up, main-thread fallback, the real worker module
painting the same strokes as the main thread). E2E: `tests/e2e/plants.spec.ts` (watering, wither, bloom + reload,
reflection, placement highlight, bounds + budget; the growth test runs in a reduced-motion block
with the light pinned to noon; `plants · view previews` compares worker and main-thread pixels).
