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
- **The sky is mirrored above its own top** where a very tall screen sees past it.
- **Pictures that meet do so on a whole device row**, or are added together (`lighter`).
- All of it happens when a view passes the world's top or bottom. A desktop draws what it drew.

### Rejected
- **Painting the world taller.** Other places for every garden's marks, new cache keys and more to paint, for ground that
  is under the page's controls.
- **Fading the painting out before its edge.** It takes 100 units of foreground from the phones, which see least.
- **Mirroring the ground.** The stepping stones would lie there twice.

## Consequences
- Cached paintings stay valid: the strips are made from the finished painting, in main memory (ADR 0426).
- A new layer over the whole world must say what it does past its top and bottom (`pastWorld`).
