# 317 · The garden cards' pictures, taken by a script

**Why.** Every garden ships a picture for its card (ADR 0446). Taken by hand, they went out of date with each repaint and
nothing noticed.

**What.**
- `npm run stills` (`scripts/stills.ts`) paints each garden and writes its `thumb.webp`: noon, no plants, no creatures,
  device pixel ratio 2, same sizes and framing as before. `shots.ts` and it share `scripts/dev-server.ts`.
- `sprout.drawGarden(canvas)` (`?dev`) draws what a card shows, before its torn edge.
- `garden-stills.spec.ts` fails when a shipped picture no longer looks like its garden, and names the script.
- All four pictures taken again, with the repainted Japanese garden and waterfall. The old ones had a bird on a rock,
  fish and goats in them.

**Measured.** The furthest of 32 × 20 squares, in levels of 255; the spec allows less than 4.
| | unchanged | one colour changed |
|---|---|---|
| Japanese garden | 2 | 10 (the roof's brown) |
| Waterfall | 2 | 3 (a maple's middle green: too small to be noticed) |
| Oasis | 2 | 15 (the soil) |
| Coast | 2 | 5 (the olive's leaves) |

Taken again after a merge that changed no painting, all four files were the same to the byte.

**Tried and dropped.** Painting smaller in the spec, to be quick: unchanged gardens were then 9 to 12 off, as far as a
changed roof. Writing each file as it was taken: the dev server reloads the page when a file under `src/` changes.

**Left.**
- The spec takes half a minute to a minute a garden on a busy laptop with the dev server; not timed on GitHub yet.
- The unchanged readings are from macOS. If Linux paints a little differently, the tolerance is the number to look at.
