# 327 · Spots a thumb can hit

**Why.** The spot step opened on all of a plant's spots at once, so on a phone neighbours stood 12 to 19 px apart and covered each other.

**What.**
- Every plant and every spot of the four gardens measured, distance to the next target on a 390 px phone:

| Garden | Plant-and-spot pairs | under 24 px before | under 36 px before | under 36 px now |
|---|---|---|---|---|
| Japanese garden | 950 | 295 | 695 | 0 |
| Waterfall | 821 | 130 | 469 | 0 |
| Oasis | 748 | 161 | 453 | 0 |
| Coast | 387 | 77 | 119 | 0 |

- The step opens as far out as keeps the circles apart, on the place with the most free spots. Spots still too close share a circle with
  their number, which opens. Marks on the edge show where more lie, and bring them in (ADR 0449).
- Taken spots are squares again, not only blue.
- During a session the button that leads out to the usual view turns into *Growing plant* there, which leads back.
- A message moves when the view comes to rest with a button under it. On a phone on its side it is narrower than the room beside the button.

**Tests.** `placement-view.test.ts` (every pair, eight sizes), `placement.test.ts`, `stage-camera.test.ts`; the phone spec in `ui-start-flow.spec.ts`
and `pickSpot` for every other spec.

**Left.** A thumb on a real phone.
