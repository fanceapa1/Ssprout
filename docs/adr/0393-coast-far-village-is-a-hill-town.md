# ADR 0393: The coast's far village is a hill town of cubes, with windmills and a chapel on its terrace

- Status: accepted; amends the village paragraph of the coast's Rock section (GB1)
- Date: 2026-12-06
- Builds on: ADRs 0330 (paint parts), 0384 (the owner's window), 0389 (the pine's crown)

## Context
The far village was twelve whitewashed boxes, each a flat rectangle with a flat shade strip, scattered
over a grey hump with a blue-domed chapel on top. In the owner's window (the hill is 250 × 85 CSS px
there) it read as clip-art, "the city in the background still looks unfinished". The research had left
windmills out as a postcard cliché; the owner's brief now asks for them.

## Decision
- `VILLAGE` (`layout.ts`) is a list of **house blocks**, not houses: five tiers of three blocks from the
  harbour up, a few outskirts, each tier lying on the row grid `VILLAGE_BASE`/`VILLAGE_STEP`
  (397, every 4.7 units). `VILLAGE_CUBES` (`shapes.ts`, seed `coast-village-3`) fills them with cubes
  row by row, back (highest) first: a lit front, a roof plane and a shade side receding up and to the
  right (the scene's light is from the left), an upper storey set back on some, small windows, blue
  doors and shutters, flat roofs, a few barrel vaults, a very few tiled roofs, a few ochre and rose
  walls. Density falls with height; a gap leaves a lane.
- The chapel moves from x 232 to **266** and stands on a stone terrace, so the pine's crown (to x 228)
  clears its bell wall. **Two windmills** (`WINDMILLS`) stand on the ridge to its right.
- The sea's reflection of the village (`paint-water.ts`, unchanged) follows the blocks; the village step
  adds a broken pale reflection of the waterfront rows under the quay.
- Night: the lit windows are picked across the whole town, and the quay has a lamp (`HARBOUR.lamp`).

## Consequences
- Paint cost: `far-hill` 38 → 40 ms and `village` 19 → 37 ms (dev server, 1470 × 694 at DPR 2), longest
  part 2.2 ms and 1.3 ms; about 22 ms more in all.
- Pins moved: rock (overview, detail), water (overview, detail: the sea reads `VILLAGE`) and the
  daylight sunrise, sunset and night plates (their warmth and lit windows follow the town); midday
  unchanged.
- The skyline, the hill's outline, the harbour's quay, mole and boats and the wildlife's regions are
  unchanged; no contract change.
