# ADR 0452: A space for each garden, and voices at a distance

- Status: accepted
- Date: 2026-12-25
- Amends: ADRs 0100, 0283, 0303, 0376

## Context
All places shared one 2.6 s reverb, and every bird sang from the same distance: only its side
changed. Birds came as single chirps at random moments, which is not how birds sing, and the ear
notices each of them. The Japanese garden, the falls and the coast shared one cricket.

## Decision
- **Each garden has its own space** (`spaces.ts`): the pond's hedges and wall (1.3 s), the gorge's
  rock (2.1 s), the ksar's earthen court (0.9 s, close early reflections), the open cove (1.1 s, the
  cliff's late answer). The reverbs are shorter than the old one and built when first needed. A
  change of garden cross-fades from one to the other.
- **The planner puts each voice at a distance** (`DISTANCE`): farther is quieter (up to 9 dB),
  duller, more reverberant and nearer the middle (`atDistance`). The recipes stay as they are.
- **Singers sing in bouts**: a tit or a white-eye sings two to four strophes of one song from one
  perch, then nobody for at least 20 s. Crickets sing a run of chirps, then rest.
- **Each garden has its own night**: the bell cricket (suzumushi) in the two Japanese gardens, a
  field cricket in the oasis, a tree cricket's low trill on the coast. The gorge gets the wren.
- **Focus holds the garden back, a break opens it.** In focus the beds sit 1.5 dB lower, their top
  is softened at 9 kHz and voices are a third fewer; in a break everything is a little more alive.
  Both take 8 s. A pause still answers at once.

## Consequences
- `AudioActivity` has an optional `resting`; `MixParams` has `leaves` and `space`.
- Three new event kinds (`wren`, `bellcricket`, `treecricket`) on the existing layers, so the
  mixer's sliders govern them and no stored mix changes.
- This replaces the fuller, warmer bed a running session had (ADR 0100): the session is when the
  sound should ask for least.
