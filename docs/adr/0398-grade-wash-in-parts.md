# ADR 0398: A detail plate builds its grade wash in parts; the lights' field only when read

- Status: accepted
- Date: 2026-12-08
- Amends: ADR 0390 (the light plate's detail in parts), ADR 0236 (plates from the paint cache), cost only

## Context
A light plate's detail starts from the phase's grade wash, upscaled (ADR 0163). The wash is kept when
the plate is painted in this page, but a plate taken from the paint cache (ADR 0236) comes without
it. On a repeat visit, which is every visit after the first, the first close view built the wash
field and the grade wash in one call inside the first `paintDetailStep`. In the owner's Chrome that
idle callback ran 57–124 ms (58 at noon, 124 at night) although its budget was 4–8 ms: the one
freeze left in the coast's first zoom. The second zoom had the wash kept and was smooth (devlog 246). Earlier measurements used a
fresh browser profile, so every plate was painted, its wash kept, and the cost never showed.

Of the ~60 ms (Node, the coast, 640 × 400): mottle grid 7, bloom grid 9–11, the lights' edge noise
25, the pond mask 18–22, the per-pixel wash 13–19. The edge noise and the pond mask are read only
where a lantern reserves paper (`grade.lantern > 0.001`, for each of the scene's lights); the coast
has no lights and never reads them.

## Decision
- **The lights' field is built when first read.** `washField` builds the mottle and bloom grids; the
  edge grid (`edge`) and the pond mask (`pond`, a getter) are built on first use. The forks of the
  seeded rng are label-based, so the values are the same.
- **In parts.** `noiseGridParts` (`src/paint/noise.ts`), `washFieldParts` and `gradePlateParts`
  (`lighting.ts`) do the same work pausing about every 40 000 fBm octave samples or pixels (about
  2 ms on an M3); `WashField.lightParts()` builds the edge grid and the pond mask in parts, and
  `gradePlateParts` runs it first for a grade with lantern. `noiseGrid`, `washField`, `gradePlate`
  and `pondMask` are the one-call forms.
- **The detail job starts with them.** The detail plate's parts (ADR 0390) begin with the grade wash
  (`gradeParts`): the field if this light has none, then the wash in row bands, kept per phase as
  before. A wash already kept adds no pause, so a plate painted here paints its detail as before.

### Rejected
- **Building the wash ahead, at rest after the light settles.** It would spend the work on every
  repeat visit, zoom or not, which the paint cache is there to save. The parts make the first zoom
  smooth; the light's detail lands a few idle callbacks later (about 30 ms of work in 4–8 ms slices).
- **Storing the grade wash in the paint cache too.** More storage and a lookup for a wash that costs
  about 30 ms once the lights' field is lazy.

## Consequences
- Pixels unchanged: the parted wash and field record what the one-call forms did (exact recording
  hashes, `grade-parts.test.ts`), and the detail over a cached plate records the hashes pinned from
  the code before this ADR painting at once (`cast-cached-detail.test.ts`). No pin was re-pinned.
- A plate painted here (cold visits) is cheaper by the lights' field in sceneries without lights or
  at grades without lantern (the coast always; every garden at midday).
- Measured in the owner's setup (devlog 246): the coast's first zoom on a repeat visit has no long
  task left; its worst frame went from 65–68 ms to 29–31 ms at noon and from 134 to 36 ms at night.
  The oasis and the Japanese garden had the same 57–59 ms task, now gone too.
