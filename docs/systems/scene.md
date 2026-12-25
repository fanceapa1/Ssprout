# Scene

`src/scene/` — the fixed garden landscape (SPEC §1): its shared geometry and planting slots, the
watercolour painting of it (made only with the paint engine), the foreground boulders and tufts
that plants can stand behind, the living water surface, the paper layer and the `?dev&slots`
overlay.

Look at it: studio → **Scene · painted garden** (`npm run shots -- --studio scene`, or
`npm run shots -- --entry scene/full`), and the app itself (`npm run shots`,
`npm run shots -- --query slots` for the overlay).

## Files
| File | What |
|---|---|
| `geometry.ts` | `SceneGeometry` contract types (ADR 0241) and `gardenScene`, the Japanese garden's: `POND`, `ROCKS`, `PATH`, `PAVILION` (→ `structure` + the `lantern` light), `EAVE`, `WATERLINE`, sky band; `pavilionOf(scene)` |
| `slots.ts` | `GARDEN_SLOTS` (52), `perspectiveScale(y)`, `PLANT_SIZES` (canonical plant sizes), `GARDEN_PLANT_SCALE` / `plantScale(slot)` |
| `layout.ts` | painting-only composition: trees, shrubs, tufts, foreground tufts, hill ridges (not a contract) |
| `paint-land.ts` | sky, paper margins (`marginField`, `MARGIN`); `paintStones`, the waterfall's stepping stones |
| `paint-hills.ts` | the garden's borrowed scenery: three ridges, mist, the wood behind the meadow and a temple roof (› Borrowed scenery) |
| `ground-forms.ts` | the garden's ground as data and functions: `MOUNDS`, the light field `lightAt`, `calmAt` (quiet round the slots), `bareAt` (the worn path), `stepStones` (› Ground) |
| `paint-garden-ground.ts` | the garden's moss banks, moss close up, sprigs, path, stepping stones and tufts, all from that field (AJ5) |
| `paint-ground.ts` | the waterfall's meadow close up: wet-in-wet patches with back-runs and granulation, sparse grass strokes, from a world-anchored cell grid (ADR 0186); `paintedRect` |
| `paint-pond.ts` | the water: body, static reflections, water detail (shadow under the bank, bed stones, wind ripples); `waterEdge` (the hand-cut waterline), `EDGE_STONES`, `PEBBLE_BEACH`; `rockOutline` |
| `paint-shore-garden.ts` | the shore: pond reserve, moss bank and its overhanging lip, edge stones, sedge, the pebble beach |
| `paint-trees.ts` | trees (leaf sprays, limbs, turned trunks, roots on a mossy rise) and clipped shrubs (AJ1, see *Trees*) |
| `paint-pavilion.ts` | the engawa: bark roof, eave and beam, posts, plaster wall, shoji, deck, shoe stone, tea tray, lantern (› The engawa); `pavilionFrame`, `pavilionSolids`, `shojiPanes` |
| `pavilion-kit.ts` | the engawa painter's shape and layer helpers (a copy: importing the coast's kit would load that garden's chunk on every page) |
| `sprites.ts` | the `Sprite` and `RockSprites` types, foreground tufts |
| `boulder-forms.ts` | the eleven boulders' forms as data (planes, splits, beds, moss, wet foot) and `cutBoulder`, which cuts them inside `rockOutline` (› Boulders) |
| `paint-boulder.ts` | `paintBoulder`: one boulder's sprite, from its cut (AJ4) |
| `background.ts` | `SceneArt` (with its `scenery` and `steps`), `GARDEN_ART` and its `gardenSteps`, `backgroundSteps` (= `art.steps`), `paintJob` generator (one part of a step per `next()`), `paintSceneSync`, cooperative `paintScene`, `StepTiming`; the paint cache's `SCENE_CACHE` kinds, `paintingKey`, `spritesKey`, the sprite atlas (`spriteAtlasLayout`, `packSprites`, `unpackSprites`) and `canvasOf` (ADR 0228) |
| `paint-record.ts` | test-only recording canvas: hashes every canvas call with its arguments (fractions to 7 significant digits by default, exact on request) and counts the work between pauses (ADR 0226, docs/TESTING.md) |
| `water.ts` | `createWaterSurface`: shimmer bands, ripple rings, glints following the sun (per frame); `strength` (the scenery's `pondSurface`, ADR 0302) scales them, 0 turns them off |
| `paint-sky.ts` | the four painted daylight skies and their mirrored water plates (ADR 0145); `GARDEN_SKY`, the Japanese garden's `ScenerySky` |
| `sky-light.ts` | `createSkyLight`: phase plates blended, sun and moon punched out; sky + water composites |
| `run-on.ts` | what a tall phone sees past the world’s top and bottom (ADR 0432): `drawRunOn` (the painting’s last rows bleed out into paper), `laidDown` (where a painting is laid, on whole device rows), `pastSides` (the mirror image beside a pulled view), `drawSkyOn` (the sky’s top dissolves into a wash of its own), `spreadOf` / `drawSpread` (an edge row spread further and further: the light), `runOnFade`, `pastWorld`, `onPixelRows` |
| `daylight.studio.ts` | studio section `daylight`: each phase and blend over the garden, each plate, the moon |
| `overlay.ts` | `drawSlotOverlay` (dev) |
| `system.ts` | `createSceneSystem` (background + entities + water + overlay; paintings looked up in the paint cache first, ADR 0228; `prepaint` of a garden not on view, ADR 0339), `createPaperSystem`, `paintViewFor`, `canReuse`, `CUT_FADE` |
| `debug.ts` | `?dev` hooks: `sprout.slots()`, `sprout.sceneStats()`, `sprout.scenePainted()`, `sprout.skyStats()`, `sprout.sceneDetail()` |
| `scene.studio.ts` | studio section `scene` |
| `close-view.studio.ts` | studio section `close-view`: overview vs detail for the meadow, the margin and a trunk; the world's bottom as a tall phone shows it |
| `camera-detail.studio.ts` | studio section `camera-detail`: what a close view's detail adds to the sky (moon, stars) and the light plate (a shrub's sunset shadow), overview vs detail at 3× (ADR 0163) |

