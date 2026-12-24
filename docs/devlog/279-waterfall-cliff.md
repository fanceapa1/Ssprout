# 279 · AW1: The waterfall's cliff, repainted

## What
Row AW1 of `docs/research/art-refresh.md` (rules: ADR 0430). The cliff was a pale wall with white trays
stuck on it, loose ticks for cracks, and a buttress like a loaf. It is now jointed volcanic rock.

- **The rock is a form first** (`src/scenery/waterfall/cliff-form.ts`): joints and beds cut each face into
  columns of blocks, and every block stands out or sits back by its own depth. The painter only shades what
  the depths say, so a missing block is a dark recess without a mark of its own.
- **Dark by the water, dry at the ends** (`wetAt`): the stone in the spray is dark and mossy, which is also
  what makes the falls read.
- **Ledges** are broken slabs with a lit tread and an undercut that comes and goes, on the same lines as
  before: slots, perches, skyline and light are untouched.
- **The gorge** stays under the notch's skyline now: above it the sky darkened its haze into a hard band.
- **Marks are batched**: one wet layer per kind of mark instead of one per mark.
- **Fallen blocks and moss** at the foot hide the ruled line where the rock met the grass.

## Decisions
- **Helpers copied, not shared.** `rock-marks.ts` repeats a few functions of the coast's `rock-kit.ts`.
  Importing them would make this garden's visitors load the coast's chunk, which `prepaint.spec.ts` forbids.
- **Paler rock under the sheet.** The dark cliff showed through the falls' thin edges as a grey frame, so
  the rock behind the water is lifted a little.

## Before and after
Same laptop, both builds in one session under other agents' load, so read them as a ratio. Overview at
1470×752, DPR 2, dev server:

| | before | after |
|---|---|---|
| cliff + buttress + ledges | 1,213 ms | 640 to 760 ms (five readings) |
| stored painting (PNG at 1.6 px per unit) | 6,044 kB | 6,252 kB (+3 %) |

Longest part in the app: `ledges` 117 → 2 ms, `cliff` 36 → 10 ms, `buttress` 19 → 23 ms (before its base wash
was given half the layers). Each batch is settled in a part of its own (`settle`), which also showed whose
the garden's one long part is: 80 to 100 ms of drawing queued by the land steps before the rock and paid at
the next pixel read. It used to land in the ledges; it is now the first part of `gorge`.

Looked at: overview and close views at noon, sunset, night, rain and mist, 390×844 at noon and night, with 0
and 15 plants, over five rounds.

## Tests
`cliff-form.test.ts` (new): columns without gaps, joints that never cross, every ledge a slab on its own line
under the rock slots, the skyline unchanged, wet by the falls and dry at the ends. The pins of
`rocks.test.ts` are recorded again; its limits on parts are unchanged.

## Left
- **The staircase** at the cliff's top left is not the rock's: it is the lower edge of the sky plate, laid over
  it (AW3's file). The same plate at 0.7 px per unit, drawn once with smoothing, showed no steps in a test
  render, so its resolution alone does not explain it.
- **The land steps' queued drawing** (above): a `settle` in `far-ridge`, `banks` and `meadow` would split it (AW3).
- The still falls keep their stripes and flat top (AW4), and the woods are still translucent (AW2).
- Dark plants (a fern) on the lowest right ledge stand on dark wet rock: readable, not strong.
