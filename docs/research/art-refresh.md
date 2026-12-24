# Art refresh: the older gardens beside the coast

Review of 2026-12-24 (task G0). The owner: "revisit older gardens and make their artwork better and more detailed, since the style has evolved a
lot since the first garden". The bar is the Greek coast and `docs/ART_DIRECTION.md`. Rules for repainting a released garden: ADR 0430.

**Pictures**: `$S` = `/private/tmp/claude-501/s/803557037572/scratchpad/G0/shots` (scratch, not kept). `<garden>-noon0.png` is the empty overview
at 1470×752 DPR 2; `-tl -tc -tr -bl -bc -br` are zoom 2.2; `night0`, `noon15`, `night15`, `mnoon`, `mnight` (390×844). Sheets: `plants-*.png`,
`fauna-*.png`, `defects.png`. Shot with `G0/cap.mjs`, seed 7, sun weather. Reference facts below are general knowledge unless a research doc is
named: check the ones your drawing leans on.

## Verdict
1. **Japanese garden**: furthest behind. The upper half is flat bands, the house is transparent, the boulders are potatoes. It is also what every
   new visitor sees first.
2. **Waterfall**: good idea and strong falls, but the cliff is a pale wall with trays stuck on it, and the woods are translucent discs. The right
   third is empty.
3. **Oasis**: close to the coast in its upper half (ksar, bluff, palms). The lower half is bare.
4. **Plants**: the 25 oldest were painted on one day and have changed little since. The six tier 1 species are among the weakest, and they are
   the first a new person grows.
5. **Creatures**: small birds, frog, bees and butterflies are simple beside the gull or the goat.