## Composition map (world 1600 × 1000)
```
y    0 ┌──────────────────────────────────────────────────────────────────────┐
       │  (paper sky, a barely-there cool wash at the top, warm haze low)      │
   60  │   big leaning tree ~(40–660, 60–480)           two slim trees   ┌────┤ roof/eave 160–250
       │   + slim tree behind (100–240)                  (1000–1240,    │engawa
  300  │ ~~~~~ far hills 300–420 (three ridges) ~~~~~~~~~ 100–450)       │ lantern (1352,300)
  400  │ ── far bank 400–470 · wood and mist (380–415) ──────────────────│posts
  452  │  shrub    rocks·rocks  ╭──── pond (460–1256 × 452–713) ──╮  rocks │1322,1484
       │  (146,470)            │ far edge ≈ y 455 (waterline 456) │ bay    │deck 578–612
  560  │ left bank             │      ripples · sky band          │ x≈1256 │engawa on the bank
       │ (0–480, 450–800)  big rock (506,654)        big rock (1060,722) │ (shadow, footings,
  713  │              ╰─────────── near edge ≈ y 711 ──────────╯   step stone) shrub (1548,694)
  760  │  near mound (lip ~750)  ▒ 6 stepping stones ▒  near mound (lip ~760)│
       │                         ▒ (780,744)…(804,968) ▒                   │
 1000  └────────── paper margins: edges dissolve, bottom corners most ─────┘
```
- **Focus**: the pond (renderer focus `(800, 560)`). Portrait phones show at least 600 world units
  (x ≈ 500–1100, ADR 0123): the pond, back boulders, the path and foliage edges of both tree
  groups framing the top.
- **Engawa on the bank** (ADR 0122): the pond's right end turns back in a soft bay at x ≈ 1256,
  short of the pavilion (x 1290+); the deck stands on dry bank with a crawl-space shadow, footing
  stones under the posts, a cast shadow and a kutsunugi-ishi, and nothing of it reflects. The
  lantern's light only reaches water within 70 units of its mirror image, so it has no reflection.
- **The engawa** (devlog 277): solid, not glazed. Each part starts with an opaque underlayer
  (`fillUnder`), then its tones run together in one wet layer and its lines in a second (`mixBatch`):
  two drying passes a part, since drying is what costs. Back to front: the shade on the grass and the
  dark under the deck; the wall (clay plaster in the eave's shadow, a dim gap, two koshi-shoji with a
  boarded foot); a low rail; the deck, its boards laid front to back with their end grain showing; the
  posts on their stones; rafter ends and the beam; the bark roof with its thick layered edge, moss and
  bound ridge; the shoe stone with a pair of geta; a tea tray; the lantern. The bay between the posts
  stays open to the garden.
  - `pavilionSolids` lists what stands against the sky; `paintSkyPlate` cuts it out of every phase's
    plate (the plate is multiplied over the painting, so it used to run down the wall), and
    `GARDEN_SKY_LAYOUT.stars.behind` keeps the night's stars off the roof and the wall.
  - `shojiPanes` is the screens' paper; `light.ts` lights the same panes at sunset and night.
- **Path**: six broad stepping stones (`PATH`, rx 92 → 45) winding gently from the bottom centre
  up to the water, bedded in a worn earth path that the moss creeps into (› Ground); painted after
  the paper margins (`stones` step) so the near ones stay crisp.
- **Depth**: far things are paler, cooler and smaller (`atmos(pigment, distance)` lightens and
  mixes toward a blue-grey haze); near banks are warmer; detail (ink, granulation) is spent on
  stones, trunks and the pavilion.
- **Value structure**: lightest = paper (sky, path, margins); darkest = small accents —
  boulder contact shadows, trunk shadow lines, the eave line.
- **Close up** (ADRs 0185, 0186): the camera rests at up to 3× for whole sessions, so the painting
  carries marks that resolve when you lean in, painted into the overview and the detail alike:
  - **Moss** (`paint-garden-ground.ts`, two steps after the banks): short dabs, then sprigs. Every mark
    comes from a world-anchored cell (`fork('m<i>,<j>')`), only cells near the painted rect are painted,
    and marks stay off the water, the path and the engawa.
  - **Trunks** (`paint-trees.ts`): a lit and a shaded flank, broken grain along the stem, a knot or
    two, moss creeping up the foot (*Trees* below).
  - **Paper margins** are one continuous field (`marginField`): a ramp from each sheet edge (sides
    200 units, deeper toward the bottom; top 77; bottom 166) whose front wanders with
    world-anchored noise, combined as a soft maximum and eased in — not nine nested straight bands,
    whose sides read as seams zoomed in.

