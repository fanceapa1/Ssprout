# 271 · W1: the path with reduced motion

## What
`wayfinding.spec.ts` › *with reduced motion the path is simply there* failed about 1 run in 3.
The path layer now has no transitions with reduced motion (`ui.css`).

## Why
The reduced-motion rule shortens every transition to 1 ms, and `transition-property` is `all` by
default, so every style change became a transition. The first layout writes the layer's `top`; until
the next frame `getAnimations()` listed that change, and the layer still sat at its old place. The
darker stone's `fill` and each relayout did the same. The path was never missing or partly drawn:
at most it moved into place one frame late, and the first choice of the darker stone was measured
from the old place until the next scroll.

## Test
The first check is unchanged. A second one hides a section, moves the darker stone and reads the
animations in one task, so it fails every run without the rule.
