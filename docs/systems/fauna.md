# Fauna

`src/fauna/` — the wildlife that slowly moves into each garden (SPEC §4). Creatures arrive one at a
time as the garden's unlocked rows grow, visit rarely, behave like real animals and never overpower
the plants: never more than a handful of visitors on screen. Each scenery has its own unlock table
and tells the sim where its water, perches and heron stands are (ADR 0248).

Look at it: studio → **Fauna · …** sections (`npm run shots -- --studio fauna-koi`,
`/Ssprout/studio.html?entry=fauna-koi/varieties`). Each creature has an `alive` entry (the real
behaviour code on a small painted stage; `?t=` presimulates so stills show real behaviour) and a
`parts` sheet. **Fauna · everyone** runs the real scheduler with the Japanese garden's table;
**Fauna · the falls** (`fauna-falls/all`) runs the waterfall's table on a small plunge pool with
foam at the foot, a stream, a ledge and wet rocks. **Fauna · the oasis** (`fauna-oasis/all`) runs
the oasis's table over a crop of its real painting with its real targets, and **Scenery · oasis
wildlife targets** (`oasis-wildlife/targets`) marks every target with a creature of its size.
**Fauna · the coast** (`fauna-coast/all`) and **Scenery · coast wildlife places**
(`coast-wildlife/targets`, `/targets-close`, `/targets-far`) do the same for the coast.

## Wiring
```ts
// main.ts: in its own boot task, once the landscape is painted (ADR 0232)
const fauna = createFauna({ species: getSpecies, daylight });
void renderer.add(fauna);
// … and with ?dev, in the last boot task with the rest of window.sprout
installFaunaDebug(fauna);
```
`createFauna` (`index.ts`) returns the `FaunaSystem` (`system.ts`). With `debug` it installs
`window.sprout.fauna` a microtask later. That works only when `installDebug` runs in the same task,
so `main.ts` calls `installFaunaDebug` itself. The system takes the garden on view from
`SystemContext.scenery` (its `fauna`; without one, the Japanese garden's table) and re-inits with
it when the scenery switches (ADR 0243): new still water and targets, residents reset, that
garden's rows.

### Creatures per garden (ADR 0346)
Each garden's creatures are a lazy chunk: `creatures/sets/creatures-<scenery id>.ts` imports the
kinds of that garden's table that have a module. The registry only knows the sets loaded so far.
- `init` loads the garden on view's set first (without a scenery, the Japanese garden's), then
  applies the garden. Loaded already: synchronous, as before. An init overtaken by a later one is
  dropped. The renderer awaits `init`, so `sprout.ready()` and `showScenery` resolve with the
  creatures there. Until then nothing of that garden spawns or is announced.
- The Gardens section's pre-paint fetches each garden's set with its painting (`prefetchCreatures`
  in `main.ts`). Nothing else prefetches.
- Determinism: the whole set is there before the sim sees the garden. Resident upkeep walks the
  loaded residents by `rank` and kind, and a resident that is not on the roster wants 0, so loading
  another garden's creatures changes nothing (`regression.test.ts` runs with one set, then all).
- The studio (`fauna.studio.ts`) and the unit tests that use the registry await
  `loadAllCreatures()` at top level. Tests that import a creature module directly need nothing.

| File | What |
|---|---|
| `creatures/<kind>.ts` | one creature: art, behaviour and its default-exported `CreatureDef` (kind = file name) |
| `creatures/sets/creatures-<id>.ts` | a garden's creatures, one lazy chunk (ADR 0346) |
| `creatures/registry.ts` | loads the sets (`loadCreatures(id)`, `creaturesLoaded(id)`, `loadAllCreatures()`) and answers from the loaded ones: `creatureDef(kind)`, `creatureDefs()`, `creatureKinds()` |
| `creatures/lib/def.ts` | the contract: `CreatureDef`, `SpawnContext`, `Sheet`, `Show`, `variantOf` |
| `creatures/lib/flight.ts` | shared flying-visitor helpers (entry/exit points off the view, flower choice) |
| `habitat.ts` | `SceneryFauna`: what a scenery tells its wildlife (`Scenery.fauna`) |
| `targets.ts` › regions, carriers | `Region` (`inRegion`, `regionScale`): areas and far stages; `Carrier` (`carried`): moving bodies under perches (ADR 0373) |
| `tuning.ts` | pacing / size / speed constants of the garden's creatures (`VISITS`, `SIZES`, `SPEEDS`, `FAUNA_TUNING`) |
| `schedule.ts` | pure visit scheduling: gaps, first visits, caps, night and night-only, reduced motion; `visitTuning(kind)` |
| `roster.ts` | unlocked rows → resident counts, visiting kinds, variants, boosts (`rosterFor`) |
| `targets.ts` | flower heads, perches (rocks, stones, `ledgePerch`; `slope`, `scale`), `GroundSpot`, `WallFace` (`wallTopAt`, `wallFootAt`), lily pads, heron wading spots, perspective fit |
| `math.ts` | steering (`springStep`, `arrive`, `turnToward`), polygons (`carveEllipse`, `clockwise`, `containPoint`), pond plane, cubic paths, hours |
| `sim.ts` | `FaunaSim`: world (still water, water clip, targets), residents upkeep, visits, ripples, per-layer drawing, entities |
| `system.ts` | render System wrapper: store → that garden's rows and targets, scenery → its `fauna`, session → lively, clock → night; first sightings → `fauna:arrived` (`sightedFauna`, ADR 0120) |
| `sprite.ts` | `paintSprite` (engine-painted parts, handed out as bitmaps), `paintSpriteParts` (a big one, pausing inside its marks), `deepCopy` (under-water copy), `ArtCache`, the frame's sheet |
| `types.ts` | shared shapes: the creature world (`PondInfo`, `WaterInfo`, targets, art cache, rng, noise); `Creature.drawLights?` is drawn on the `lights` layer (ADR 0280) |
| `stage.ts`, `fauna.studio.ts`, `close-view.studio.ts` | studio stages (`pond`, `falls`, `oasis`, `coast`) and entries (`close-view.studio.ts`: **Close view · creatures**, ADR 0188) |
| `dev.ts` | `window.sprout.fauna` |

## Sceneries (ADR 0248)
Each `Scenery` carries `fauna: SceneryFauna`:

| Field | Japanese garden | Waterfall | Oasis | Coast |
|---|---|---|---|---|
| `unlocks` | `JAPANESE_FAUNA` (`scenery/japanese-garden/fauna.ts`) | `WATERFALL_FAUNA` (`scenery/waterfall/fauna.ts`) | `OASIS_FAUNA` (`scenery/oasis/fauna.ts`) | `COAST_FAUNA` (`scenery/coast/fauna.ts`) |
| `water` | default: `geometry.pond` still, `geometry.streams` moving (none) | the pool still, minus a foam ellipse (84 × 30) at the falls' foot; the stream moving | the basin still; the seguia's runs, the sluice and the oued moving | the sea still; the rock pools as `moving`, so the water layers clip to them |
| `perches` | default: rocks flagged `perch`, every stepping stone | the six ledge edges (`ledgePerch`) and the four wet rocks; no trail stones | wall copings, the basin's rim, palm fronds, a tower top, gate posts, stones (below) | copings, tree limbs, jars, splash rocks, the temple, the caique, far pines, cliff ledges (below) |
| `stands` | default: `heronStands` along the pond's far edge | three on the pool's back edge right of the falls (x 830–940), clear of pads when it can | two on the basin's submerged steps, three in the oued | three in the shallows off the beach |
| `ground`, `walls` | none | none | five damp plots and terrace strips; three terrace wall faces and the basin's near face | terrace walks, the path, the beach, scrub; three wall faces and four splash-rock faces |
| `regions`, `carriers` | none | none | none | shallows, three pools, the bay, the sky over the cove, two barks; the caique |
| `perspective(x, y)` | default: a line fitted through the slots' scales | `perspectiveScale(y)` on the ground; inside the cliff, crown 0.6 under the skyline → the shelf scales 0.64/0.68/0.72 → the foot (within 0.02 of every slot; the fitted line was 7–15 % off) | `oasisPerspective`: terrace lifts (ADR 0300), wall faces at their coping's scale (within 0.02 of every slot, continuous down every column) | `coastPerspective`: on the land the terrace lifts and faces as the oasis's (ADR 0360); the sea, beach and shelf `perspectiveScale(y)`; within 0.02 of every slot but `crack-1` (0.03) |

The sim's still water (`w.pond`) is what the water creatures live on (striders, koi, the floating
leaf; `pond.plane` for the plane maths). The water layers (`underwater`, `waterSurface`) clip to
`w.water.clip`: the still outline (foam included) and the streams, wound alike so the nonzero clip
is their union. Creatures read perspective as `w.perspective(y, x)`: always pass `x`.

**Unlock tables** (`core/fauna-unlocks.ts`, generic; core imports neither `src/fauna` nor
`src/scenery`): a row is `{ id, kind, variant?, rule, arrival, announce, unlocked(counts), boost? }`.
`unlockedFauna(state, lookup, sceneryId, table)` gives the rows unlocked by that garden's own plants
(`GardenCounts`: plants, pollinator flowers, water plants). `rosterFor(rows)` turns them into
resident counts by kind, visiting kinds in table order, variants per kind (row order) and boosted
kinds (koi-3 boosts `bird`), **skipping rows whose creature module does not exist yet**: never
spawned, never announced. `src/scenery/fauna.ts › faunaTable(id)` gives the tables without loading
the sceneries' painting (the quiet line). A shared creature takes the garden's variant
(`variantOf`): at the waterfall the dragonfly is `aka`, the butterflies `swallowtail`, the birds
`wagtail`, the leaf `maple`, the striders `margin` (they keep within 70 plane units of the pool's
edge). A resident's n-th individual may take the n-th variant (`SpawnContext.index`).

### The waterfall's table
| id | kind (variant) | rule | announced |
|---|---|---|---|
| striders | strider (margin) | always | no |
| dipper | dipper | always | no |
| leaf | leaf (maple) | always | no |
| damselfly | damselfly | 2 plants | yes |
| iwana-1 | iwana (iwana) | 3 plants | yes |
| butterflies | butterfly (swallowtail) | 4 pollinator flowers | yes |
| dragonfly | dragonfly (aka) | 5 plants | yes |
| bees | bee | 6 pollinator flowers | yes |
| wagtail | bird (wagtail) | 6 plants | yes |
| iwana-2 | iwana (yamame) | 7 plants | yes |
| sawagani | sawagani | 8 plants | yes |
| kajika | kajika | 10 plants (no water plant: it sits on stones) | yes |
| iwatsubame | iwatsubame | 14 plants | yes |
| fireflies | firefly | 16 plants, night only (its `visit.nocturnal`) | yes |
| heron | heron | 18 plants | yes |
| yamasemi | yamasemi | 20 plants, rare (its `visit` gaps) | yes |

Not shared: koi, the lily-pad frog, the garden swallows (B0 §4). The Japanese garden's table is
SPEC §4's, verbatim, plus a silent `leaf` row last (the falling leaf used to come with the
striders; last keeps the visit order and so the seeds).