## Borrowed scenery
`paint-hills.ts` (PV1, devlog 293), in the manner of *shakkei*: the garden's own trees frame the hills and mist hides
the ground between. Four wet layers, far to near:
- **Blue mountains** along `HILLS[0]`: one continuous field (`fieldInto`, shared with the banks), spurs as noise folds,
  the crest cut crisp a little above the line. The sun and the moon set behind that line: keep it.
- **Two wooded ridges**: a new middle one (`MIDDLE`) and `HILLS[1]`. Crowns in drifts of light, cedars on the skyline.
- **The wood** at the meadow's far edge, in groups (`woodAt`), with a temple roof half in it at x 776.
- **Mist** is lifted out of each layer from below in 22 thin steps, so no front shows. All of it stays paler than a plant.

**What the sky may tint** (`paintSkyPlate`): the plate is multiplied over the painting, so whatever stands before the
sky has to be left out of it. The hills below the ridge, the engawa and the bare trunks and thick limbs
(`trunksInFront`) are filled with paper; crowns keep the sky's glaze. The hour's tint on the hills starts at the ridge.

**No `clip()` for an edge that shows.** On an `OffscreenCanvas` the browser clips without antialiasing (measured in
Chromium: a slanted edge has 2 alpha levels, a fill has 48), so every clipped outline is a staircase close up. Paint
over the edge and cut the layer once with `cutTo` (`pavilion-kit.ts`), or fill the shape itself.

## Trees
`paint-trees.ts`, repainted in AJ1 (devlog 276) in the manner of *sukashi* pruning: thinned layers of
leaves with the branch line showing through. The layout (`TREES`: bases, stems, limbs, **pads**) is
unchanged, because the reflections (`foliageFor`), the cast shadows and the crown lights read it.
- **Form** is data first: `tiersOf` splits each pad into 3–8 tilted sprays inside its old extent (upper
  and left ones get more light); `woodOf` grows stems, limbs that leave their parent along its grain,
  one bough a pad with a twig to each of its sprays, and five roots. All from forks of the tree's own rng.
- **Order**: the mossy rise and the roots' shadow → about a third of the sprays, darker, behind the
  branches → all the wood → moss and fallen leaves over the roots → the other sprays in front.
- **A spray** is a dark heart in three uneven coats, then small leaves whose tone follows the light in
  noise drifts, laid dark to light, one path a tone. The big tree has maple leaves, the others plain ones.
- **Opaque, but wet**: sprays and wood dry with `source-over`, so a leaf hides the branch, the hill and the
  grass behind it; only the edge, granulation and flow of the drying pass let paper through. The
  daylight sky is still multiplied over the whole painting, so the greens are mixed a little warm.
- **Cost**: many marks share one wet layer (a crown is one layer behind and one in front per 190 units
  of width), because drying is what costs.
- **Shrubs** are three clipped domes (*karikomi*), wider than tall: tiny leaves by height and side,
  a shaded foot with the stems showing.

## Ground
`paint-garden-ground.ts` and `ground-forms.ts`, repainted in AJ5 (devlog 285) as a moss garden. The old banks were
washes with one hard top edge each, like stage flats, and the stones flat ovals.
- **One light field.** `lightAt(x, y)` says how much light the moss holds. Fifteen or so low `MOUNDS` make it: light
  on each crest, a hollow behind it, shade down its far flank, both ends lost. Trees and shrubs add broken shade.
  Every layer takes its tone from it, so washes, dabs and grass agree and no bank needs an outline.
- **Banks**: the field itself laid into one wet layer, half smooth, half in steps with wandering edges (as glazes
  dry); thin over the crests, loaded in the hollows, paler and cooler far away.
- **Moss**: short level dabs, dark low and light on the shoulder, in drifts. Then wisps, seedlings, hair-cap stars
  and fallen maple leaves, more under the trees.
- **Calm where plants stand**: `calmAt` is 1 on a slot; dabs lose over half their strength there and nothing grows.
- **Path**: `bareAt` follows the stones and widens to the beach; pale earth, damp at the moss, gravel in drifts.
- **Stepping stones** (*tobi-ishi*): six hand-cut outlines inside `PATH`'s ellipses, granite and schist. A hollow in
  the ground, an opaque slab with a shaded near edge, a worn pale top, a broken lit rim, moss up the foot.
- **Change it**: move a mound in `MOUNDS`; `ground-forms.test.ts` checks that crests are lit and slots are calm.

## Boulders
`paint-boulder.ts`, repainted in AJ4 (devlog 283). A garden stone is set with a good part buried and its widest
part at the ground, so it seems to grow there; the old ones were eggs resting on grey ellipses.
- **Form first** (`boulder-forms.ts`): each boulder has a hand-written form. `cutBoulder` turns it into three
  lines over x: the crown (straight runs between corners), the lip where the lit top breaks into the faces, and
  the ground. All of it stays inside `rockOutline`, which the reflections and the light read, and the crown keeps
  the height birds perch at. The ends are cut blunt, a little inside the outline's points.
