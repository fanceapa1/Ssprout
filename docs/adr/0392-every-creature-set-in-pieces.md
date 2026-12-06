# ADR 0392: Every creature's sprite set is painted a sprite at a time

- Status: accepted
- Date: 2026-12-06
- Amends: ADR 0391 (the same mechanism, now for every set of more than one sprite)

## Context
ADR 0391 split the cat's and the green lizard's sets into pieces and left the rest, with the
estimate that each is the same small change. Measured again on the production build with the
coast's natural roster on stage (devlog 235), the first animated zoom in still froze for 131–196 ms:
a creature's sharper set is queued whole, one queue entry is one task, and the rock thrush's nine
sprites (142 ms), the gull's ten (73 ms) and the tortoise's twelve (48 ms) each ran in one idle
callback. The same holds in the other gardens (the bunting, the dove, the heron, the owl, the dipper,
the martins, the yamasemi, the dropwing, the sawagani).

## Decision
- **`paintSet(plan)`** (`fauna/sprite.ts`) is a generator over an object of makers: it runs them in
  order, pauses after each and returns the finished object. A creature's `paintX(res, seed, ...)` becomes
  `function* paintXParts(...)` over `paintSet` (or `yield` between its `paintSprite` calls), and
  `paintX` is `drain(paintXParts(...))`, which the studio and the tests keep calling.
- **The creatures' draw sites use `getParts(key, paintXParts)`** so the set is painted a sprite at
  a time from the idle queue when a sharper copy is wanted. Converted: the rock thrush, gull, tortoise,
  rock crab, damselfish, cicada, scops owl, dipper, martin, bunting, yamasemi, heron, dove, kajika, wagtail
  and sparrow, Sahara frog, damselfly, firefly, swallow, octopus, dropwing and sawagani.
- **Left as they were:** the creatures whose whole set is under about 10 ms at the owner's window
  (the dolphin, koi, frog, bee, butterfly, dragonfly, iwana and strider) and the goat, which paints one
  sprite per pose on demand. Splitting them gains nothing a frame would show.
- The order of the `paintSprite` calls inside every set is unchanged, so each sprite keeps its own
  painter and seed and no pixel changes.

## Consequences
- The longest piece is one sprite: 8–30 ms at the owner's window (the green lizard's body 28 ms is
  the largest). A zoom in leaves no task over 50 ms from the creatures.
- `fauna/creatures/pieces-sets.test.ts` records every converted set painted in pieces and compares it
  with the recording of the one-call painter taken before the change (hash pins from the old code).
- A creature drawn for the first time still paints its set in that frame; ADR 0394 moves that to idle time.
