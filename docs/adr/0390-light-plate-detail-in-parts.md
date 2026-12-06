# ADR 0390: A light plate's detail is painted in parts, a few ms per idle callback

- Status: accepted
- Date: 2026-12-06
- Amends: ADR 0163 (detail for the resting view), cost only; builds on ADR 0238 (engine calls in parts)

## Context
When the camera comes to rest in a close view, the light plate repaints each phase's marks for the
visible rect at up to 2 px per unit (ADR 0163). `paintDetailStep` painted one whole phase per idle
callback. In the coast at the owner's window (1470 × 694 at DPR 2, production build) that callback
took 74–106 ms after a zoom or a pan: the coast's own shadows are big glazes (the promontory's
shade, the walls' faces and their cast shade) and at the detail scale each is a large wet layer.
The oasis had the same, 95–106 ms (`oasisShadows`); on a phone at 4× CPU throttling the coast's
took 150–320 ms. It was the second freeze a person feels after a zoom (devlog 234).

## Decision
- **The plate in parts.** `castPlateParts(p, rng, phase, scene, art)` is the plate's marks as
  `PaintParts`; `paintCastPlate` is `drain(castPlateParts(…))`. The shared shadows pause inside
  each glaze and wash (`p.parts.*`) and after each stroke. The same calls in the same order.
- **A scenery's shadows may come in parts.** `LightPainters.shadows` may return `PaintParts`;
  `castPlateParts` `yield*`s them. A painter that returns nothing paints at once, as before. The
  coast's `coastShadows` is a generator: it pauses inside every glaze and wash, and its clip
  (`withinParts`) stays set across its pauses (nothing else paints on that canvas meanwhile).
- **`paintDetailStep(budgetMs?)`.** With a budget it keeps the plate under way (`DetailJob`: its
  phase, view key, canvas and parts) and paints parts until the budget has passed, then carries
  on at the next call. A new view or a phase leaving the blend drops it. With no budget it paints a
  whole plate, as before (the studio, tests). The ambience passes 8 ms (`DETAIL_BUDGET_MS`, like
  the fauna's idle budget).

### Rejected
- **Culling the marks outside the detail rect.** It would skip rng draws and change the marks that
  are inside.
- **Converting the other sceneries' shadows now.** The shared shadows already pause; the oasis's
  and the waterfall's own shadows still paint whole inside their part. They can take the coast's
  pattern when their owners touch them.

## Consequences
- The plate's pixels are unchanged: a plate painted one part per step records the same hash as
  one painted at once (`cast-detail-parts.test.ts`, pins from a one-call paint), and the coast's
  and the oasis's overview plate pins hold.
- Measured in devlog 234: the coast's pan has no long task left from the light (was 103 ms), the
  zoom's light tasks are gone.
- A detail plate now finishes over several idle callbacks; while the scene's detail painting keeps
  the main thread busy, an idle callback may wait for its 600 ms timeout, so the sharp light can
  land later than before. `whenDetail` (the dev API's `camera.settle`) waits up to 6 s for it.