- **Two stones**: weathered granite (warm, pits and mica, short cracks) and blue-green schist (cool, tilted beds).
- **Light** from the upper left: a pale top, faces darker from left to right (`tones`), shade gathering at the foot.
- **The foot**: moss on the bank; where the stone stands in the pond (`wet`) a dark tide instead. The contact
  shade follows the ground line, so it is joined to the stone.
- **Order**: shade on the ground → opaque underlayer → faces → line work → light left on the stone and lichen →
  moss → a tuft or two. Five wet layers a boulder, since drying is what costs.

## Layers
| Layer | What the scene draws |
|---|---|
| `background` | the cached painting (everything except boulders and foreground tufts), cross-faded in, with the daylight sky plate multiplied over it (sun and moon left as paper; rebuilt when the sky moves) |
| `waterSurface` | the mirrored daylight sky (faded out inside the painted rim by a feathered pond mask, ADR 0185 — no hard line at the near edge), then `water.ts`, clipped to the pond, every frame (still under reduced motion) |
| `entities` | 11 boulders + 6 tufts as `Drawable`s, **depth = base y** (`Rock.y`, tuft base); boulders take the sunrise/sunset rim light (ADR 0146) |
| `lighting` | the slot overlay, only with `?dev&slots` |
| `paper` | `createPaperSystem`: `paperTexture(pixelW, pixelH)` multiplied over the frame (ADR 0040) |

Paint order of the background (`backgroundSteps`): sky → hills (+ the wood behind the meadow) → banks → meadow
→ grass → far trees → pond reserve (to the waterline) → water → reflections → water detail → path →
shore → shrubs → near trees → tufts → margins → stones → pavilion (after the margins so the stones and the
engawa stay crisp). Sky, hills, banks and margins are painted with a `draft` painter (soft washes:
no visible difference, about half the cost).

### Pond
The water is one wet layer (devlog 278): dark green under the far bank, sky-pale in the middle, the warm bed rising
toward the front edge, thinning to nothing over the beach. Still water mirrors at a low angle (the far side) and
shows its bed at a steep one (the near side).

**Reflections** (static, in the background, one clipped wet layer) are level strokes stacked down from the shore
(`mirrorInto`): close and true at the edge, then swaying, ragged and gapped. What stands beyond the water is mirrored
shorter than it is (`SQUEEZE`: trees ×0.62, stones ×0.78), so the crowns of both groups lie on the pond. The far bank's
green, tree pads and stems (about `reflectAbout`), the near shrub, boulders (`rockOutline`, so sprite and reflection
agree) and the edge stones are mirrored, each duller than the thing. A boulder with its base below y 580 stands in
front of its own reflection; the pavilion stands on the bank and casts none. Loose flights of pale slivers break them.

**Shore**: the grass meets the water at `waterEdge`, with no pale rim. On the far side and the ends a moss lip hangs
over it with a dark line below; low stones (`EDGE_STONES`) and sedge (`SEDGE`) stand between the boulders, clear of
every slot; where the path arrives lies a pebble beach (*suhama*), wet at the water and dry above. The lip and the
stones have an opaque underlayer. Koi swim over the pale middle and the low-contrast bed.

## Slots
52 slots, all with `scale = perspectiveScale(y)` = linear from **0.55 at y 400** to **1.15 at y 960**.