## What makes the coast richer
| | Coast (`coast-noon0`, `-tc`, `-br`) | Older gardens |
|---|---|---|
| Solidity | An opaque underlayer (`fillUnder`) before the washes: a thing hides what is behind it | Glazes over glazes: grass shows through the house, the ridge through the crowns |
| Edges | A lit lip and a dark recess side by side on each ledge; other edges lost | One even pooled rim round every shape, so it reads as a cut-out |
| Pigment | Two or three pigments wet in one layer (`mixBatch`), stains running down | One pigment and its shade per shape |
| Texture | Differs by material: bark plates, coursed stone, tilled soil, shingle | The same granulation on rock, path stone and house |
| Line | Structural: joints, courses, fluting, broken and uneven | Outlines, or loose strokes that describe nothing (the cliff's ticks) |
| Shadow | Under every wall and lip, one light side | A detached grey ellipse under each boulder |
| Depth | Far hill, sea, headland, terraces: value and detail step down | Two flat bands, then the meadow |
| Small things | Pebbles, driftwood, tufts in joints, jars, path stones | Identical three-blade grass ticks |
| Story | Boat at its buoy, village, temple, jars, beds | House with nobody's things in it; a bare stream bank |

Not to copy: the coast's hard-edged midday sea shapes, its density in the sky, its warm palette. The Japanese gardens stay airy, with paper left.
Detail goes where the eye rests.

## Rules for every task
- **Keep** composition, silhouettes other systems read (`rockOutline`, `SKYLINE`, `TREES` pads, `PATH`, `POND`, wall copings), slots, perches,
  camera, identity. Nothing new may stand on a slot, on a creature's target or in front of a plant. No geometry or layout number changes.
- **Frozen shared painters** (another garden or the coast uses them): `src/paint/**`, `scene/paint-ground.ts`, `scene/palm-paint.ts`,
  `coast/rock-kit.ts`, `oasis/paint-batch.ts`, `plants/lib/{shrub,tree,small}-*.ts`, and in `scene/paint-land.ts` `atmos`, `paintMargins`,
  `paintStones`. Import them; do not edit them. Need a variant? Write it in your own file.
- **New file per painter.** Move what you repaint out of a shared file into the file named in your task (delete the old function when nothing
  else imports it) and change its import in `painters.ts`. Those are the only shared edits.
- **Paint budget** (ADR 0430): every part 20 ms or less (and under the tests' 130,000 calls and 400,000 pixels); the step's time and the garden's
  total no more than 25 % above your own reading before you start; the stored painting (PNG) no more than 25 % larger; a species or creature no
  more than 1.5× its own time and never over 127 ms. Batch marks into one wet layer: drying is what costs. Fix parts already over 20 ms in a step
  you own.
- **Look** at overview, two close views, noon, sunset, night, 390×844, empty and with 15 plants, before and after side by side. The plants must
  stay the most saturated thing in the garden.
- **Pins**: re-record only your garden's, in a last commit of their own (ADR 0430).

Step times today, ms (longest part), one reading on the dev server, headless, loaded laptop: they show where the time goes. Compare your work
with your own reading. Stored PNG sizes were not measured here.

| Garden | Total | Steps that matter |
|---|---|---|
| Japanese | 2568 | tree-left 402 (**137**), meadow 342 (28), sprites 319 (8), banks 220 (12), pavilion 174 (5), stones 144 (14), sky 124, water 93 (18), tree-right 91, hills 75 (9), tufts 73, path 68, reflections 50 |
| Waterfall | 3373 | cliff 581 (22), crown-woods 431 (12), ledges 397 (**114**), meadow 282 (26), sprites 248, banks 246 (14), buttress 176, falls 170, pool 163, stream 114, stones 111, foreground 70, gorge 63, far-ridge 38 |
| Oasis | 4963 | ksar 909 (**56**), plots 600 (19), bluff 490 (12), ground 465 (22), basin 339, grove 338 (21), seguia 336, walls 306 (14), big-palms 294, oued 262 (**38**), foreground 187, terraces 139, footpath 108 (**64**) |
| Coast | 4333 | for comparison: walls 719, land 623, shore-rocks 507, sea 427, promontory 393 (89) |

The oasis already costs more than the coast: its tasks should come out level, not 25 % up. Size: **S** one painter function, **M** one file,
**L** one file with a new structure and several rounds.

## Japanese pond garden, biggest gain first
### AJ1 · Trees and shrubs (L)
- **Wrong** (`japanese-garden-noon0-tl`, `-tr`): bare wires crossing like a diagram; the left tree is a V stuck in the lawn, with no roots; the
  crowns are flat translucent flakes, the sky and trunk visible through them; shrubs are the same flakes on the ground.
- **Should be**: trunks with a lit and a shaded side, a root flare gripping a mossy rise, limbs that thin and fork; crowns built dark inside to
  light outside from clusters of small leaf dabs, ragged silhouettes, sky holes, a few loose leaves; shrubs as clipped azalea domes with a shaded
  foot. **Reference**: Japanese garden trees are opened up by thinning (*sukashi*) so the branch line shows through layered foliage. Clipped
  azaleas (*karikomi*) are low, tight domes, wider than tall.
- **Owns** `src/scene/paint-trees.ts`. `foliageFor` stays exported (the reflections use it).
- **Reuse** `coast/paint-veg.ts` (olive: `batchLayer`, leaf marks over masses), `coast/pine.ts` (bark plates, roots). **Risk**: the crown light
  plates use the pads: keep every pad's place and radius; tree-left is already 402 ms with a 137 ms part, so batch the pads first.
### AJ2 · The engawa (M)
- **Wrong** (`-tr`, `defects.png` lower left): the sky plate runs blue down the wall, the meadow shows through the room, the roof is slate-blue
  with ruler lines, the deck is three strips on two posts.
- **Should be**: a solid house corner: opaque underlayer, dim interior behind the shoji, a thick layered eave with its shadow on the wall, deck
  boards with end grain and dark space below, posts on foundation stones, a shoe stone. Story, small: a pair of *geta* on the stone, a tea tray
  on the deck. **Reference**: the veranda is about knee height; posts stand on stones (*soseki*); one steps up from a flat shoe stone
  (*kutsunugi-ishi*); shoji are white paper on a fine lattice, taller than wide; bark roofs (*hiwada*) show a thick, curved, brown eave edge.
- **Owns** `src/scene/paint-pavilion.ts`, `src/scenery/japanese-garden/sky.ts`, `src/scene/paint-sky.ts` (only a clip that keeps the sky off the
  house).
- **Reuse** `coast/temple.ts` and `coast/sky.ts › clipSky` (the temple cut out of the sky plate), `rock-kit › fillUnder, band`. **Risk**:
  `pavilionFrame`, the lantern and `light.ts` (warm window at night) must still line up. The see-through bay between the posts stays open to the
  garden.
### AJ3 · Pond, reflections and shore (L)
- **Wrong** (`-bc`, `noon0`): one flat celadon with ruled white stripes; boulders reflect as pale ghost ovals; trees and house hardly reflect; a
  scalloped white rim runs round it like a sticker edge.
- **Should be**: dark and green under the far bank, sky-pale in the middle, the bed showing near the front edge; soft vertical reflections broken
  by horizontal lifts; a shore that changes: stones, moss overhanging, a small pebble beach, a wet dark line, lost edges. **Reference**: still
  water mirrors at a low angle (far side) and shows its bed at a steep one (near side). Reflections are darker and duller than the thing. A
  pebble shore is *suhama*.
- **Owns** `src/scene/paint-pond.ts`, new `src/scene/paint-shore-garden.ts` (`reservePond` from `paint-land.ts`). **Reuse**
  `coast/paint-water.ts` (shallows), `coast/paint-shore.ts` (shingle, wet line). **Risk**: koi must stay readable over it; the mirrored sky's
  mask is inset from the outline; shore slots stand on the rim.
### AJ4 · Boulders (M)
- **Wrong** (`-bl`, `-bc`): smooth eggs with camouflage blotches, resting on grey ellipses.
- **Should be**: planes: a lit top, a shaded flank, a split or bedding line, lichen, moss creeping up from a buried foot, contact shadow joined
  to the stone, the pond-side foot wet. **Reference**: garden stones are set with a good part buried and the widest part at the ground, so they
  seem to grow out of it. Blue-green schist and weathered granite are both usual.
- **Owns** `src/scene/sprites.ts` (`paintRockSprite` moves to new `src/scene/paint-boulder.ts`; the tufts stay). **Reuse** `coast/paint-rocks.ts
  › paintShoreRocks`, `rock-kit › clipBatch, liftBatch`. **Risk**: outline, box and perch are shared with reflections, light and birds: paint
  inside `rockOutline`. Sprites are held in memory: same boxes.
### AJ5 · Ground, moss and path (L)
- **Wrong** (`-bl`, `-br`): lime lobes with hard top edges like stage flats; equal grass ticks; stepping stones as flat brown ovals floating on
  paper.
- **Should be**: a moss garden: low mounds turning from sunlit yellow-green to blue-green shade, short directional dabs, fallen leaves,
  seedlings; stones with a lit top, a thickness and a shadow, moss and gravel between them; dappled shade under the trees. **Reference**:
  stepping stones (*tobi-ishi*) stand a few centimetres proud of the moss; hair-cap moss (*sugigoke*) reads as velvet with tiny stars close up.
- **Owns** new `src/scene/paint-garden-ground.ts` (`paintBanks`, `paintPath`, `paintTufts` and a copy of `paintStones` from `paint-land.ts`).
  **Reuse** `coast/paint-land.ts` (soil, path stones). **Risk**: the waterfall uses the old `paintStones`; ground under slots stays quiet.
  **After** AJ3 (their shared edge).
### AJ6 · Borrowed scenery (M)
- **Wrong** (`-tc`): two flat bands and a low haze; nothing to look at between the trees.
- **Should be**: *shakkei*: three ridges stepping from blue to green, forest texture on the nearest, valley mist as reserved paper, a stand of
  cedar spires, one small temple roof half in the trees. **Reference**: borrowed scenery is framed by the garden's own trees and hides the middle
  ground. Japanese cedar (*sugi*) is a narrow, dark, pointed cone.
- **Owns** new `src/scene/paint-hills.ts` (`paintHills`). **Reuse** `coast/village.ts › paintFarHill`. **Risk**: `HILLS[0]` is the sky's edge:
  keep its line; sun and moon set behind it; stay paler than plants.
### AJ7 · Small things (S, after AJ1–AJ6)
A low snow-viewing lantern (*yukimi-dōrō*) by the water, a bamboo spout over a stone basin, a stretch of split-bamboo fence at the far bank. Owns
new `src/scene/paint-garden-things.ts`. Place by testing against slots, perches and the frog's and heron's targets. Unlit: a new night light is a
contract change.

## Rocky waterfall
### AW1 · Cliff, buttress and ledges (L)
- **Wrong** (`waterfall-noon0-tl`, `-tc`): the left wall is blank beige; ledges are white trays, evenly spaced, each with the same bushes; loose
  ticks stand for cracks; the buttress is a loaf.
- **Should be**: jointed rock: vertical columns broken by ledges, blocks missing, deep recesses, stains and wet dark streaks near the falls, moss
  running down from each lip. Darker and cooler by the water, drier and warmer at the outer ends. **Reference**: many Japanese falls drop over
  volcanic rock; cooling joints run vertical, and undercuts form where a softer bed lies under a hard one. Rock in the spray stays dark and
  mossy.
- **Owns** `waterfall/paint-rocks.ts`. **Reuse** `coast/paint-rocks.ts › paintPromontory` (joints, lit lip and recess), `rock-kit`. **Risk**:
  ledge tops are slots (`LEDGES`): keep the line and its light strip readable; `ledges` has a 114 ms part; dippers and martins use the face.
### AW2 · Woods, overhang and ferns (M)
- **Wrong** (`-tl`, `-tc`): crowns are translucent green discs, some floating free of any branch; the ridge shows through; the spire is a stack
  of beads; ferns are one stamp, mirrored.
- **Should be**: a mixed cool-temperate edge: dark conifer spires, lighter broadleaf masses, trunks and roots gripping the lip, leaf dabs at the
  silhouette, ferns of different size hanging and arching. **Reference**: katsura, horse chestnut and maple with conifers above
  (`waterfall-biome.md`). Sword ferns arch from a crown; their fronds taper at both ends.
- **Owns** new `waterfall/paint-woods.ts` (`paintCrownWoods`, `paintOverhang`, `paintFerns` from `paint-veg.ts`). **Reuse** `coast/paint-veg.ts`
  (maquis, pine). **Risk**: 431 ms already, 4607 parts: batch. Ferns stay clear of slots (`veg.test.ts`).
### AW3 · Banks, meadow edge, distance (L, after AW2)
- **Wrong** (`-br`, `-tr`, `defects.png` top): a hard-edged green lobe, white paper roads, an empty right third, two flat ridges with a
  **staircase edge** in the mist, also on the cliff's top left.
- **Should be**: a stream bank: cobbles and gravel bars, roots, moss, sedge at the water, a bank with height and shade; wooded ridges fading into
  mist; trail stones sunk in needles and leaves.
- **Owns** the rest of `waterfall/paint-veg.ts`, `waterfall/sky.ts`, new `waterfall/paint-trail.ts`. **Reuse** `coast/paint-shore.ts`, AJ5's
  stones. **Risk**: find the staircase's cause first. It follows the sky plate's lower edge (0.7 px per unit), which is likely but not proven.
### AW4 · Falls, plunge and pool (M)
- **Wrong** (`-tc`, `-bc`): the still falls are vertical candy stripes with flat-cut ends in a frame; the pool is one dark blot inside a pale
  one; the same white rim as the pond; the stream has no slope.
- **Should be**: water breaking over the lip in tongues, veiled over dark rock, mostly reserved paper; mist eating the cliff's foot; the pool
  clear at the edge and deep green under the plunge; riffles.
- **Owns** `waterfall/paint-water.ts`; `waterfall/falls.ts` only if a moving lane no longer matches. **Reuse** `coast/paint-water.ts`. **Risk**:
  the moving lanes are drawn over this painting (ADR 0282).
### AW5 · Boulders (S, after AJ4)
Wet, angular, moss-capped river boulders in AJ4's manner; the moss caps are hats today (`waterfall-noon0-bl`). Owns `waterfall/sprites.ts`.

## Ksar oasis
### AO1 · Terraces, walls, plots and foreground (L)
- **Wrong** (`oasis-noon0`, `-bl`, `-bc`): the lower half is bare sand with wavy marks; terraces are smooth sausages; plots look like brown mats;
  the foreground bunds are smears.
- **Should be**: worked land: pisé walls with courses, worn copings, a stone footing and a cast shadow; plots split by small earth ridges, one
  wet and dark, one in stubble, one in low green shoots; a trodden path with donkey tracks; palm litter, a reed mat, a hoe, date baskets by the
  basin. **Reference**: pisé is rammed in lifts of rather under a metre, which leave level lines and rows of putlog holes; plots are flooded one
  by one through a gap in the ridge (`oasis-biome.md`, three storeys).
- **Owns** `oasis/paint-land.ts`. **Reuse** `coast/paint-land.ts` (`paintWalls`, `paintBeds`, jar). **Risk**: copings are slots; plants must win
  over the plots; footpath has a 64 ms part.
### AO2 · Oued, basin and seguia (M)
- **Wrong** (`-br`, `-bc`): the oued is a pale blank with a few lozenges; the basin's reflection is a brown blot with a torn teal edge; channels
  are flat ribbons with a ruled bank.
- **Should be**: a shallow braided stream over gravel, cracked mud and salt at the edge, reeds; the basin a still mirror (ksar red above, sky
  below) with stone thickness, algae line, wet steps.
- **Owns** `oasis/paint-water.ts`. **Reuse** `coast/paint-water.ts`, `coast/paint-shore.ts`. **Risk**: the basin's motion and mirror (ADR 0282,
  `oasis/motion.ts`); oued part is 38 ms.
### AO3 · Palms and grove (M)
- **Wrong** (`-tr`): trunks are a printed diamond lattice, evenly lit; every grove palm is one crown at one size on a pole; the undergrowth is
  discs.
- **Should be**: trunks with a lit side, broken leaf bases, fibre and offshoots at the foot; crowns of different age, dead skirts, leaning
  trunks; figs and pomegranates in the shade; dappled ground.
- **Owns** `oasis/paint-veg.ts` (`palm-paint.ts` is frozen: the date palm species uses it). **Risk**: dove and bulbul perches; trunk lines stay.
### AO4 · Ksar and bluff finish (S)
The strongest older painting: refine only. The two roof palms are scratchy green scribbles (`-tc`), the three towers carry one frieze, there is
no life: add a door, a ladder, hanging cloth, smoke, drying dates. Owns `oasis/paint-rocks.ts`. Fix the 56 ms part. No net cost.

## Plants (sheet: `$S/plants-garden.png`)
Growth stages, size, anchor, bloom colour and the plan's outline stay (ADR 0060's continuity test). Each species gets its own
`plants/lib/<id>-paint.ts`, as devlog 230 did for the coast.

