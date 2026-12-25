# ADR 0432: The painting runs on past the world

- Status: accepted
- Date: 2026-12-24
- Amends: ADR 0123 (bare paper above and below the world on tall phones)

## Context
An upright phone shows up to 150 world units above and below the world, more in a window of its own. The sky plates
reach 240 units up and the light's edge rows are stretched over the rest, but two things stopped dead at the world's
edge: the landscape (its last rows still carry pigment, the margins never lift all of it) and the sun's glaze. So there was
a hard line above *Start studying* and a faint one across the sky, in all four gardens. Between two pictures that met on
a fraction of a device pixel, a paler row could show as well.

## Decision
- **The painting's last rows run on** (`src/scene/run-on.ts`): their colour bleeds out into the paper, spreading
  sideways, and thins out along a wandering front (`RUN_ON`: 150 units above, 120 below).
- **The sun's glaze goes on** by its own formula: over the sky above, out with the painting below. These sprites
  (`sunEnds`) are painted only once a view needs them.
- **The sky is mirrored above its own top** where a very tall screen sees past it (no longer: see *Amended*).
- **Pictures that meet do so on a whole device row**, or are added together (`lighter`).
- All of it happens when a view passes the world's top or bottom. A desktop draws what it drew.

### Rejected
- **Painting the world taller.** Other places for every garden's marks, new cache keys and more to paint, for ground that
  is under the page's controls.
- **Fading the painting out before its edge.** It takes 100 units of foreground from the phones, which see least.
- **Mirroring the ground.** The stepping stones would lie there twice.

## Amended 2026-12-25 (devlog 291)
Phones now rest at 1100 units across and pinch out to all 1600 (ADR 0444), so they see 600 units above the world and
far below it. What was enough for 150 units showed there:
- **The ground runs out in tongues**: 320 units at most instead of an even 120, crisp here and soft there; the colour
  sways and spreads on the way, so nothing stands upright.
- **Pictures meet on whole device rows, always** (`laidDown`): adding two half covered rows with `lighter` is exact in
  software, but a GPU leaves a pale line. A painting is laid down to its last whole pixel row.
- **Beside the world** (`pastSides`): while a finger pulls the view past a side, the mirror image is drawn there. It is seen
  for a moment and 45 px wide at most, so its symmetry does not show; at rest no view goes there.
- **The light spreads** (`spreadOf`): its edge row, halved in width again and again, instead of one row stretched. It is
  made on the GPU from a few rows when the light changes, and is one picture to draw.
- **The sky is no longer mirrored.** Its top 120 units dissolve into an even wash of its own colours (`skyEnd`), which goes
  on above. A mirror showed its axis in every cloud, a second moon and sun, and the cut-outs of the plate upside down.
- Strips start where the painting does, not at y 0: a painting may begin above the world.

## Consequences
- Cached paintings stay valid: the strips are made from the finished painting, in main memory (ADR 0426).
- A new layer over the whole world must say what it does past its top and bottom (`pastWorld`).