| Habitat | n | Where | maxSize |
|---|---|---|---|
| `water` | 7 | open water, ≥ 30 from the edge | 2 large (`water-1`, `water-3`: the lotus's only slots), 3 medium, 2 small |
| `shore` | 9 | pond rim between boulders, ≤ 45 from the edge | medium (2 large) |
| `meadow` | 16 | left/right banks and the near mounds | large / medium |
| `path` | 7 | on the grass beside the stepping stones, never on them | small (2 medium) |
| `back` | 7 | far bank behind the pond | **tree ×3** (`back-1/4/6`), large, medium |
| `rock` | 6 | at the feet of boulders | small |

Tree slots sit in the sky gaps (x 70, 650, 944) so full-size trees (≈ 220 wide at scale 0.58)
don't collide. Plants in `rock`/`shore` slots sort against the boulder sprites by base y.

### Canonical plant sizes (`PLANT_SIZES`, world units at slot scale 1)
| sizeClass | w × h |
|---|---|
| small | 86 × 86 (tier-1 flowers draw in a 70-unit box scaled up, ADR 0125) |
| medium | 120 × 160 |
| large | 200 × 220 |
| tree | 380 × 460 |

Plant agents: use these for `SpeciesDef.size` (± ~15 % for character); in the garden
`plantScale(slot)` = the slot's `scale` × **`GARDEN_PLANT_SCALE` (1.25)** is applied on top
(ADR 0148) — a full-size tree at the far bank is ≈ 275 units wide. The overlay draws each slot's
max-size box at that scale so you can check fit. At 1.25× two slots moved: `meadow-11`
(1490, 772, now **medium**: a large plant hid the engawa's deck) and `meadow-7` (528, 796: it
crowded `meadow-8`).

## From the paint cache on a repeat visit (ADR 0228)
Before any paint job (the first paint, a repaint after a resize, the whole-world extension, a
detail painting) the scene looks its painting up in the persistent paint cache (`paintCache()`,
ADR 0227; docs/systems/paint.md › Persistence):
- **Kinds:** `scene` (the overview, its strip's cut sides already faded), `scene-detail` (the
  camera's resting view, never faded) and `scene-sprites` (the boulders and foreground tufts of
  one scale, packed into one atlas: `spriteAtlasLayout`, `packSprites`, `unpackSprites`).
- **Keys** (`paintingKey`, `spritesKey`): `japanese-garden|s7|normal|0,0,1600,1000@1.5|2400x1500` and
  `japanese-garden|s7|normal@1.5`. These are the scenery (`SceneArt.scenery`, ADR 0242), the seed, quality, world rect, exact scale (the device pixel ratio
  and the zoom are in it) and pixel size. The art's layout is code, so it is in the cache's
  version. The daylight is not in the key: the sky plate, the light plate and the paper are laid
  over the painting each time it is drawn.
- **A hit** (painting and sprites both found) runs no paint step at all: `sceneStats()` shows
  `paints: 0`, `cacheHits: 1`, `timings: []`. The decoded bitmap is copied 1:1 into a canvas
  (`canvasOf`) before it is drawn. Drawn scaled, the unpremultiplied bitmap itself would filter
  translucent pixels differently. With the copy, the frame is identical to a fresh paint (e2e).
  The fade, `whenPainted`/`scenePainted()` and `ready()` work as before.
- **A miss** paints in a paint worker (below), which also encodes the painting and the atlas for the
  store (`putBlob`). On the main thread it paints as before, then stores both in idle time.
- **Bounded wait:** the paint job waits for the lookup for at most `cacheWaitMs` (300 ms). A hit
  that arrives later stops the paint job and replaces it. A painting the cache's index lists (or
  whose index has not answered yet) is only reading and decoding, so it is waited for up to
  `cacheHitWaitMs` (4 s): painting instead would load the garden's painters chunk on a warm visit
  (the lookup alone measures about 285 ms, so a slow machine crossed 300 ms; devlog 155). With the
  cache off (dev server, `?nopaintcache`) the lookup answers at once with nothing.
- **Sizes** (1440×900 @2): the overview plus its sprites is 6.8 MB of PNG, and a detail view is
  3–6.6 MB, out of the cache's 48 MB.
- **Measured** (production build, repeat visit, 1440×900 @2): the landscape shows at about
  494 ms instead of 1603 ms. Main-thread busy time before it is 518 ms instead of 1522 ms. The
  lookup (open, read, decode, copy) takes about 285 ms. On a first visit the miss costs about
  20 ms. A repeat rest on the same close view takes 115 ms instead of 740 ms.
- `createSceneSystem({ cache?, cacheWaitMs?, cacheHitWaitMs?, cacheDetail? })`. `sceneStats()` has `cacheHits`,
  `cacheMisses` and `lastLookupMs`, and `sceneDetail()` has `cacheHits` and `cacheMisses`.

## Painted in workers, a draft first (ADR 0426)
- Every painting of a registered garden (the overview, its extension, the camera's detail, the
  pre-paint of the gardens not on view) is a `scene` job for the paint workers
  (docs/systems/paint.md › Paint workers): the main thread only draws the bitmaps that come back.
  Without workers, or once one failed, the cooperative job below paints on the main thread.
- **A first visit** (the index does not list the overview) also asks for a **draft**: the same view at
  0.4 of the scale, draft quality. It shows when it and the hour's sky plate are there
  (`ctx.drawable()`: drawn before `init` is over), and the painting cross-fades in over it.
  `whenShown()` resolves at the first of the two; the boot goes on from there. `init`, `ready()` and
  `scenePainted()` still wait for the painting itself. The first landscape fades in over bare paper in
  0.35 s.
- The moving water's sprites paint after the first look and never hold it back.

## Caching, repaint and fade (ADR 0041)
- The painting covers `paintViewFor(viewport)`: the visible world rect + 60 units margin, at
  `min(viewport.pixelScale, 1.5)` bitmap px per world unit (above that the bitmap is upscaled;
  the paper grain stays crisp because the paper layer is full resolution).
- On resize: if the scale changed ≤ 10 % and the visible rect is inside the painted rect, the
  bitmap is just rescaled (`stats.rescales++`); otherwise a repaint starts.
- A view past the world’s top or bottom (tall phones) gets a strip made once from the finished painting’s last rows
  (`run-on.ts`, ADR 0432), in the cached background layer. Studio `close-view/run-on`.
- A garden with `art.above` (the oasis) is painted that far over the world's top when a view shows something there
  (ADR 0434). That painting serves the views inside the world too, so moving up and down repaints nothing.
- The **first** paint blocks `init` (so `sprout.ready()` means painted). Meanwhile the paper layer
  already shows (no blank flash). Later repaints run in the background with the old painting on
  screen, then cross-fade in (1.2 s). A frame with `dt = 0` (freeze/renderOnce) or reduced motion
  settles a fade at once, so screenshots are never half-faded.