| Task | Species, worst first | What is wrong → what it should be | Size |
|---|---|---|---|
| **AP1** | violet, white clover, maidenhair fern, wild strawberry, forget-me-not, dandelion (tier 1) | Leaves are overlapping see-through ovals; flowers one front-facing stamp; clover heads paper scraps; fern beads → opaque leaves with folded lit and shaded halves; clover's pale chevron and round heads of tiny florets; violets nodding, some from the side, with a spur; fern fans on black wiry stalks | L |
| **AP2** | chrysanthemum, hydrangea, tree peony, camellia, azalea | A pale mound with stamped flowers, a white hole at the foot with ruled stubs → leaf masses dark inside, a real foot, heads turned different ways, hydrangea domes with lit and shaded florets, camellia's glossy leaves | L |
| **AP3** | lotus, water lily, Japanese iris | Lotus heads in a row on ruled stalks, two flat discs → leaves as wavy shields with veins from the centre, seen from above and the side, a seed head; lily pads with notch and shine | M |
| **AP4** | black pine, ginkgo, maple, plum, weeping cherry | Small in their boxes, the same pad repeated; ginkgo pads like popcorn → layered needle pads, fan leaves at the edge, bark, roots, uneven boughs. Same crown extent | L |
| **AP5** | cosmos, anemone, balloon flower, spider lily, susuki, wisteria | Flowers all face front, stems even → turned heads, buds, stems of uneven weight | M |
| **AP6** | iwakagami, wasabi, mizubashō, kurinsō | Glossy white highlights, flat rosettes (`plants-falls.png`) → broken lifts, folds | S |

