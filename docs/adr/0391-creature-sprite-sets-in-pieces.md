# ADR 0391: A creature's sprite set is painted a sprite at a time in idle time

- Status: accepted
- Date: 2026-12-06
- Amends: ADR 0188 (fauna resolution follows a resting camera), cost only

## Context
When the camera comes to rest closer, every creature on view needs its parts at the new
resolution. The soft copy keeps drawing and the sharp one is queued for idle callbacks
(`ArtCache.paintPending`, 8 ms budget). But one queued entry is a creature's whole set of sprites,
painted in one call: the coast's cat is 25 sprites (fur washes for each pose and limb), 105–150 ms
at the owner's window on a production build, 240–270 ms on a phone at 4× throttling; the green
lizard's five sprites 90 ms (360 ms on the phone). The budget is only checked between entries, so
one entry was one long task. The cat's was the 150 ms freeze the owner saw after a zoom
(devlog 234).

## Decision
- **`ArtCache.getParts(key, make)`.** `make(res)` returns a generator that pauses between pieces
  and returns the part. Where `get` would paint at once (no other resolution has the part) it is
  drained: the same as before. From the queue, `paintPending` keeps one piece under way and steps
  it until its budget has passed; the next call carries on. A resolution change drops the piece
  under way with the queue. `pending` counts it.
- **The cat and the green lizard paint in pieces.** `paintCatParts` and `paintGreenLizardParts`
  pause after each sprite; `paintCat` and `paintGreenLizard` are their drained forms (the studio).
  Each sprite has its own painter and seed, so pausing between them changes no pixel.
- Other creatures keep `get`: they move to `getParts` when a measurement shows their set as a long
  task.

### Rejected
- **Painting creature parts in a worker.** The fauna painters would need to load in the sprite
  worker and the parts to come back as bitmaps; a bigger change than the freeze needs.
- **A lower resolution for big creatures.** It changes the picture.

## Consequences
- Recording hashes of both sets, painted a piece at a time, equal those of the one-call painters
  (`pieces.test.ts`); `art-cache.test.ts` covers the queue.
- The longest piece is one sprite (about 10–20 ms at the owner's window). The sharp cat lands over
  several idle callbacks instead of one.
- The first time a creature is drawn and no resolution has it, its set is still painted at once in
  that frame (devlog 234 lists the gull and the rock thrush on a phone).
