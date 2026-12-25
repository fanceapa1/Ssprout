# ADR 0435: Smooth cuts instead of clips

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0238 (what a painter may do between parts), 0426 (washes multiplied under a clip)

## Context
Visitors can zoom in to three times. In Chromium `clip()` on an `OffscreenCanvas` has no antialiasing, and all
painting happens on such canvases, so every shape painted by clipping ended in a staircase. At the
closest view the painting's pixels are shown two for one, so each step is two pixels tall. A phone's GPU
also dropped what was multiplied under a clip (ADR 0426).

## Decision
Two functions in `src/paint/cut.ts` (docs/systems/paint.md › Smooth cuts):
- `cutTo(layer, ...shapes)`: one `destination-in` fill before a wet layer dries.
- `holdParts(ctx, shapes, options)`, and `holdTo` in one go: for marks laid over a picture that is there already. The shape's box is copied
  to a pooled work canvas. The marks are laid as before, bounded by that box. Then the picture is multiplied by the shape's
  coverage, the copy by the rest, and the two are added.

The marks themselves do not change, so what lies away from the edges stays the same, whatever the blend: in the four
gardens over 99.4 % of the pixels are identical. The box is a clip of whole device pixels, which has no edge to smooth. Large boxes are
copied and put back in bands of rows, so a painter can pause between them (ADR 0238).

### Rejected
- **Painting on a layer of its own, cut and laid down once.** The marks multiply onto what is below, one by one
  and mixed with paper laid `source-over`: on an empty layer they give other colours.
- **A larger mask, scaled down.** Four times the pixels for an edge the filled path already gives.
- **Copying with `drawImage`.** Drawing from a canvas first copies the whole of it: 18 ms for a box of 200 × 100 on a
  close view's painting, against 0.07 ms with `getImageData` and `putImageData`, which lose nothing on the way.

## Consequences
- One work canvas more per open hold, and a pixel read per band of the copy.
- Clips stay on the stage (smooth there), on boxes, and inside the engine's own washes, where no edge of theirs shows.
- The recorded calls of the converted painters changed, so their pins were recorded again.