Fine as they are: the oasis species, tochinoki, katsura, yamabuki, taniutsugi. Coast leftovers are in devlog 230.

## Creatures (sheets: `$S/fA.png`, `$S/fB.png`)
| Task | Creatures | What is wrong → what it should be | Size |
|---|---|---|---|
| **AC1** | small birds, frog (`creatures/bird.ts`, `frog.ts`) | One flat wash with a dot eye; the frog a green pebble → feather groups, a wing bar, a lit back, feet that grip; the frog's fold line, eye and toes | M |
| **AC2** | butterflies, bees, dragonfly (`butterfly.ts`, `bee.ts`, `dragonfly.ts`) | Wings without veins, bodies as sticks → veins, dusted edges, a body with segments | S |
| **AC3** | heron, swallows (`heron.ts`, `swallow.ts`) | Stiff parts, a paddle for a wing → grey bands, plumes, primaries | S |

Koi are good. Same sprite boxes and frames, behaviour untouched (`regression.test.ts` must not change). Creature pins: `pieces.test.ts`,
`pieces-sets.test.ts`.

## Shared defect
**AX1 · Hard line under the painting on phones (S).** At noon at 390×844 the painting stops in a straight line above *Start studying* in all four
gardens (`defects.png` second strip, `*-mnoon.png`); at night the edge is ragged and right. Shot in sun weather only; the cause was not looked
for. Owns `src/ambience/**` or `src/scene/system.ts`, whichever holds it.