### The oasis (OK0, ADR 0304)
The table (`scenery/oasis/fauna.ts`, data only) and where its creatures live
(`scenery/oasis/wildlife.ts`, studio `oasis-wildlife`).

| id | kind (variant) | rule | announced |
|---|---|---|---|
| striders | strider (margin) | always | no |
| house-bunting | bunting | always | no |
| leaf | leaf (katsura: a pomegranate or fig leaf) | always | no |
| laughing-dove | dove | 2 plants | yes |
| violet-dropwing | dropwing | 3 plants | yes |
| butterflies | butterfly (white) | 4 pollinator flowers | yes |
| sahara-frog | sahara-frog | 5 plants (the basin: no water plant) | yes |
| bees | bee | 6 pollinator flowers | yes |
| swallowtail | butterfly (swallowtail) | 8 pollinator flowers | yes |
| hoopoe | hoopoe | 8 plants | yes |
| gecko | gecko | 10 plants, night only (its `visit.nocturnal`) | yes |
| bee-eater | bee-eater | 14 plants | yes |
| swallows | swallow | 17 plants (moved from 14, the bee-eater's) | yes |
| white-stork | stork | 20 plants, rare (its `visit` gaps) | yes |
| heron | heron | 22 plants, rare | yes |

No plant count brings two creatures. The ids `laughing-dove`, `gecko`, `sahara-frog` and
`swallows` are what the sound bed listens for (`audio/params.ts`, `oasis:<id>`): keep them.

**Targets** (counts as built):
- `w.perches` (42): `wall` ×14 along the high, middle and grove walls' copings, every ~70 units,
  clear of the seguia's falls, the wall slots and the big palms' trunks (y = the coping, a gentle
  `slope`); `rim` ×9: four on the near coping, three on the far coping's sliver, one on each side
  coping (steep `slope` ±1.02, spread 5: they run to the vanishing point), clear of the inlet and
  the gate; `frond` ×11: green front fronds of the big palms (5) and of the grove's near row (6),
  where the rachis runs near level, never inside another big palm's crown, each with its palm's
  ground `scale` (0.64–0.71); `tower` ×1: the middle tower's merlon tops (`NEST`, x 664, y 158),
  `scale` `KSAR_SCALE` 0.15; `post` ×2: the sluice gate's stone posts; `rock` ×5: the stones at
  the basin's near-left corner and on the near ground (`FALLEN_STONES`, `NEAR_STONES`).
- `w.ground` (5): `plot-west`, `plot-mid`, `plot-east` (the near plots' watered sides),
  `terrace-middle`, `terrace-high` (the raised terraces' watered strips). Ellipses: walk inside.
- `w.walls` (4): `wall-high`, `wall-middle`, `wall-grove` (the pisé faces, `WALL_FACES`) and
  `basin-face` (the basin's near face). The ksar's walls are left out: at its scale a gecko is
  about two units long.
- `w.stands()` (5): steps 3 and 4 of the basin's submerged stair (facing left), and the oued
  either side of the sand bar and above it.

**How a creature task uses them.** Filter `w.perches` by kind (the bunting: `wall`, `rim`, `rock`;
the dove: `frond`, `wall`, `rim`; the dropwing: `post`, `rock`; the bee-eater: `frond`; the stork:
`tower`), and stand on `perchY(p, x)` within `p.spread`. Draw at `p.scale ?? w.perspective(p.y,
p.x)` and at `p.depth` on `entities`. Walkers pick a `w.ground` spot and stay inside its ellipse,
at `w.perspective(y, x)` and depth = feet y. The gecko picks a `w.walls` face, clings inside its
`outline` below `wallTopAt(face, x)`, sized by `w.perspective(y, x)` (constant down the face) and
drawn at depth `wallFootAt(face, x)`. The Sahara frog uses `w.pond` (the basin) and the rim.
The oasis (released in O8) shows them in the garden; `stage: 'oasis'` in the def's `show` puts the
creature on the oasis stage, `spec: { x, y, w, h }` choosing the crop (default `OASIS_STAGE`:
x 360, y 120, 880 × 790).

### The coast (GK0, ADR 0373)
The table (`scenery/coast/fauna.ts`, data only) and where its creatures live
(`scenery/coast/wildlife.ts`, studio `coast-wildlife`). The creature set
(`creatures/sets/creatures-coast.ts`) holds the shared kinds with a module (bee, butterfly,
heron, swallow) and the coast's own as they are painted: the cat (GK1), the gull (GK2), the cicada
(GK3), the rock crab (GK4), the blue rock thrush (GK5), the green lizard (GK10), the goats (GK6), the tortoise (GK7), the scops owl (GK8), the dolphins (GK9), the damselfish (GK11), the octopus (GK12). Each new
creature adds its line there.

| id | kind (variant) | rule | announced |
|---|---|---|---|
| island-cat | cat | always | no |
| gull | gull | 1 plant | yes |
| cicada | cicada | 2 plants | yes |
| green-lizard | green-lizard | 3 plants | yes |
| butterflies | butterfly (white) | 4 pollinator flowers | yes |
| rock-crab | rock-crab | 5 plants | yes |
| bees | bee | 6 pollinator flowers | yes |
| swallows | swallow | 7 plants | yes |
| blue-rock-thrush | rock-thrush | 8 plants | yes |
| swallowtail | butterfly (swallowtail) | 8 pollinator flowers | yes |
| goats | goat | 9 plants | yes |
| tortoise | tortoise | 10 plants | yes |
| damselfish | damselfish | 11 plants | yes |
| scops-owl | scops-owl | 12 plants, night only | yes |
| hoopoe | hoopoe | 13 plants (once OK5 exists) | yes |
| gecko | gecko (house) | 14 plants, night only (once OK6 exists; it must offer the `house` variant) | yes |
| octopus | octopus | 16 plants, rare | yes |
| heron | heron | 18 plants, rare | yes |
| dolphins | dolphin | 20 plants, rare | yes |

No plant count brings two creatures. The pollinator rows sit at counts no plant row uses, except
the swallowtail's 8, which is the thrush's: only a garden whose eight plants are all pollinator
flowers gets both at once (the oasis's hoopoe and swallowtail share 8 the same way). Not in the
table: the hummingbird hawk-moth, Scopoli's shearwater, the loggerhead turtle.

**Places** (counts as built; read by name from `layout.ts`, `shapes.ts`, `sea.ts`, `slots.ts`
and `geometry.ts`, never from a painter, and tested against those shapes, so a repaint moves them):
- `w.perches` (133), none within 20 of a slot, all inside `COAST_SEEN` (x 60–1530, y 240–985:
  what every landscape window's overview shows, out of the side margins' deep fade; ADR 0382; the
  goats' ledges run on through the east fade):
  - `wall` ×23: along `WALL_TOPS` every 70 where the wall stands full height (60 in from its
    seaward end), clear of the flights;
  - `branch` ×4: on the upper side of the painted wood (`limbTop`: a limb sample lifted by its
    half width across the limb), where the limb is at least 1.8 thick (half width) and bare (at
    most 8 leaves round a bird's body), the flattest samples 24 apart: the olive's fork (the crotch
    where its right scaffold limb leaves the trunk) and two on that limb (`OLIVE_LIMBS`), the
    pine's lower limb (`PINE_BRANCHES`; its other branches are steep, thin, in the needles or in
    the fade), each at its tree's foot scale (the pine's trunk is too steep to stand on);
  - `jar` ×2: the pithoi's rims (`JARS`);
  - `rock` ×3: the splash boulders' dry crowns (`SPLASH_ROCK_SHAPES`, its `columns`), the middle or a shoulder clear of
    the slot on it (the first rock has none clear);
  - `ruin` ×4: the architrave's top, the two broken columns' slanted tops, the fallen drum, at
    `TEMPLE_SCALE` 0.13;
  - `boat` ×3: the mast top and two level rail stretches (`CAIQUE_SHAPES`), at `CAIQUE_MEASURE`
    0.09, `carrier: 'caique'`;
  - `crown` ×3: the far pines' crown tops (`PROMONTORY_PINE_SHAPES`) the olive does not hide, at
    `TEMPLE_SCALE`;
  - `ledge` ×92: the goats' six ways (`GOAT_TRACKS` in `shapes.ts`, GK6) cut into stretches about
    10 long, `<way>-<k>` west to east, split at the deep fissures where the beds step:
    `cliff-top-west` (the cliff top's edge between the drum and the olive), `ledge-west-1…3` (hard
    beds 4, 5 and 6 under it; the lowest runs out under the temple to the point, above the sea's notch),
    `ledge-east-1`, `ledge-east-2` (hard beds 4 and 5 east of the olive, to the right edge). The
    rock painter lays an unbroken lip along each bed way, so every stretch is a painted ledge; a
    goat's height above each is clear of the olive's crown, the stylobate and the cliff-top tree
    slot's box. At `TEMPLE_SCALE`. Until GK6 these were seven points 45 % down the face, placed
    without reading the painting (one stood on the stylobate).
- `w.ground` (24): `walk-{top,middle,lower}-{west,mid,east}` (each terrace's gravel walk between
  the wall above and its beds, either side of the path, the olive and the jar); `path-foreground`,
  `path-lower`, `path-middle` (on the path's middle); `beach-west`, `beach-east` (the shingle);
  `scrub-shore-*` and `scrub-<x>` (under the shoreline's clumps and the phrygana, shrunk onto the
  land).
- `w.walls` (7): `wall-top`, `wall-middle`, `wall-lower` (where they stand full height) for the
  lizard and the gecko; `splash-1…4` (each splash rock's front from its top's edge down to the
  water) for the crab.
- `w.regions` (8):
  - `shallows`: the sea nearer the shore than the turquoise's edge, right of the pine and left of
    the steps, below the caique, down to the foam; the splash rocks and shore boulders are holes;
  - `pool-1…3`: `POOL_WATER` (the rim is the outline);
  - `bay` (a far stage): far out under the far hill, left of the low suns' glitter path, above the
    caique, right of the pine; scale 0.01 → 0.04, the sea plane's (`seaScale`);
  - `sky-cove`: the open sky right of the pine, 14 above the skyline and the architrave;
  - `bark-olive`, `bark-pine`: bands along the painted trunks, 0.6 of their half width either
    side (off the flanks), at each tree's scale.
- `w.carriers`: `caique` (pivot `CAIQUE`, the waterline centre). At rest until the motion task
  writes its pose (ADR 0373).
- `w.stands()` (3): in the shallows a few units off the beach's waterline (x 130, 320, 545), 50
  from every water and beach slot, off the splash rocks.

**How a creature task uses them.** Perches by kind, as in the oasis; draw at `p.scale ??
w.perspective(p.y, p.x)`, and on a carrier at `carried({ x, y }, w.carriers[p.carrier])`.
Region dwellers pick a region by kind, stay `inRegion`, and draw at `regionScale(r, y) ??
w.perspective(y, x)`. The cat: `wall` perches, `walk-*` and `path-*`; the gull: `boat`, `rock`,
`ruin`, `sky-cove` and the `shallows`; the cicada: `bark-*`; the lizard and the gecko: the `wall-*` faces; the
crab: the `splash-*` faces and the `pool-*` rims; the thrush: `ruin`, `wall`, `ledge`; the goats:
`ledge`; the tortoise: `scrub-*`, `walk-*`, `path-*`; the damselfish: `shallows`; the owl: `branch`,
`wall`, `crown`; the octopus: `pool-*` (not the shallows: their stones stand inside the sea's clip, so
it would draw over them); the dolphins: `bay`. `stage: 'coast'` in the
def's `show` puts the creature on the coast stage (default `COAST_STAGE`: x 120, y 220, 960 × 680).

### Ground creatures (ADR 0381)
Creatures on the ground keep off each other through `creatures/lib/ground.ts`: `GROUND_ROOM` (the
kinds and the room each keeps: cat 14, tortoise 13, goat 16, green lizard 8, rock crab 8 (6 before the crab grew, devlog 220), world
units at perspective 1), `groundBodies(w, self)` (the others in sight, where each is and where it
rests by its `spot()`, with its room at its depth), `groundFree`, `blockerOn` (the nearest one in
the way) and `stepsRound`. A creature that walks between places never settles where `groundFree`
says no, never sets off on a way `blockerOn` finds blocked, and reacts to one close ahead (the cat
stops, looks and steps round or gives up; the tortoise stays put). A new ground creature adds its
room to `GROUND_ROOM`. Birds keep using `heldSpots`.

## Layers and depth
| Creature | Layer | Notes |
|---|---|---|
| koi | `underwater` | clipped to the water; crisp/warm near the surface, blurred/cooler deep |
| striders, floating leaf, ripples, heron reflection | `waterSurface` | clipped to the water |
| small birds on a perch, frog, standing heron | `entities` | depth = the supporting rock / stone / ledge / pad base y (+ε) or the heron's feet y |
| dragonfly, butterflies, bees, birds in flight, swallows, heron in flight, falling leaf | `air` | |

Birds on a rock use the rock's base y (+1) rather than their feet y, so they draw in front of the
rock entity they stand on (feet are on its top, which is above its base). On a ledge the depth is
the edge's y (+1).
- `dipper` (waterfall) on a perch or in the water → `entities` (depth: the perch's, or `max(rock depth, y)` in the water; clipped above the waterline), the part below the waterline and the whole bird when under → `underwater`, in flight → `air` (devlog 77).
- `damselfly` (waterfall) flying and perched → `air`, like the butterflies (devlog 79).
- `iwana` (waterfall) → `underwater` (clipped to the water; the crisp and the deep copy mixed by depth in one cell of the frame's sheet, its shadow on the bed under it).
- `sawagani` (waterfall) → `entities` (depth: its stone's base y + 0.5 when out, − 0.5 going to or from its den behind the stone's foot).
- `kajika` (waterfall) on a stone and in a hop between stones → `entities` (depth: the base of the stone it is on or making for + 0.5), a leap into the water or a climb out → `air`, swimming → `waterSurface` (head and eyes) over `underwater` (the body's deep copy), hidden under a stone → nothing.
- `iwatsubame` (waterfall) flying, clinging at its cup and the cups → `air`.
- `firefly` (waterfall) → its light on `lights` (after the light plate, ADR 0280: paper under the night), its body on `air` (only in close views).
- `yamasemi` (waterfall) on its perch → `entities` (depth: the perch's + 1); hovering, plunging, under and emerging → `entities` at the plunge spot's depth (clipped at the surface); in flight → `air`; its plunge rings → `waterSurface`.
- `bunting` (oasis) on a wall coping, the rim or a stone → `entities` (depth: the perch's); in flight, arriving and leaving → `air`.
- `dove` (oasis) on a frond, a wall coping, the rim or a plot → `entities` (depth: the perch's + 0.5, or its feet y + 0.5 on a plot); arriving, between places and leaving → `air`.
- `dropwing` (oasis) on a post, stone, rim or coping → `entities` (depth: the perch's); sallying, chasing, arriving and leaving → `air`.
- `cat` (coast) on a coping, a terrace walk or the path → `entities` (depth: its feet's y + 1; in a jump the lower end's + 1, so it passes in front of the wall face it jumps).
- `goat` (coast) the band on the promontory → `entities`, one depth for the band (the lowest goat's feet y + 0.5; the ledges lie at 327–441): behind every terrace plant (their feet are 540 and lower) and in front of the cliff-top tree slot (306), whose box no way enters; coming over or going back behind the cliff top it is clipped to above the edge.
- `gull` (coast) on the caique, a splash rock or the temple → `entities` (depth: the perch's + 0.5; on the boat drawn where the carrier puts the perch, tilted with it); afloat and pattering off the water → `entities` (depth: its y + 0.5; clipped at the waterline over a faint reflection); flying, soaring, arriving and leaving → `air`.
- `cicada` (coast) on the bark → `entities` (depth: the trunk's foot, the bark region's lowest y + 1, so a plant in front draws over it); flying between trees, arriving and leaving → `air`.
- `rock-crab` (coast) on a splash rock's face or a rock pool's back rim → `entities` (depth: the rock's waterline + 3 for a splash rock, the pool's middle for a rim; hidden in its crack it draws nothing).
- `rock-thrush` (coast) on the temple, a coping or a cliff-top ledge, or on the ground after a drop → `entities` (depth: the perch's; on the ground its feet's y + 1); flying in, dropping, flying back, moving and leaving → `air`.
- `green-lizard` (coast) on a terrace wall's face or coping → `entities` (depth: the wall's foot + 1; hidden in its gap it draws nothing, half in a gap it is clipped at the gap).
- `scops-owl` (coast, night) on the olive, a pine branch or a wall coping → `entities` (depth: the perch's, so it draws over the painted tree and its leaves; plants in a bed in front of a coping draw over it); flying in, swooping to another perch and leaving → `air`.
- `tortoise` (coast) on a terrace walk, the path or in the scrub → `entities` (depth: its feet's y + 0.5; the beds' plants in front of the walk draw over it).
- `octopus` (coast) → `underwater`, under the scene's water layer (the pool's rings and the light plates tint it), clipped to its pool's visible water (the rim's inner edge, `RIM`): whatever passes the rim is under the rock. Its shadow on the floor shows only while it crawls.
- `damselfish` (coast) → `underwater` (in the shallows, under the swell marks, the mirrored sky and the light plates; every plant sprite draws over it): the shoal's shadow on the bed, then the fish lifted over it by their height in the water.
- `dolphin` (coast) → `waterSurface` (in the bay, clipped to the sea): each body clipped at its waterline, over the swell marks and under the light plates, so the phase tints it; rings and splashes there too. Under every plant sprite and the caique, which it never comes near.
- `sahara-frog` (oasis) on the coping or a tread → `entities` (depth: the seat's + 0.5; on a tread clipped at the waterline over a faint copy); a plop or a climb → `air`; afloat, surfacing, diving → `waterSurface` (head and sacs) over `underwater` (the hanging body's deep copy); under → `underwater` (a dim gliding shape).

## Creatures and behaviour
| Kind (Japanese unlock id) | Behaviour |
|---|---|
| `strider` (striders) | resident ×3 (reduced: 1). Rest 1–6 s with tiny twitches, then a rowing burst that glides to a stop (exp. friction), choosing a heading away from the shore and other striders; a faint ring per burst. Moves in the pond plane, contained with a margin. Variant `margin` (the waterfall): starts and keeps near the edge. |
| `leaf` (leaf) | drifter, occasional. See-saws down from above the pond (swing settles before landing), lands with a ring, drifts on a noise current for ~1 min, soaks away. Variants `katsura`, `maple`, `green` (its three tints). |
| `dragonfly` | visitor. Darts in from off-screen (critically damped spring), hovers 1.5–5 s with the faintest drift, darts a short way, sometimes dips to touch the water (ring), leaves. Wings a flickering blur sprite over glassy wings. Variants `shiokara`, `aka`, `ochre`. |
| `koi` (koi-1/2/3) | resident, one per unlock. Wander targets ahead-ish in the pond plane, rate-limited turns, look-ahead shore avoidance, separation from other koi, glides on spread fins; depth drifts slowly and now and then rises near the surface (a "kiss" ring) and sinks. Body = painted strip cut into 9 segments laid along a trail-following spine + a travelling swim wave, flowing caudal fin with lagging sweep, long paddling pectoral fins; composed at full opacity in a scratch canvas, then laid down faded. Varieties by seed: Kohaku, Yamabuki ogon, Sanke, Showa, Asagi. |
| `butterfly` (butterflies) | visitor (cabbage white 65 %, swallowtail; variants `white`, `swallowtail`). Erratic: heading wanders on a noise field around the way to a flower, bobbing lift per downstroke; swallowtails glide between flap bursts. Lands, wings slowly breathe open/closed, visits 2–4 flowers (nearby ones likelier), drifts away. |
| `bee` (bees) | visitor, 1–2 staggered. Zips with a slight weave, hovers in front of a bloom, settles and crawls, short hops to nearby blooms (4–9 visits), leaves. |
| `bird` (small-birds) | visitor, wagtail or sparrow (variants). Bounding flight on a cubic path (flap bursts / folded glides), lands on a free perch (`choosePerch`: wagtails prefer rocks, sparrows stones), then hops along the perch, pecks, turns, stands; wagtails pump the tail; flies off after 16–45 s. |
| `frog` | resident once `frog` unlocks (a water plant and 10 finished plants) **and** a lily pad exists (a water species in a water slot). Sits on the pad, throat pulses with breath, sometimes turns; every 240–700 s (`frogDive`) crouches and hops into open water (big ring), stays under 30–90 s (`frogAway`), climbs back. |
| `swallow` (swallows) | visitor group of 1–3 sweeping one swooping cubic across the sky band, flap bursts and swept glides. Not in reduced motion. |
| `heron` | rare visitor. Slow wingbeats in (the wing foreshortens through edge-on as it beats), glides down to a wading spot (the scenery's stands, or the far edge of the pond clear of boulders, pads and far-bank plants: `heronStands`, cached), stands 1.5–4 min: slow neck drift, craning forward, a rare step; crouches and leaves with slow beats. Faint reflection. |
| `dipper` (waterfall: dipper) | resident ×1 by day (`resident` 0 at night: it flies off down the stream, back by day; on its perch from the start). Bobs in bursts of dips (legs bend, tail flicks), blinks a white eyelid; every 10–30 s it dives (walks down its rock to the water's edge, wades, sinks, 5–12 s under to 24–70 units on, emerges, floats, flies off), flies low and straight to another perch (rocks 4×, ledges 1×), or (rarely, after 90 s) goes away down the stream for 25–70 s. Only in `w.pond.world` and `w.water.moving`, never in the foam. |
| `damselfly` (waterfall: damselfly) | visitor, 1–2 (a pair: male green, female bronze), diurnal, gap 80–200 s, stay 60–130 s. Flutters slowly and low (6–20 units) over the stream and the pool's margin (`waterPoint`: never the foam, 40 units inside the view), on visible wingbeats with a downstroke bob. Perches on wet rocks and plant heads near the water (`perchSpots`, never ledges) with its wings closed over its back, opening them slowly now and then; after 4–14 s it sallies out over the water and back to the same perch (50 %), moves to another, or patrols. Keeps off perches a bird holds and flies off when one lands beside it. Side view; four wings from one sprite through `wingAxes`. |
| `iwana` (waterfall: iwana-1, iwana-2) | resident, one per row: the char (`iwana`) and then the yamame (`yamame`; `nextVariant` gives the garden's row variant with the fewest fish). Holds a station in the pool's tail (15–50 % up from the outflow toward `scene.falls.foot`, `poolAxis`), nose into the current, sculling, the body clear of the rocks; two fish a body length apart. Every 5–16 s it darts aside 0.3–0.75 body lengths, pauses and drops back facing the current, or (12 % by day) rises to sip with two rings. In the evening rise (20 min after nightfall) 2.4 × as active, 1.4 × at night; stays at night. Only in `w.pond.world`, never in the foam. Seen from above with a blurred shadow on the bed. |
| `sawagani` (waterfall: sawagani) | resident: one by day, two after dark (one in reduced motion); each lives under its own wet stone at the waterline (`crabHomes`: a door in the water or within 12 units of it, in view, 8 units off the foam). Sidles out from behind the stone's foot with stops, forages on the stone's lower face and foot (30–90 s at night, 8–20 s by day, its first outing always long), picks at the moss with one claw at a time, now and then raises the big claw, sidles sideways to another spot, goes back under. Freezes when a heron, kingfisher, dipper or wagtail comes within reach, or when a close view comes to rest (the art resolution rises), then scuttles home if the bird stays. Never in the foam. Front view; red-brown, or a rare blue-grey morph (`blue`). |
| `kajika` (waterfall: kajika) | resident ×1, day and night (on its stone from the start). Sits flat on wet stones in and by the water (`kajikaSeats`: the rock perches and the boulders with their foot in or by the water, never ledges). Sings in bouts of 6–12 notes that quicken into a trill: the head lifts on straight arms and a pale throat bubble swells with each note. Bouts every 3–9 s in the 20 min after nightfall, 7–22 s at night, 30–100 s by day, and soon after it settles on a stone. Every 45–130 s at night (80–220 s by day) it hops to a stone within 64 units, or leaps in at the stone's foot with a splash ring, swims head-up on the water and climbs out on another; by day it sometimes hides under a stone for 40–110 s. Freezes (no song) when a dipper, wagtail, heron or yamasemi comes near, dives and hides when one comes close. Keeps 22 units off other creatures' `spot()`/`perchPoint()` and gives its own `spot()`. Only in `w.pond.world` and `w.water.moving`, never in the foam. |
| `iwatsubame` (waterfall: iwatsubame) | drifter by day (scheduled, not counted against the visitor cap), a loose flock of 3–7 (2–3 in reduced motion), gap 110–280 s, stay 70–150 s. Swirls in arcs along the cliff face (`cliffFace`: the ledges and the falls, inside the view) round a slowly drifting centre and down through the falls' spray, with now and then a tight loop; every 6–20 s one darts up under a ledge to its mud cup (`nestSites`: 1–3 cups under most ledges), clings 0.7–2.6 s and drops away (at most two at the cups). Rolls edge-on in hard turns and comes out showing its dark back and white rump (70 %) or its pale underside. Leaves one by one at the end of its stay, and by itself at nightfall, up over the skyline. Plan view; wings and body apart so a beat foreshortens only the wings. |
| `firefly` (waterfall: fireflies) | night-only drifter (not counted as a visitor), one swarm a night of 9–16 lights (5–8 reduced), one creature. The lights come on one by one, drift slowly (4–9 u/s) and low (5–20 units) over the stream and within 60 units of the pool's edge, never over the foam, and land on the bank grass, low on plants by the water and on the wet rocks' moss (never ledges or the cliff). Each flashes on the eastern Genji's slow ~4 s rhythm (swell, fade, dark) and a Kuramoto pull brings them into step (order about 0.8). Resting ones glow faintly between flashes. At daybreak or when the stay ends they go dark one by one. Reduced motion: slower and gentler, never dark. A light is a paper-white core in a graded yellow-green bloom on the `lights` layer; the body (black, red-orange pronotum) shows only close. |
| `yamasemi` (waterfall: yamasemi) | rare visitor by day (gap 1100–2200 s, stay 150–300 s, one at a time; leaves at nightfall). Comes in fast and low up the stream from off the view and swoops up onto a high rock over the still water (`yamasemiPerches`: rocks with their foot by the pool, shelves overhanging it 120 units or more from the falls; high ones likelier, the falls-foot rock in the spray less; free and in-view ones first, else it shares the roomiest boulder at its far end). Faces the pool, raises and lowers its shaggy crest, bobs its head in bouts, peers before a hunt; every 9–26 s it hovers 46–72 units over a spot in the still water (16 in from the edge, never the foam, never on a boulder; `plungeSpot`), plunges bill first with a splash and big rings, comes up (45 % with a small fish it beats and swallows on the perch) and goes back. Leaves fast and low down the stream. Side view; sumi bars on reserved white. |
| `bunting` (oasis: house-bunting) | resident pair by day (a cock and a duller hen; 0 at night: each finishes its act and flies off the view, and they fly back in the morning). Perches on the wall copings, the basin rim and the stones (`buntingPerches`: `wall`, `rim`, `rock`), a free one 40 units inside the view first, near ones likelier (`choosePerch`); never one another creature holds (`heldSpots` within its spread + 12). On a perch: hops 3–8 units, pecks 1–4 seeds with quick head-bobs, drinks at the long rim stretches (1–3 sips, a lean down and the bill lifted), looks, turns, flicks its tail; every 7–20 s a short dip to another perch, bounding (bursts of beats, shut-winged glides). Side view; cinnamon body, grey streaked hood, plain rufous wings, no bib or bars. |
| `dove` (oasis: laughing-dove) | visitor by day, alone or a pair (group 1–2, gap 150–340 s, stay 90–170 s; leaves at nightfall). Settles on palm fronds (at the palm's `scale`), wall copings, the near and far basin rim to drink (`drinkPerches`), or a `w.ground` plot (`choosePlace`, weighted by kind, in view first), never within 30 units of a spot another creature holds (`heldSpots`); gives its own `spot()`. A pair comes in from one side and lands side by side; the leader moves on every 10–24 s and the mate follows. On a perch: rests, looks, shuffles, bows and coos in bouts (the mate bows back); on a plot: the nodding walk and pecks; at the rim: stands on the coping's water edge and holds its head down in the water 3–6.5 s (rings at the bill). Takes off with a clatter (deep quick beats, steep climb), flies in bursts and bowed-wing glides, lands with a flutter, tail fanned. Side view; pinkish-buff head, chequered cinnamon neck patch, blue-grey wing panel, rufous back, white-cornered tail. |
| `dropwing` (oasis: violet-dropwing) | visitor by day (gap 90–220 s, stay 90–200 s; 78 % a male, else a duller female; a second visitor is a rival male 6–30 s later). Perches on the sluice-gate posts, the stones, the basin rim and the wall copings within 60 units of water (`dropwingPerches`: `post` 3, `rock` 2, `rim` 1, `wall` 0.7, near ones likelier, a free one 30 units inside the view first; never one another creature holds), still, wings drooped forward and down; a third of its perch spells in the obelisk (abdomen raised 0.75–1.25 rad). Every 3–11 s it sallies: 1–3 fast darts over the basin or a channel within 18–85 units with a short pause at each, then back to the same perch (68 %) or one within 200 units. A male chases a rival male within 110 units of its perch for 2.2–4.5 s; the rival takes a perch well away or leaves. Side view; magenta body with a bluish bloom, red-violet eyes, clear wings with red veins and amber bases. |
| `cat` (coast: island-cat) | resident ×1 by day, there from the first visit, unannounced (`resident` 0 at night). Lives on a map of its own (`catMap`, cached per garden): the `wall` copings and the `walk-*` and `path-*` spots, read by name (`terraceOf`), every stroll 22 units clear of the planting slots, the jars and the olive's trunk, and every place it lies or sits 40 units clear (`rest`). Strolls go along a terrace (or down the path's steps); a jump goes between a coping and the terrace below it. Dozes 50–140 s (the first 25–60 s) in a loaf on a coping or curled on a walk (curled more often in the olive's shade: `walk-top-*` near the trunk), breathing, an ear flick every 5–14 s, the tail tip every 4–11 s; wakes, does the front stretch and its follow-through (3.2–4.4 s), then sits (slow blinks, the head following a bird or butterfly within 260 units in front of it), washes a paw, dozes again in place or strolls (30 units/s on the ground) to a free coping, the shade or another walk within 520 units and one jump (`chooseRest`: weights coping 0.55, shade 0.3, other walks 0.15, in view first, never within 30 of a held spot or a ground creature, and never behind a planted plant: `plantCovers` in `lib/ground.ts` reads each flowering plant's span, top and foot from its flower target and slot, and `hiddenByPlant` drops a place whose feet are behind one and under its top, devlog 228; `restX` does the same along a coping). Crouch, leap on an arc that clears the higher end, land; arriving it may turn round, sits, then settles. At nightfall it turns to face the sea and sits for 45–90 s (`dusk`), then strolls off along its terrace to the landward edge; in the morning it walks back in. A morning before it has gone keeps it (`stay`). Gives its `spot()`. **The walk** (devlog 212) is a jointed rig side-on, a sprite a bone (shoulder, elbow, wrist, paw; hip, knee, hock, paw: `legJoints`, two-bone `ik2`, elbows folding back and knees forward): a lateral sequence with diagonal couplets (`GAIT.touch`: near hind 0, near fore 0.27, far hind 0.5, far fore 0.77; each foot down 60 % of a cycle), each hind landing in the print its fore has just left. A paw down sweeps back exactly as far as the body goes (`walkFoot`) and the phase advances by the ground walked (`stride` 33.6 units a cycle, a little under one a second), so nothing slides; the shoulders and hips rise over the planted foot, the shoulder blades slide with the forelegs, the head stays level, the tail is up and sways with the stride; round a corner the stride's heading swings over a few frames. **Toward or away from the viewer:** the ground is foreshortened (`GAIT.depth` 0.45: a walk at the viewer covers less picture at the same pace), and a way mostly in depth (`viewFor`: |dy|/0.45 over 1.35 × |dx|, held down to 0.9) is walked in a front view (face and chest, the forelegs as columns, the hind feet behind, the tail up behind the back) or a back view (the head over the shoulders, the rump, hind legs with the hocks and the pads as a foot lifts, the tail up to one side), with their own stride from the same `walkFoot`. It turns before it sets off (0.45 s: the old view narrows to a third, the new one opens out), and back to side-on before it sits; a turn round side-on goes the same way (`flipTo`). **Changes of pose are drawn** (`changeFor`, `inBetween`): rig to rig, 0.3 s of eased joints; to or from a painted pose (sit, loaf, curl), 0.6 s of joints through the rig pose that meets the painting's outline (`RIGS.sit`, `.loaf`, `.curl`) with a 0.14 s dissolve only where they meet; painted to painted (sit to loaf), 0.9 s through the rig. A walk waits for its change and its turn. **The front stretch** is rigged (`RIGS.bow`, `stretchPose`): both forelegs out along the ground with the toes spread, chest down, rump up, the tail up and curved, pressing a little further; then the follow-through (`RIGS.reach`), the long back stretch with a hind leg trailing on its toes, and back to standing. **Other ground creatures** (`lib/ground.ts`, ADR 0381): it never settles on where one is or rests, never sets off on a way through one (`blockerOn`), and walking, when one is close ahead, it stops 0.8–1.8 s to look (`wait`), then steps round it side-on on its walk's ground (`stepsRound`, `walkable`: two steps beside it, behind or in front) or gives the stroll up and sits. Drawn at 1.2 × life (`CAT_K`) so its outline reads at the overview. Coat from the garden's seed: ginger and white, tabby and white (near ear tipped), black and white. |
| `gull` (coast: gull) | drifter by day (not counted against the visitor cap; gap 260–520 s, first 10–40 s, stay 220–440 s, one a visit, at most two at once: one bird for long spells, now and then a second). Comes in high from the side nearer its place, gliding, and takes the caique's mast top first when it is free and in view (75 %). Places (`choosePlace`, each kind's weight shared among its options: boat 0.34, rock 0.2, ruin 0.2, float 0.26; in view first, `12 + 30 × scale` off any held spot, 110 off any heron): the `boat` perches (mast top, rails; it rides the carrier and tilts with it), the `rock` perches and the `ruin` perches where its whole body clears every planting slot (`gullPerches`, `standX`: half a length either side of its feet and its height above, so in practice `rock-4` (the other splash rocks carry a slot under its body), the architrave, the broken columns and the drum), and the water (`floatSpots`: the `shallows` region on a 12-unit grid, 14 in from its edge, 18 off its rocks, 58 from every slot and heron stand). Stands 45–110 s (the first 70–150 s), afloat 35–85 s: mostly still, a look about, a shift of the feet, preening the back or the breast, one wing and leg stretched down and back, every 40–110 s the long call (bows, throws its head up with the bill open, brings it down; silent: the sound bed has its own gull), a turn. Then flies on with slow deep beats (2.3 a second, in bursts of 2–5) and long glides (1.6–4.2 s), 35 % of flights first circling 1–1.8 times over the cove on set wings (`soarCircle`, inside `sky-cove`, scale 0.24–0.34); glides in to land, wings raised and legs down. Off the water it patters 1.1 s with quick beats and a ring at each step. Afloat it drifts on the swell with a ring now and then. Moves off when a heron comes within 110 units; leaves at the end of its stay or at nightfall (it watches `w.mode.night` itself: the sim sends drifters nowhere) out over the sea. Gives its `spot()`, so small birds keep off its perch. Drawn up to 1.4 × life when very far (`gullScale`, continuous in the scale) so a fleck on the mast still reads. Side view; flight in a three-quarter view from below, both wings showing (arm and hand foreshortened apart: `wingsAt`). |
| `goat` (coast: goats) | drifter by day (not counted against the visitor cap; gap 700–1300 s, first 40–180 s, stay 200–380 s, one band at a time; leaves at nightfall itself, as the gull). One creature is a band of two or three (`bandCoats`): a black nanny leads, then a kid (70 %) or a tan nanny, and the pied billy with a beard and the bell (an ochre dot; silent, the sound bed has the bells). Lives on its own map (`goatMap`, cached per garden): the `ledge` stretches joined by name into ways, hops where two ways come within 30 units (about 1.9 m), ranges of ways joined by hops: the west (the cliff top and three ledges) and the east (two ledges). A visit takes a range in view (all of them at the overview, so the studio's crops and a zoomed view get one they show), the west 3 times in 4 (weights 1.6 : 0.5). In: over the cliff top (each goat walks up from behind its edge, clipped above it, so the head shows first) or along a ledge from off the right edge, one after another 2–4.5 s apart. Moves in single file (`route`: fewest hops; whoever is nearest the spot heads the file, so none passes another; a goat held up by one ahead waits up to 3 s, then squeezes past) at 0.55 m/s in bursts of 1.4–4 s with pauses of 0.4–1.8 s, a hop of 0.62 s between ledges; the kid skips now and then. At a spot (in view first) each goat grazes nose down, looks up with ears pricked, browses high, stands, or turns about; in the west, 3 moves in 10 go to the point under the temple, where the head of the file stands looking out to sea for 45–90 s; of the others, 3 in 10 go to a far pine on the cliff top, where the head rears on its hind legs into the crown (`map.pines`: crown perches over the cliff top within 28 dm), and about one in five is a rest: most of the band lies down for 55–110 s (the fauna world has no hour, so the midday rest is any time). Leaves after its stay or at nightfall, back the way it came (a goat not yet in sight goes at once). Gives its leader's `spot()`. Summoned by hand with `sprout.fauna.spawn('goat', n)`, `n` 2 or 3 the band's size. Never on the terraces, the temple, the olive's crown or the cliff-top tree's box (`goat.test.ts`, `wildlife.test.ts`). Side view; painted at the far measure (`S0` 0.13) and drawn at 0.6 of it (`GOAT_K`, devlog 228: life size against the temple's 6 m columns stood a goat half as tall as a far pine, which the painting draws smaller than the columns imply): about 10 units long and 10 tall, a tenth of a tall column and a sixth of a far pine; the gaps in the file, the skip, the rise over the cliff top and the walk's stride scale with it. |
| `tortoise` (coast: tortoise) | drifter by day (gap 300–700 s, first 20–60 s, stay 700–1300 s, group 1–1.2: a pair about one visit in four, max 2; not counted as a visitor). Lives on a map of its own (`tortoiseMap`, cached per garden): the `walk-*` places of each terrace and the level path (`path-middle`, `path-lower`), read by name (`levelOf`), and the `scrub-*` clumps, each given the level of the walk it joins without crossing a `wall-*` face. Every place and way keeps 22 units off the planting slots, the jars and the olive's trunk; where it stops it stands 30 units to the side of any slot in the bed in front (`besideOf`), so no plant stands over it. Ways are side-on (they climb or drop at most half their run; the scrub links 0.65): it never walks at the viewer. One terrace for the whole visit, from its seed (one with a scrub in view first); a pair shares it. Comes out of a scrub (fades in drawn in, then the head and legs come out), basks 70–150 s with neck and legs stretched and its eyes mostly shut, then plods 1.5–3.5 body lengths (4.2 units/s, surging with each step; onward likelier) and stands 30–90 s, or grazes 14–32 s with the neck stretched down at the scrub's edge or beside a flower in the bed in front (`greeneryAt`), turning to face it first. After 300–520 s of activity the heat sends it into the nearest scrub on its terrace to doze 180–360 s (neck half in, eyes shut), then out again. At the end of its stay or at nightfall it plods to the nearest scrub and tucks in (fades out): never seen at night. A turn round goes through a front view (2.6 s). Withdraws head and legs into its shell when a cat moving (`walk`, `crouch`, `leap`, `land`) comes within 70 units or a heron, gull, stork or goat on the ground within 60–130 (`TORTOISE_THREATS`), stays in 6–14 s after the last threat, then peeks out. Gives its `spot()`; keeps 26 off held spots and off where any ground creature stands, and stays put rather than plod through one (`lib/ground.ts`, ADR 0381). Poses ease toward each mode's targets (no cross-fades); each pose is composed once into a small canvas (redrawn only when it changes) and drawn with one `drawImage`. Drawn at 1.2 × life (`TORTOISE_K`). Side view; the shell lit from the world's left whichever way it faces. |
| `rock-crab` (coast: rock-crab) | resident: 1 by day, 2 after dark (1 in reduced motion); `needs` a `splash-*` face. Rocks (`crabRocks`, cached per garden): each `splash-*` face as two rows, the crown's front lip (1.5 above its top edge) and the waterline (3.5 above its foot, 2 before the crab grew; its runs keep the shell on the rock, only hiding takes it round an end), and each `pool-*` region's back rim (the outline above its centroid, 7.5 and 3 units out: 6 and 1.5 before the crab grew); the lip only within 4 units of the rock's `rock-*` perch, which the places put clear of the slot (splash-1 has none, so its crab keeps to the waterline). A crab holds one rock (in view when it can, not another crab's). Starts hidden at a rock's end, then quick sideways runs (3–12 units at 26 u/s × perspective, sometimes climbing between the rows), stops (0.6–3 s), feeds (3–9 s, the claws picking in turn at 2.2 Hz) or, one stop in five, waves a claw (1.3–2.4 s: one claw raised up and out past the shell's front corner, swung at 1.7 Hz, lowered; `wavePose`); a swell's foam washes over it at the waterline every 6.5 s. A gull (80), heron (160), cat or goat (90), tortoise (40), thrush or hoopoe (50), octopus (45) or owl (60) within reach freezes it flat for 0.4–1.1 s, then it darts off the rock's nearer end at 60 u/s (round the back) and stays hidden 6–15 s, and until the threat is gone. After 60–180 s on a rock it leaves the same way and comes out on another. **A plant on its rock** (devlog 228): the splash rocks are narrower than a plant, so a plant whose foot is on a rock's crown (`plantOnRock`, from `plantCovers`) has the crown and its lip, and the crab keeps to the waterline of the seaward face in front of it: no lip, no climbing, coming out at the waterline. Where the plant also hangs down over the waterline (a tenth of its height below its foot, half a crab either side) that stretch is the plant's too, and the crab keeps to its side of it (`crabRoom`: runs and the dart round the end stay on that side) and comes out from the free end; a new rock is one with room left on its waterline when there is one. On a pool's back rim, a water plant in the pool (`w.pads`) stands in front of part of it (`padOnRim`: within 0.9 of its pad's radius, up to 0.8 of it above its foot); the crab keeps to the rest of the rim the same way. Art (`paintRockCrab`, one `ArtCache` entry): from above and in front, a square dark olive-brown to green-black carapace with pale yellow marbling (broken wavy lines and a few faint blotches), the dark eyes on short pale stalks in the front corners, eight red-brown legs in three gait frames, one dark purple-brown claw with pale tips drawn mirrored (a waving claw is drawn over the shell, a little larger), a soft shadow and the swell's foam; 5 `drawImage`s a frame (6 under a swell). `ROCK_CRAB_SIZE` 11 units (about 3 × life, up from 8 in devlog 220: the eyes and marbling read in the close view, and the whole crab with its legs is under half of the shortest splash rock's waterline; its `GROUND_ROOM` 8). Studio `fauna-rock-crab-close/portrait`, `/wave`. devlogs 203, 220. |
| `green-lizard` (coast: green-lizard) | resident: 1 by day, none at night; `needs` the coast's three terrace walls (`wall-top`, `wall-middle`, `wall-lower`). Homes (`lizardHomes`, cached per garden): each coping perch of those walls (already clear of the flights and the slots) with 34 units either side along its face; a point is `x` along the wall and `v` down the face from the coping (−0.15 on the coping's top, at most 0.75, never at the foot). Starts hidden in the gap at one end of its stretch, peers out head first (1.5–4 s), then straight dashes (6–16 units at 80 u/s × perspective) with stops (0.25–1.1 s) to a basking spot, basks flat and still (6–18 s), and often lifts its head and looks round (1.5–3.5 s, the yellow throat showing). A cat (100), gull (90), heron (160), goat (70), hoopoe (55) or rock thrush (45) within reach sends it in one dash to the nearer end of its stretch, where it slips in head first (the part past the gap clipped) and stays 7–16 s and until the threat is gone; at nightfall it goes in the same way and is gone. A hand `spawn` beside a living lizard is refused (one on the walls, as the owl). Not on the path edge: the path's places are walking ellipses on its middle, shared with the cat, the tortoise and the hoopoe, with no crack to flee into (devlog 220). Art (`paintGreenLizard`, one `ArtCache` entry, repainted in devlog 220, form and pose in devlog 228): from above, in washes laid on a pale yellow-green ground, greyed toward the limestone's light: the green back with soft lost edges leaving a little paler flank, granulating, a pale lit band along the spine, the lower flank in shade with the belly's pale edge under it, fine black stipple and yellow flecks; a neck narrowing behind the jowls; the whip tail about twice the body, green at the root going olive-brown to the tip; splayed legs (upper limb out, the fore foot turned forward and the hind back) with five long thin toes, the hind legs' thigh and toes long, the hind fourth toe the longest; in three frames (at rest a lazy curve, the trunk bowed and the tail swept round to one side, the legs settled one forward and one back; the S one way and the other, the trunk's outer side reaching: `legReach`); the head a separate sprite, a darker green with the frontal and parietal shields, pale lids round dark eyes, flat or lifted with the yellow throat; the cast shadow (the body's own shape and legs, a little down the stone, soft) painted into each body frame and the head's; 2 `drawImage`s a frame. `GREEN_LIZARD_SIZE` 30 units snout to tail. Studio `fauna-green-lizard-close/portrait` (16 px a unit). devlogs 207, 220. |
| `cicada` (coast: cicada) | drifter by day (gap 90–240 s, first 8–30 s, stay 300–700 s, group 1–1.4, max 2; not counted as a visitor; it flies off at nightfall itself). Lives on the `bark` regions (`barksOf`, cached per garden): each band's middle line is scanned every 2 units (`barkSpine`: the midpoint, half width and the way up), and a spot is a tree, how far down (0.12–0.88) and a little to one side, so it sits on the painted trunk at the tree's scale (`regionScale`), head up along the trunk. Flies in from beyond the view's edge in a straight buzzing line (75 units/s × scale, a wobble across the line), then sits quiet 4–14 s and sings 5–16 s in turns (the abdomen throbs and the wings tremble at 23 Hz, aliased by the frame rate into a shimmer; the sound is the coast's sound bed), or, three times in ten, shuffles 2–6 units along the trunk (mostly up) at 1.6 units/s. After 45–130 s on one tree it flies to the other tree (or another spot when there is one tree). A bird within 90 units (`CICADA_THREATS`: gull, swallow, rock thrush, owl, hoopoe, heron, the small birds; any layer) silences it and it flattens to the bark; it stays flat 5–12 s after the last one. Two keep 12 units apart. Dorsal view, head up: broad head with the big dark eyes at its corners, the grey-brown thorax with two dark wedges and the pale cross, clear veined forewings held as a roof with the species' small dark spots on the cross-veins, the abdomen dim under them, a faint shadow on the bark. Three parts, four `drawImage`s. Drawn at 3.5 × life (`CICADA_SIZE` 11 units, as the dropwing), so it reads in the close view and is a speck at the overview. Not on a planted olive or Aleppo pine: the places contract has no plant trunks (only flower heads). |
| `rock-thrush` (coast: blue-rock-thrush) | drifter by day, alone (gap 150–360 s, first 20–60 s, stay 150–360 s, group 1, max 1, and its spawn refuses a second; not counted as a visitor; it leaves by itself at nightfall). Perches on high stone (`thrushPerches`: `ruin` but the fallen drum, `wall` copings, `ledge`), the higher the likelier (weight e^−(y − top)/140) and the temple three times over (ledges 0.15 each, as there are many), never one another creature holds. Flies in from beyond the view on a cubic (150 units/s × its scale, never below 0.4 so a far bird still crosses briskly), stands upright with feet on the perch line, and in turns stands still, flicks the tail up, bobs, turns or sings a phrase of 1.6–3.2 s (the head lifts, the bill parts and opens in pulses, the throat fills; the song itself is the sound bed's). About once in 20 s it drops (a steep dive) to a spot below on the same plane (`dropSpot`: a walk, scrub, a lower ledge or the drum within 260 units, its scale within 60 % of the perch's), snatches for 0.6–1.4 s and flies straight back to the same perch. After 25–70 s it may move to another perch. A cat, goat or heron within 110 units sends it away low off the nearer side, and it is gone. Male only: slate-blue all over (#56647e), darker wings and tail, a long straight dark bill, faint scaling. 25 units (`THRUSH_SIZE`, about 21 cm), drawn at least at scale 0.45 (`minDraw`, about 3.5 × life on the far temple, as the cicada); three body sprites (bill shut, parted, open), legs, tail, four flight frames (devlog 228: broad round-tipped wings, the far wing paler behind the body and the near one in front, up, out and down, and in the glide both held out; the tail fanned and a little shorter in flight, so every frame reads as a bird); three `drawImage`s perched, one in flight. |
| `scops-owl` (coast: scops-owl) | drifter by night, alone (gap 200–500 s, first 20–80 s, group 1, max 1, nocturnal, and its spawn refuses a second; not counted as a visitor; it leaves by itself at daybreak). Perches on the olive's fork and boughs, the leaning pine's branch and the wall copings (`owlPerches`; the scenery keeps them in view and on the wood, ADR 0382), weighted olive 3 : pine 1.5 : wall 1 per group (split over the group's perches), never one another creature holds. Its feet go on the perch line (`seatOf`), 1 up onto the cap stones for a coping. Flies in from beyond the view on a swooping cubic (120 units/s × its scale, never below 0.4), sits upright and in turns sits still, turns its head slowly (2.5–4.5 s), blinks, or calls for 8–18 s (the throat puffs once every 2.6 s; the call is the sound bed's); turning or calling it grows alert (`alert` eases to 1 at 1.2/s, back at 0.5/s: a little slimmer, the tufts half up). After 30–90 s it swoops to another perch (mostly a silent glide, one deep beat every 0.7 s: `flightFrame`). A cat, goat, heron or tortoise within 120 units makes it stretch tall and thin (the tall body laid over the relaxed one as it stretches, 0.72 wide and 1.26 tall, the tufts up, the eyes narrowed to slits) until it has gone. Art (`paintOwl`, devlog 211): a compact bark-grey owl (#8c8072) with a big head running into the body, a pale breast with dark shaft streaks, fine cross-bars and pale bars, folded mottled wings with a row of pale scapular spots and barred primaries, feathered legs and grey toes over the perch, a short barred tail; seven heads turned 0 → 1.75 rad (past the shoulder), the facial disc, its dark side rim, pale brows, the close yellow eyes and the hooked bill laid on the head's round so they slide across and narrow, the crown and nape streaks shared by every turn; a blink head and a slit-eyed head; one ear tuft drawn twice behind the head, sliding round with the turn and leaning out low or standing up (`tuftAt`); a throat puff; three flight frames (wings in a shallow V gliding, up, down; broad fingered barred wings, the face three-quarters forward). A turn draws the step under at full and the next over it at its share (`headBlend`; the face-on head is never mirrored), so nothing pops. 24 units (`OWL_SIZE`, about 20 cm), drawn at least at scale 0.7 (`minDraw`); 4–7 `drawImage`s perched, one in flight. |
| `damselfish` (coast: damselfish) | resident by day: one shoal (`Shoal`, one creature) of 12–20 fish, `resident` 0 at night (it sinks away seaward and fades; a hand-spawned shoal goes at nightfall too). Lives in the `shallows` region on homes of its own (`shoalHomes`, cached per garden): centres on a 10-unit grid in the deeper part of the shallows at their column (10–55 % of the way from the turquoise's edge to the waterline, so over the turquoise, not the pale sand), where a shoal's rim (its fish, their wander and their lift over their shadows) lies in the region and 6 units off its rocks; each home keeps the loosest spread it fits (`ROOM` 1, 0.86, 0.73, 0.6, 0.48), so in a narrow stretch or between plants it hangs closer. Planted water plants (`w.pads`) take the homes within their radius + 4 (`openHomes`, cached per planting); one planted under a hanging shoal sends it to the nearest open home. When they fill the shallows so that no home is clear (six seagrass meadows), it hangs over them (`padsFor` is then empty), drawn under their sprites. Hangs in mid-water (depth 0.35) as one soft cloud, all facing one way (each fish ± 0.16 of the shoal's facing, holding its place with a slow wander), always mostly along the shore: a turn (every 10–26 s, unless it drifts) goes about or a little aside (`turnHeading`) and runs across the shoal from one side (each fish waits 0–0.7 s), the flanks catching the light as they turn (a glint by turn rate). Drifts (55 %) 24–110 units mostly along the shore (`driftTarget`: a straight line of homes) at 6 units/s × perspective, facing the way it goes within 0.7 of the shore. A gull (120) or heron (150) passing over, or the octopus within 60, (distance with y counted half) tightens it to 0.42 of its spread and sinks it to 0.88 (the fish soften and cool, coming down onto their shadow) until 5–10 s after the bird has gone; a bird that stays 6 s sends it slipping away along the shore; a shadow from beyond the view (a boat's, a gull's high over) does the same every 70–200 s for 3–6 s. Then it loosens again (spread back over about 5 s). Art (`paintDamselfish`, one `ArtCache` entry): from above and a little to the side, a blunt oval body in a dark blue-slate wash over juvenile blue flanks, a faint bright line over each eye, small eyes, clear pectoral fins held out, a deeply forked tail in three sweeps (`frames`, softened as seen through clear water), their cool blurred `deep` copies, a glint streak, and one dappled shadow for the whole shoal, drawn at its spread (per-fish shadows doubled the draw calls and cost about 0.5 ms a frame); a fish keeps its body's width and only its length foreshortens. One `drawImage` a fish and one for the shadow (two for a fish while it turns, and for some while it sinks), no `save`. `DAMSELFISH_LEN` 16 units (about 1.4 × a 10 cm adult). devlog 209. |
| `dolphin` (coast: dolphins) | rare drifter by day (gap 1500–3000 s, first 600–1500 s, stay 60–100 s, max 1: a pass in some study sessions, never at night). One `Pod` creature: 2–5 short-beaked common dolphins (3–4 most often; in a pod of three or more, half the time a calf at 0.62 × beside its mother) in a loose line on one track across the `bay` region (`planPass`: its lower part, 40–80 % down, where they read). It comes in at one side and crosses 65–100 % of the bay's width in the pass's time (about a minute), 40 % of passes stopping 15–35 s to mill (each animal drifts about the spot and surfaces either way). Each adult breathes in its own rhythm (every 3.4–6.6 s, ± 15 %), out of step: a roll (`rollAt`: the centre rises on a sine to the surface and sinks again, the body pitched along its path; the leader breaks the surface at once, so the arrival line is true when it is said). Low rolls show the back and the falcate fin; 20 % are high (the beak shows); the last roll of each animal is a dive (it pitches over, the tail stock and flukes lift clear); 30 % of passes (none in reduced motion) have one modest leap (half a length up). The calf rolls 0.2–0.4 s after its mother, the same way. Where the nose cuts back in: a small pale splash and a ring (`REENTRY`). Every roll, ring and splash stays inside the bay at its y (`spanAt`) and 12 units plus its reach off the caique's perches (its mast top rises into the bay's foot); a breath that would not is skipped. At the end of its pass or at nightfall each animal dives and the pod is gone once the rings fade. Size `DOLPHIN_LIFE` 253 units (2.1 m) × `DOLPHIN_K` 3 × the bay's scale: 18–28 units long on the track, at most about two fifths of the caique at the bay's foot (devlog 220: at 1.8 a back was 5–6 css px at the overview and barely there; at 3 a rolling back and its fin read at a laptop's overview, as the thrush and the cicada are drawn about 3.5 × far off). Where a back breaks the water a lip is drawn on the surfacing line (`waterlineSpan`: the stretch of the posed outline above the water; a faint dark line with pale water heaped at both ends, one `drawImage`). The sea's swell (`scenery/coast/swell.ts`) moves crest bands over a flat painted surface and heaves only the caique, so the straight waterline clip agrees with it; a heave as the caique's, at the bay's scale, would be a third of a pixel at the overview. Side view; dark cape (a breath of the bay's haze in its darks) dipping to a V under the fin, the ochre and grey hourglass, pale belly, wet light on the back. Studio `fauna-dolphin-close/portrait`. |
| `octopus` (coast: octopus) | rare drifter by day (gap 1300–2600 s, first 500–1300 s, stay 100–170 s, max 1, and its spawn refuses a second; not counted as a visitor; it watches the night and its stay itself). Lives in the rock pools (`poolsOf`: each `pool-*` region as its ellipse; the visible water is the rim's inner edge, `RIM` 2.6 × 1.8 in), a pool in view first, the bigger likelier, and one without a water plant (`w.pads`) when there is one. Comes out of its den under the far rim (a point past the rim's inner edge, `denAngle` 1.2π–1.8π), fading in as it crosses the edge, and crawls to a spot (`chooseSpot`: its curled arms inside the water, 30 off a crab out on the rim and off a water plant). Sits camouflaged 10–24 s (the first 16–30 s), the idle arm's coil and the mantle breathing; then crawls (50 %: 9 plan units/s, easing in and out, turning as it goes; the first pair feels ahead, the rest stream behind on a travelling wave), feels into a crack (35 %, when the rim is within 1.55 arm lengths: the arm nearest it reaches to the rim's edge, its tip curling this way and that for 3.5–7 s), or sits on. Its skin is four looks blended smoothly (`SKINS`, `skinOf`): stone-grey mottled with papillae up sitting, smooth sand crawling, a red-brown flush now and then (60 % of crawls, 40 % of probes, 0.9–1.6 s), pale frightened; the weights ease at 1.4/s (5/s frightened). A cat (110), heron (170), gull (100) or goat (100) within reach makes it pale and flat at once (arms straight out); if the threat is still there after 1.1–2.4 s it pours into its den (faster, squeezing narrower) and the visit is over, else it settles again. At the end of its stay or at nightfall it crawls home the same way. The rock crab freezes when it comes within 45. Art (`paintOctopus`, one `ArtCache` entry): seen from above, painted in values (a light body with pooled dark edges) and tinted when composed: eight arms as chains of tapered stamps along curves (`armPoints`: a bend, a coil growing toward the tip, a wave), the coiled tips showing their suckers, the web, the head with the eyes' bumps, the mantle, then the skin's tint and camouflage pattern (pale blotches, a dark net, papillae), the gold eyes with a horizontal slit, a wet sheen and the pool's cool tint, all in its own canvas (`composeOctopus`, at most 6 px a plan unit, ten times a second sitting still, thirty moving), laid in the pool's plane at `SQUASH` 0.46 (`placeOctopus`: two `drawImage`s). `OCTOPUS_K` 1.2: about 30 units across sitting. Studio `fauna-octopus-close`. devlog 210. |
| `sahara-frog` (oasis: sahara-frog) | resident: 1 by day, 3 after dark (2 in reduced motion); `needs` only still water. Seats (`frogSeats`, cached): the level near and far rim perches at the water's edge, and the heron's stands inside the basin (the submerged treads, where it sits half under); float spots (`floatSpot`) inside the basin 7 units in, off the stair, near the lilies' pads, in view first; keeps 22 units off other frogs and held spots, gives its `spot()` while seated. Basks 45–120 s by day (15–45 s at night), floats 20–50 s (30–80 s), then by day mostly paddles to a seat and climbs out, after dark mostly stays afloat; plops in at the end of a spell or when a bird comes near (`FROG_THREATS`), swims under 3–9 s and surfaces elsewhere with a ring. After dark it calls in bouts of 4–9 croaks (both sacs swelling), every 3–9 s in the first 40 min after nightfall, 9–26 s later; the others answer. Side view; green or olive-brown, dark blotches, pale ridges and green back line, gold eye. |

**Targets.** Flowers: finished plants whose species has `pollinators`, a seeded point in the top
third of the sprite box (slot position + `size` × `scale` + `anchor`). Pads: water species in water
slots. Perches: by default rocks flagged `perch` (top of the rock, a little dome) and every stepping
stone; a scenery may give its own (the waterfall's ledges: flat, `kind: 'ledge'`). Kinds whose
`needs(w)` fails are not scheduled (no bees without pollinator flowers…).

**Mode.** `night` (the shared daylight's night weight ≥ 0.5 — `FaunaSim.nightSource`, ADR 0141; without a
daylight, or with `setHour`, the local hour in `nightHours` [20, 5)): diurnal visitors are not scheduled and
those present leave; koi, striders, frog and leaves stay. Night-only visitors (`visit.nocturnal`,
the fireflies) are refused by day (`'day'`) and leave at daybreak. `lively` (a session running, not
paused): gaps × 0.75. `boost` (kinds boosted by a row: birds at koi-3): gaps × 0.6. `reduced`
(prefers-reduced-motion): gaps × 3, speeds × 0.6, stays × 1.5, one visitor at a time, one strider,
no swallows.

## Pacing table (`tuning.ts › VISITS`, the Japanese garden's creatures)
| Kind | gap (s) | first visit (s) | stay (s) | group | max on screen |
|---|---|---|---|---|---|
| leaf | 120–300 | 20–90 | 50–90 | 1 | 2 (not counted as a visitor) |
| dragonfly | 100–260 | 15–60 | 25–55 | 1 | 1 |
| butterfly | 80–200 | 20–70 | 35–70 | 1–2 | 2 |
| bee | 60–150 | 20–60 | 30–60 | 1–2 | 3 |
| bird | 130–320 (× 0.6 boosted) | 30–90 | 16–45 | 1–2 | 2 |
| swallow | 240–600 | 60–180 | one pass | 1–3 | 3 |
| heron | 900–1800 | 120–400 | 90–220 | 1 | 1 |

`maxVisitors` 3 (counting individuals). A due visit that is blocked (cap, night, day for night-only
kinds) is retried after 8–20 s, not dropped. Sizes (world units at perspective 1): strider 13, bee 7,
butterfly 24 / 30, dragonfly 30, sparrow 19, wagtail 27, frog 17, swallow 26, koi 56–76 (≈ 45–60
after the pond's perspective), heron 150 tall (≈ 95–110 on the far shore). Sizes were tuned against
the painted scene (boulders 60–150 wide).

## Art
Every part is painted once with the paint engine (`paintSprite` → `createPainter`, washes,
wet-in-wet, dabs, ink lines, clipped wet layers for markings) into a small transparent canvas at
`ArtCache.res` device px per world unit (bucketed to quarters, 1.5–6), and
composed per frame with `drawImage` transforms only — no vector shapes. Koi get `deepCopy` twins
(down/up-sampled blur + cool tint) and cross-fade by depth. Flapping is done with frames
(bee/dragonfly blur sprites, bird up/down/fold, swallow spread/up/swept) or by foreshortening a
single wing (butterflies horizontally, heron vertically).

**Switching gardens** (devlog 261): `resetResidents()` also drops the koi and iwana parts
(`ArtCache.drop`). Each fish is painted by its own seed, so a new garden's fish never reuse them. Key
a part by variant where you can; one keyed by an individual must be dropped there too.

**Close views** (ADR 0188): the resolution follows the camera once it rests — the overview's pixel
scale, or a zoomed resting view's (`faunaResolution`) — so the bee on the flower you look at is as
sharp as the flower. Parts are cached per key and resolution; a part missing at the new resolution
is painted at once only if no other resolution has it, otherwise the softer copy keeps drawing and
the sharp one is painted from idle callbacks, 8 ms at a time (`ArtCache.paintPending`), within the
frame's shared sharpening budget (ADR 0396). A big
set registered with `getParts` is painted a sprite at a time, so one idle callback never paints a
whole set (ADR 0391), and the cat's and the green lizard's big sprites pause inside their marks too
(`paintSpriteParts`, ADR 0427), as do the martin's, the koi's and the iwana's. `art().slow` lists what took over
8 ms from the queue, also for a set still made in one go (`get`). Every creature with more than one sprite pauses between them (`paintXParts`, a generator over
`paintSet`, with `paintX` its drained form for the studio, ADR 0392). A creature drawn for the first
time is not drawn until its sprites are in (`ArtCache.getPartsSoon` returns null while the running
app's `stagger` queues them, ADR 0394; `fauna.settleArt()` paints them at once). Two
resolutions are kept (current and previous): a return to the overview repaints nothing. Studio:
**Close view · creatures** (overview parts upscaled | close parts).

**The frame's sheet** (ADR 0427): a creature composed from parts at full opacity (koi, iwana) implements
`sheet(layer, w)` and takes a cell from `ArtCache.cell(this, n, px, paint)`; the sim lets all of them
compose before any creature draws, so one canvas is drawn once a frame and read from. `draw` asks for
the same cell and lays it down. Never redraw a canvas per creature per frame.

**Fast or calm** (ADR 0427, `look.ts`): after a step the sim draws every creature on a context that paints
nothing and notes where each image lands (`lookOf`; what a koi composes on the sheet is noted too). The
image corner that went farthest since the last step gives the creature's pace, so a fin, a claw or a leg
counts, not only the body. A creature at 30 device px a second or more (a whole pixel between every other
frame), in a quick fade, or beating its wings in the air is fast: `fastAreas` returns a rect round each,
and the renderer redraws those at the full rate. Creatures out of view never count. A creature may use
only images, transforms and clips in `draw`; anything else makes its look unknown and the whole stage
is drawn every frame.

## Dev API (`window.sprout.fauna`, ?dev)
`kinds()` (the loaded kinds: the gardens shown or pre-painted so far), `loadAll()` (every garden's
creatures, to spawn one outside its garden), `spawn(id, count?)` (a kind, or an unlock id of the garden on
view; ignores schedule, cap and night; takes the garden's variant; the frog needs a pad), `list()`
(`{ id, kind, variant, x, y, layer, state, visitor, inPond, edge }`: `inPond` inside the still
water, `edge` the distance to its edge in the pond plane), `clear()`, `step(seconds, dt?)` (advance
the sim without rendering), `setHour(h | null)` (pins an hour over the daylight), `night()`,
`roster()` (`{ scenery, ids, residents, visitors, kinds, variants }`: unlocked row ids, resident
counts by kind, visiting kinds enabled now, every kind the rows bring that has a module),
`schedule()` (seconds until each visit), `pond()` (the still water), `water()` (`{ still, moving,
clip }`), `view()`, `targets()` (flowers, pads, perches, heron stands), `bench(frames?)` (update +
draw ms), `art()` (resolution, parts waiting to be painted sharper, parts painted, the slow pieces), `settleArt()`
(paint the waiting parts now, for screenshots).
```js
sprout.fauna.setHour(12); sprout.fauna.spawn('heron'); sprout.fauna.step(25); await sprout.freeze();
```

## Performance
`bench(300)` in headless Chromium (Apple M3), 1440×900 at DPR 2, 17 creatures (3 koi, 3 striders,
dragonfly, 2 butterflies, 3 bees, 2 birds, 3 swallows, heron, leaves): **update 0.01–0.02 ms + draw
0.87–1.18 ms per frame** (placeholder vs painted scene; budget 1.5 ms). Painting parts happens on
first appearance (a few ms per kind). **The bench reads one pixel after each frame** (`benchFrame`):
the browser defers a canvas's raster work until its op recorder fills (about 20–25 draw calls), so
without the read a roster under that count measured only the recording (the coast's 0.06–0.07 ms
before devlog 189) and one more creature looked like a twelvefold jump. Since then the numbers
include the raster: the coast's whole roster 0.61–0.76 ms without the gulls, 0.67–0.93 ms with two.
**The water layers' clip is not free:** `underwater` and `waterSurface` clip to the whole water
(`w.water.clip`), and the browser rasterizes that clip only when something draws under it: at the
coast about 0.3–0.45 ms a frame at DPR 2 (devlog 197), paid once by whatever draws there (a pod of
dolphins, a floating gull's rings). A creature's own small rect clips inside it cost about 0.01 ms.
**The budget is for all creatures together:** a new creature
has to fit in what is left, measured with everything its garden can show at once
(`fauna-waterfall › a busy pool…` spawns the waterfall's whole roster; its CI ceiling is 8 ms).
**`needs(w)` runs every frame for every resident, in every garden** (resident upkeep), so keep it
cheap or cached: the kajika's (`kajikaHasSeats`) caches its seat search until the scene or the view
changes; it cost the oasis ~27 ms/s before (devlog 142). Prefer `distanceToPolygon` over
`closestOnPolygon(...).d`: it allocates nothing.

## Adding a creature
A checklist for the art tasks (S12, S13, …), following the drawing-assets loop: write → render →
look → name what is wrong → change → repeat. The unlock row is already in the scenery's table; the
creature appears in the game once its file exists and its gardens' sets list it.

**Files to add** (and one line per garden):
1. `src/fauna/creatures/<kind>.ts`, the kind exactly as the table row names it (`dipper`, `iwana`,
   `damselfly`, `sawagani`, `kajika`, `iwatsubame`, `firefly`, `yamasemi`). Helpers shared with
   other creatures go in `creatures/lib/`, never next to them (every `./*.ts` there is a creature).
   Add it to `creatures/sets/creatures-<id>.ts` of every garden whose table names it; the registry
   test fails until you do (ADR 0346).
2. `src/fauna/creatures/<kind>.test.ts` for its pure parts (paths, choices, counts).
3. A devlog, and its lines in this doc (Creatures and behaviour, Layers).

**The def** (`creatures/lib/def.ts`), the file's default export:
```ts
const dipper: CreatureDef = {
  kind: 'dipper', title: 'brown dipper', role: 'resident',   // or 'visitor' / 'drifter'
  resident: (n) => (n > 0 ? 1 : 0),                          // residents: how many to keep
  // visitors and drifters instead: visit: { gap, first, stay, group, max, diurnal, nocturnal?, visitor }
  needs: (w) => w.perches.some((p) => p.kind === 'rock'),    // its targets exist
  spawn: (w, s) => [new Dipper(w, s.variants)],
  sheet: { w: 420, h: 120, make: (res, seed) => [/* painted parts */] },
  show: { stage: 'falls', spec: { w: 300, h: 190 }, w: 570, h: 361, order: 20 },
};
export default dipper;
```
- Behaviour: a class extending `BaseCreature` (`update`, `draw(layer)`, `depth()` on the ground,
  `leave`). Randomness from `w.rng`, noise from `w.noise`, targets from `w.flowers`, `w.perches`,
  `w.pads`, `w.stands()`, `w.pond` (still water) and `w.water.moving` (streams): never coordinates
  of your own.
- Pacing lives in the def's `visit` (or in `tuning.ts` beside the garden's). Rare means long gaps
  (the heron's 900–1800 s). Night-only: `diurnal: false, nocturnal: true`.
- Variants: list them in `variants`, set `this.variant`, and pick with
  `variantOf(s.variants, VARIANTS, rng, fallback)`. Without a variant from the garden keep the
  creature's own pick, so other gardens stay as they are.
- `rank` orders resident upkeep (koi 0, striders 1, frog 2; default 10); `spawnCount` is a hand
  spawn's default.

**Tests.** The pure parts in `<kind>.test.ts`; behaviour over a long simulated run at its scenery
(the pattern in `fauna/waterfall.test.ts`: collect problems, assert once). The registry test and
`fauna-waterfall.spec.ts` pick the creature up by themselves (roster-driven). Add a TESTING matrix
row for new rules.

**Studio and shots.** Its `show` puts it on the `falls` stage, the `oasis` stage (a crop of the
oasis's painting, `spec.x`/`spec.y` its corner) or the pond. Look at
`/Ssprout/studio.html?entry=fauna-<kind>/alive` and `/parts`, and at **Fauna · the falls**:
- `npm run shots -- --entry fauna-<kind>/alive --t 20`, with several `--seed`s side by side;
- in the garden, with an `--eval` that runs
  `await sprout.showScenery('waterfall'); await sprout.camera.settle(); sprout.setTime('noon');`
  then `sprout.fauna.setHour(12); sprout.fauna.clear(); sprout.fauna.spawn('<kind>');
  sprout.fauna.step(20); sprout.fauna.settleArt()`;
- a close view on it, and night if it is out at night. Line it up against its neighbours (the
  wagtail, the heron) for size and palette.

**Bench.** With the garden's whole roster spawned, one untimed `sprout.fauna.bench(60)`, then a
timed one: **all creatures together under 1.5 ms a frame** on the owner's laptop. Write the number
in the devlog.

**Pitfalls.**
- `faunaSeen` is namespaced outside the Japanese garden (`waterfall:<id>`): use `faunaSeenIn` /
  `faunaSeenKey`, never compare bare ids.
- The water layers are clipped to the still outline and the streams: anything drawn on `underwater`
  or `waterSurface` outside them is invisible. A creature in the foam or on a ledge draws on
  `entities` or `air`.
- Sizes on ledges: pass `x` to `w.perspective(y, x)`. Inside the cliff the scale is the ledge's
  (0.64–0.72), not the ground's at that y (0.55).
- Call `sprout.fauna.settleArt()` before shots (sharper parts are painted in idle time), and
  `sprout.camera.settle()` after switching gardens.

## Tests
`math.test.ts`, `schedule.test.ts` (delays, caps, night and night-only, reduced, retries, roster from
rows), `targets.test.ts` (flowers, pads, perches, perch choice, heron stands, perspective),
`sim.test.ts` (long simulated afternoons: residents, pond containment, visitor cap, rarity,
determinism, night, reduced motion), `regression.test.ts` (the Japanese garden's positions and
states for four seeds and modes, hashed before the registry; with only its set loaded, then with
all), `creatures/registry.test.ts` (file = kind, roles, each set = its table's kinds with a module,
loading), `lazy-creatures.test.ts` (the system waits for its garden's set; an overtaken init is
dropped), `arrivals.test.ts` (`sightedFauna` by kind and variant, `fauna:arrived` on first sight,
per garden), `waterfall.test.ts` (the foam carve, still water and clip, perches, stands, margin
striders and nothing in the foam over 15 simulated minutes, gorge variants, perspective within
0.02), `art-cache.test.ts`. Tables: `scenery/japanese-garden/fauna.test.ts`,
`scenery/waterfall/fauna.test.ts`, `scenery/oasis/fauna.test.ts`, `scenery/coast/fauna.test.ts`;
the oasis's targets and perspective: `scenery/oasis/wildlife.test.ts`; the coast's places:
`scenery/coast/wildlife.test.ts`. E2E `tests/e2e/fauna.spec.ts` (the garden: striders from the
start, koi with plants, roster and schedule, every creature in bounds, birds land and leave, night
rest, cost) and `tests/e2e/fauna-waterfall.spec.ts` (the waterfall's roster from `roster()`, every
kind spawned and in bounds, nothing on the water in the foam or the stream, striders at the edge,
ledges and wet rocks, stands, cost), and `tests/e2e/lazy-creatures.spec.ts` (a Japanese garden
visit asks only for its own creature chunk; the oasis's comes with the switch, the others with the
pre-paint). Simulation loops run in-page with the renderer frozen.

## Arrivals (ADR 0120, 0248)
Every 0.5 s the system maps the creatures inside `viewport.visible` to the garden's unlocked rows
(`sightedFauna`: each row claims one creature of its kind, and of its variant if it names one, in
table order, so a second koi is `koi-2`; hand-spawned dev/studio creatures and leaving ones are
ignored) and emits `fauna:arrived { id, sceneryId }` once per run for each announceable row with a
creature module that `faunaSeenIn(state, sceneryId, id)` says is new. The UI's quiet line shows that
garden's line (`faunaArrivalLine(sceneryId, id)`) and records it there with
`controller.announceFauna(id, sceneryId)`, so a dragonfly seen in the Japanese garden is still new at
the waterfall, and not again after a reload. A line is a one-off note of a first sighting: it waits
in the queue while the garden is not calm (a sheet or the placement open, a bloom's hold, another
line) and then shows for about 6 s, whether or not the creature is still there, in every garden
(devlog 227: the lizard's line seen at night was most likely a day sighting said late, or a time jump during
it). So a line names where a creature lives, not one perch it may not take ("a cicada sings on the
trunk of a tree"). Unit tests: `arrivals.test.ts`,
`ui/quiet-line.test.ts`. Audio still raises its bird layer on the Japanese ids only (`small-birds`,
`swallows`; the sound task S15).

## Time of day
Night comes from the shared daylight (`main.ts` passes `daylight`; night weight ≥ 0.5), so
`sprout.setTime` (ambience) moves the fauna's night too. `sprout.fauna.setHour(h)` pins a local hour
over it (`nightHours`); `setHour(null)` gives it back to the daylight.