- Paint runs as a generator (`paintJob`) driven cooperatively: it yields to the browser every
  ~20 ms, so the frame loop and input stay alive during a paint.
  The detail repaint after a zoom takes a share of the frame's sharpening budget instead of a 20 ms
  slice, so it takes turns with the light plates and the creatures' sprites (ADR 0396).
- **Steps paint in parts** (ADR 0226): the paint functions are generators (`Strokes`) that `yield`
  after each painter call (a wash, a stroke, a foliage clump, a stone) or batch of marks (a row of
  meadow cells, a tree's reflections). `paintJob` yields after every part, so a slice ends within
  one mark of 20 ms, not one step. The calls, their order and the rng draws are the same however
  often the job pauses (`paint-slices.test.ts` pins their hash). A new step should be a
  generator that yields between its marks.
- **The engine's long calls paint in parts too** (ADR 0238): a step `yield*`s the parts form of a
  long painter call (`p.parts.wash / glaze / wetInWet / lift / stone / waterBody / foliageClump`,
  `layer.dryParts(…)`) instead of calling it, so the job also pauses between a wash's fills and
  inside a drying pass (a band of rows at a time). The sky, hills, banks, path, pond reserve,
  water, reflections, stones, trees, shrubs, pavilion, meadow, grass, margins and the boulder
  sprites do. The meadow and its grass `flush()` their open wet layer after each row of cells, so
  the browser rasterises each row in its own part, not all of them in the drying pass's read.
  What still paints in one part: a row of meadow cells (~10–18 ms at load on a busy laptop), the
  margins' field grid and fill (~15 ms), a grass tuft, a ripple line and a foreground tuft sprite
  (`paintTuftSprite`, one call from `background.ts`).
- `createSceneSystem({ invalidate })` needs `renderer.invalidate` to redraw the cached
  background while fading.
- **The camera** (ADR 0163): once the camera rests closer than the painting resolves, the view's
  rect (+40 units) is painted again at `min(view.pixelScale, maxDetailScale = 2.8)` by the same
  cooperative job and cross-fades in over the overview painting (`1−e`, `e`); its boulders and
  tufts replace the overview's while zoomed. A draw whose `f.view` the detail does not cover (the
  overview cache) uses the overview painting. Back at the overview the detail is dropped and its
  canvases (painting and sprites) are freed at once (width 0), not at the next garbage collection:
  a fresh one once the paint cache has stored it, a cached one (a copy) right away. The same goes
  for a detail that another detail replaces or a finished one whose job was cancelled, the sprite
  atlas once the cache has encoded it, the sky's detail composite (`SkyLight.setDetail(null)`) and
  the renderer's resting-view background cache (one screen). A repeat rest takes the detail from
  the cache. `sceneDetail()` has `pixels` (detail backing still held, 0 at the overview) and
  `freed`; `frameStats().cachePixels` is the renderer's layer caches (devlog 158). The
  first time a view or a glide's destination leaves the painted rect (a phone's cropped sides),
  the overview painting is extended to the whole world in the background and swapped in at once
  (`detailStats().extending`, not counted in `paints`). A painting of a strip of the world (a
  phone's overview) is extended anyway 1.5 s after the first paint, in idle time
  (`extendDelayMs`), so the first glide toward the sides finds them painted; until then the strip's
  cut sides fade to paper over `CUT_FADE` (36 units, inside its 60-unit margin) — ADR 0189. The sky composes its own detail
  (`SkyLight.setDetail`: plates upscaled, sun, moon and stars punched at ≤ 3 px/unit).
  `sprout.sceneDetail()`; docs/systems/camera.md.
  A switch keeps the painting, sky, water and motion left behind until `arrived()`, and a switch back takes them (ADR 0429).
  `dispose()` also drops the sky: an idle sky preparation already
  queued then paints nothing. A test that updates a system disposes it (devlog 181).

### Performance (headless Chromium, Apple M3, machine shared with other jobs — load avg ≈ 4)
| Viewport | paint view | painting (CPU) | wall incl. yields |
|---|---|---|---|
| 1440×900 @2 | world @1.5 | 1.4–1.9 s | 1.6–2.3 s |
| 1920×1080 @2 | world (y ≥ 40) @1.5 | 1.6–2.1 s | 2.0–2.7 s |
| 390×844 @3 | strip 584×1000 @1.5 | 1.1–1.3 s | 1.2–1.5 s |
| 1440×900 @1 | world @0.9 | 1.2–1.3 s | 1.4 s |
Biggest steps: boulder sprites (~0.35–0.5 s for 11), the big tree (~0.2 s), pavilion, banks.
Uncapped scale 1.8 cost ~2.3 s for an identical-looking result. Draft-quality boulders were tried
and rejected (granulation and rims wash out). `sprout.sceneStats()` returns per-step timings
(`ms`, `longestMs`, `parts`) and the paint's `longest` uninterrupted part; `sprout.sceneDetail()`
has the detail paint's `longest`.

Close-view art (ADRs 0185, 0186; desktop 1440×900 @2, 30 plants, three runs, same machine, before →
after): overview paint CPU 0.81–0.98 s → 0.97–0.98 s (meadow ≈ 60 + 25 ms, margins ≈ 40 ms),
wall 1.1–1.4 s → 1.3 s; the detail paint of a 2.6× view 2.3–2.7 s → 2.7–3.0 s wall (cooperative); the
longest step is still the boulder sprites (~170–200 ms).

Steps in parts (ADR 0226; Chromium, 1440×900 @2, the paint job driven part by part, old and new
interleaved on one machine at load average ~9–10, three runs each; devlog 46). These are the longest
uninterrupted parts:
| View | before | after | CPU before → after |
|---|---|---|---|
| load: world @1.5 | 190–230 ms (meadow, big tree, banks 135–170) | 100–130 ms (the meadow's drying pass), then water 55–70, grass 40–48 | 1.43–1.85 s → 1.37–1.64 s |
| close view: near meadow and big boulder @2.8 | 109–121 ms (banks), tree 77–98 | 84–100 ms (`waterBody`), meadow 41–50, a boulder 37–42 | 1.06–1.23 s → 1.06–1.24 s |
| close view: the big tree @2.8 | 305–346 ms (the big tree) | 34–38 ms (a boulder's stone) | 1.0–1.2 s → 1.03–1.2 s |

The engine's calls in parts (ADR 0238; the same probe, three runs each, load average ~6; devlog
50). The painted canvas and all 17 sprites hash the same, pixel for pixel:
| View | before (ADR 0226) | after | CPU before → after |
|---|---|---|---|
| load: world @1.5 | 76–87 ms (the meadow's drying pass), water 40–42 | 11–12 ms (a row of meadow cells, the margins) | 0.98–1.17 s → 0.99–1.09 s |
| close view: near meadow and big boulder @2.8 | 53–55 ms (`waterBody`) | 9–10 ms (the water) | 0.69–0.71 s → 0.69–0.72 s |
| close view: the big tree @2.8 | 23–24 ms (a boulder's stone) | 6–7 ms (the margins) | 0.71–0.75 s → 0.70–0.75 s |

In the app (production build, `sceneStats().longest` and `sceneDetail().longest` after a zoom-3
rest, 1440×900 @2): at 1× the longest part at load went from 69–146 ms (meadow) to 15–18 ms, and in
the detail repaint from 49–52 ms (water) to 11–14 ms. At 4× CPU throttle: 308 → 65 ms and 197 →
49 ms.

## How to tweak
- **Move things**: geometry in `geometry.ts` (contract — slots, rocks, pond are read by other
  systems), painting-only things in `layout.ts`. Run `npx vitest run src/scene` — the invariants
  (slot counts, water slots inside the pond, shore near the edge, spacing, world bounds) will
  tell you if a move broke something.
- **Look**: change a step in `paint-*.ts`, then `npm run shots -- --entry scene/full` (fast) and
  `npm run shots` (real viewports). Every element has its own studio entry.
- **Variation**: `GARDEN_ART.seed` (7) picks the painting; the studio's Reseed shows others.
- **Speed**: `maxPaintScale`, `quality`, and the `soft` flag on steps (draft painter).

## Tests
- `geometry.test.ts`: slot counts per habitat, unique ids, world bounds (incl. max-size box),
  water slots inside the pond ≥ 30 from the edge, shore ≤ 45 from it, land slots off the water,
  perspective, tree-slot spacing, slot spacing, path slots beside (not on) the stones, "never
  plants on a stepping stone or inside a boulder", rock slots at a boulder's foot, simple pond
  polygon, 8–12 boulders with perches, stepping stones, lantern and sky band, "keeps the painted
  trees and foreground tufts inside the world"; at the 1.25× garden scale: no plant stands on a
  stepping stone, no plant box lies more than a fifth over the engawa or over the lantern,
  neighbours at the same depth overlap by at most half their footprint.
- `system.test.ts`: paint view (cap, portrait strip) and the 10 % repaint rule.
- `scene-cache.test.ts` (ADR 0228): the keys (exact, changed by every ingredient, equal for a
  repeat visit, the sprites independent of the rect) and the atlas layout. It also runs the system
  on recording canvases with an in-memory cache: a miss paints and stores both parts, a hit
  paints nothing, a store that never answers is waited for at most `cacheWaitMs`, a hit the index
  lists is waited for past it (up to `cacheHitWaitMs`) without starting a paint job, and a hit that
  arrives mid-paint stops the paint job.
- `tests/e2e/scene-cache.spec.ts` (ADR 0228, production build): a repeat visit paints no step,
  has one hit and draws a frame with 0 differing pixels from a `?nopaintcache` load (1440×900 @1).
  At @2 (upscaled) the frame hash is identical. A size not in the cache paints and is stored in
  turn. A detail painting comes from the cache on a repeat rest.
- `paint-slices.test.ts` (ADR 0226, 0238): on a recording canvas, the overview and two close views
  issue exactly the canvas calls they did before the steps were split (pinned hashes; since ADR
  0238 plus the meadow's one-pixel flush reads, without which the old hashes still match; since
  devlog 59 of quantised numbers, so they hold on arm64 and x64 alike). No part
  does more than 130 k canvas calls or 0.4 Mpx of pixel passes. Before the split the meadow was
  1.3 M calls in one part and the big tree 5.1 Mpx; before ADR 0238 the water was 310 k calls and a
  boulder 0.82 Mpx. The heavy steps, the water, the pond reserve, the boulders and the trees come
  in parts, no part dries more than one wet layer (bar grass tufts and ripple lines), no part of the
  big tree does over 15 % of its work (AJ1: its leaves share a few layers), and
  `paintScene` yields between the parts of a step.
- `margins.test.ts`: the paper margins' field — most at the edge, none in the middle, deeper at the
  bottom corners, a continuous ramp (no step between neighbouring units over 0.03), a wandering front.
- `ground-forms.test.ts`: lit crests and shaded hollows, calm slots, the path bare under every stone, stones inside
  their ellipses.
- `paint-ground.test.ts`: the waterfall meadow's marks stay off the water, the path, the engawa and the sky.
- `tests/e2e/close-view.spec.ts`: no seams across the old margin bands at a pinned 2× view, sunset and night;
  no hard line where the sky plate ends (world y 500) at 3× on the meadow, at night and in the
  sunset→night and night→sunrise blends (ADR 0206).
- `paint-pavilion.test.ts`: the engawa's solids cover the roof, posts, wall and lantern and leave the bay
  open; every phase's sky plate is clipped by them before its first mark; the shoji panes' place.
- `sky-light.test.ts`: blend order (exact convex mix), recompose key, sky band, water opacity.
- `sky-settled.test.ts`: a sky drawn while its plate is looked up loads no painters; a miss loads
  them and a still frame waits; a hit recomposes on the next update (devlog 159).
- `run-on.test.ts`: the wash past the world whole at the edge, gone at its reach, no step on the way; a sky drawn as it is
  unless a view comes near its top; a painting is laid on whole device rows;
  the mirror image only beside a pulled view. `tests/e2e/tall-screens.spec.ts`: no step across the world's ends, all gardens;
  no level band under the ground, no streaks at night, no mirror above the sky, no pale line in close views.
- `tests/e2e/scene.spec.ts`: painted (a pale clear midday sky, celadon pond, many colours), 50–60
  slots across all habitats, `?dev&slots` overlay, rescale vs repaint on resize; paints in parts
  (the big tree, pavilion and stones each longest part under half the step, ADR 0226), at load and in a
  close view's detail.
- The daylight (skies, phases): docs/systems/daylight.md › Tests.

## Lazy painters (ADR 0341)
The Japanese garden's painters (`paint-land`, `paint-garden-ground`, `paint-pond`, `paint-trees`,
`paint-pavilion`, `pavilion-kit`, `paint-sky`, `sprites`) are reached only from `scenery/japanese-garden/painters.ts`,
a lazy chunk (docs/systems/scenery.md › Lazy painters). `background.ts` keeps the data and the job
runner: `paintScene` awaits `art.painters.load()`, `paintJob` takes the steps and sprites from
`art.painters.get()`. `spriteAtlasLayout` needs only `sprite-boxes.ts`. The scene's cache lookup
starts the load as soon as `PaintCache.has` reports the painting or its sprites missing. The sky
plate starts it on a lookup miss, draws an empty plate until the painters land and then
recomposes (`onPainters`). A plate drawn while its lookup is still pending is drawn empty too, but
loads nothing: a miss starts the load, a hit calls `onPainters` so the next update composes it
(a warm visit whose sky answers late never asks for the chunk; devlog 159). `SkyLight.settled()` resolves once the plates the current light needs
are looked up and, on a miss, the painters are in; `whenPainted` (so `scenePainted()` and
`camera.settle()`) awaits it, so a still frame never shows that empty plate (devlog 152). The
light plates have the same wait: `whenPainted` also awaits `lightPlatesSettled()` (`cast.ts`,
docs/systems/ambience.md › Daylight light; devlog 155). Measured (devlog 145): first-view JS 1,416 → 1,324 kB raw, 500 → 476 kB
gzip; the garden's chunk is 34 kB. A warm repeat visit never requests it (e2e `lazy-painters`).

## Pre-painting a garden not on view (ADR 0339)
`prepaint(scenery, { yieldTo, cancelled?, painting?, sliceMs? })` paints another garden's overview
painting and sprite atlas into the paint cache at the view a switch to it would paint
(`paintViewFor` of the last `init`'s overview viewport), so the switch's lookup hits. It asks the
cache with `has` first and paints nothing when both entries are held. It paints in `sliceMs`
(default 8) slices through `yieldTo`, and waits while the scene has its own paint job, detail job
or motion to prepare. It is cancelled when that garden comes on view. Its answer is `{ status:
'cached' | 'painted' | 'cancelled' | 'shown' | 'off', painting }`. `painting` is the fresh painting,
or the stored one decoded when asked for (`painting: true`, for a thumbnail). `prepaintStats()` and
`sprout.scenePrepaint()` give `painted`, `cached`, `cancelled`, `cpuMs`, `longest` and `painting`.
The Gardens section drives it (docs/systems/ui.md › Gardens). The sky and light plates are not
pre-painted (the sky plate is still one long task).
