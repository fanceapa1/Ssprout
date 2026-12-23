# 265 · R1: The Greek coast is released

## What
The owner asked for the coast on the site. Every visitor's Gardens section now offers it as the
fourth garden, like the others.
- `src/scenery/coast/index.ts`: `available` is `() => true`; `coastAvailable` is gone. No schema
  change: a garden saved with coast plants, or left on the coast, opens on it.
- The card's picture is shipped (`coast/thumb.webp`, its own midday overview) and the coast is not
  pre-painted (ADR 0399): a visitor who never opens it paints nothing and the page requests none
  of its painters, motion or creatures.
- On a phone five coast plants (Aleppo pine, tree spurge, oleander, Posidonia, sea daffodil) had
  every spot outside the crop, so none could be planted. Placement now glides to the nearest spot
  when the overview shows none (`ui/stage-camera.ts`).
- "Growing on the Greek coast" and "on the Greek coast" (pill, herbarium), not "in the".
- Name, blurb, the 21 species with Greek or Latin names and notes, the sound mix and the four day
  phases were already complete. There are no unlock rules for gardens.
- Tests, SPEC, README, system docs and the test matrix no longer assume it is hidden.

## Looked at
The production build without `?dev` at 1470 × 752 and 390 × 844: open the coast from the Gardens
section, start a session, reload, switch back.

## Left open
- **Phone opening view** (devlog 225, item 6): the upper part is sky, and the village, the olive
  and the dolphins' bay are off to the sides. This is composition, not a framing setting: a phone
  always shows the whole height, and the village (x 232–378) with the temple fits only a 600-wide
  crop at x 250–850, which would lose most planting beds (x 690 and right).
- The hoopoe and the gecko are in the unlock table but have no modules, so they never come.
- The service worker precaches every chunk, the coast's included (as it did before).
- The first switch to the coast paints it then (a few seconds); it is not pre-painted.
- Devlog 225's other open art items still stand, and no one has listened to its sound.
