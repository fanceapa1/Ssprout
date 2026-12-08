# ADR 0396: The painting that follows a zoom shares one budget per frame

- Status: accepted
- Date: 2026-12-08
- Amends: ADR 0163 (detail for the resting view), 0226 (the cooperative painter's slice), 0390, 0391, 0392, 0394 (their slices), cost only

## Context
After a zoom the picture sharpens for three to five seconds: the scene repaints its detail
(`paintScene`, 20 ms slices), the light plates paint their detail (8 ms per idle callback, ADR 0390)
and the creatures paint their sharper sprites (8 ms per idle callback, ADR 0391). The three had
budgets of their own and nothing between them. In the coast at the owner's window (1470 x 694 at
DPR 2, 15 plants, the natural roster) the scene's slice alone was 20-30 ms, so every frame during it
took 25-33 ms, and a frame that also held a creature's piece or a light part took 35-50 ms. The
glide itself was smooth. (Devlog 239 has the numbers and the profile.)

Frame intervals read from `requestAnimationFrame`'s timestamp hide this: under load the callbacks
of several frames run one after another with their old vsync times. Measure with `performance.now()`
in the callback.

## Decision
- **One ledger of sharpening time per frame** (`src/paint/frame-budget.ts`): `SHARPEN_FRAME_MS`
  (15 ms) for the scene's detail, the light's detail and the creatures' sprites together. A kind
  asks `left()`, paints, reports `spend(ms)`; with nothing left it awaits `nextFrame()`, which
  resolves just after the next frame has been drawn (a `requestAnimationFrame` callback that
  schedules a macrotask; a 40 ms timer stands in where no frame comes).
- **Kinds take turns.** A kind that has asked within the last 120 ms and has not spent in this frame
  keeps its share (`SHARPEN_SHARES`: scene 6 ms, light 4, fauna 4) from the others, so a busy
  scene cannot starve the creatures. A kind alone may use the whole frame.
- **An overrun is debt.** A part cannot be split (a creature's single sprite is up to 28 ms), so
  the ledger keeps what a frame spent beyond its budget and takes it from the following frames.
- **Where it applies.** The scene's detail repaint (`paintScene`'s `share` option, passed by the
  scene system for `scene-detail` only; with a share the 20 ms slice rule is not used and the
  painter pauses where the frame's time is spent), `paintDetailStep` (ambience) and `paintPending`
  (fauna), each clipped to its old per-callback budget. The first paint, the overview, the world
  extension and the pre-paints keep their slices. Where there is no `requestAnimationFrame` (unit
  tests) or a caller gives its own `yieldTo`, nothing changes.
- **Pixels do not change.** Only where the painter pauses moves; the calls and their order stay.

## Consequences
- See devlog 239 for the frames over 33 ms, the worst frame and the time sharpening takes.
- Sharpening takes longer in wall time when the frames are short: the budget caps the share of the
  main thread that painting may take.
- A hidden tab paints at the fallback pace (one 15 ms share per 40 ms) instead of as fast as timers allow.

### Rejected
- **Shorter slices alone** (scene 6 ms, light and creatures 4 ms; four runs next to the ledger):
  frames over 25 ms fell as far (37 to 11), but sharpening took 0.8 s longer (4.5 to 5.3 s, second
  zoom 3.5 to 4.3 s), because every yield costs idle time and the three kinds still add up in one
  frame. The ledger keeps the time (4.55 s, 3.38 s).
- **One pump that runs all three kinds in turn.** The scene's job is an async loop over a generator;
  a pump would have to own it.