## Do these eight first
| Order | Task | Why |
|---|---|---|
| 1 | AJ1 trees | The largest shapes in the first garden |
| 2 | AJ2 engawa | A plain fault (sky through the wall), fast to see |
| 3 | AW1 cliff | Half of the waterfall's picture |
| 4 | AJ3 pond and shore | The centre of the first garden |
| 5 | AO1 oasis ground | The bare half of the oasis |
| 6 | AP1 tier 1 plants | The first plants anyone grows |
| 7 | AJ4 boulders | Eleven of them, all in view; sets the manner for AW5 |
| 8 | AW2 woods | Finishes the waterfall's upper half |

One to six start together; seven and eight take the first two free painters. **No two of the eight own the same file**: only
`japanese-garden/painters.ts` (AJ3's moved import) and `waterfall/painters.ts` (AW2's) change by one line each. Then: AX1, AJ5, AJ6, AW4, AO2,
AP2, AC1, AW3, AO3, AP3, AP4, AW5, AJ7, AO4, AP5, AC2, AC3, AP6. Must wait: AJ5 for AJ3, AW3 for AW2 and AJ5, AW5 for AJ4, AJ7 for AJ1–AJ6.

AJ1 to AJ4 share one pin file (`src/scene/paint-slices.test.ts`), as do any two tasks in one garden's test file. Whoever merges re-records it
once after each merge; a conflict there is never settled by hand.
