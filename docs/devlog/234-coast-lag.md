# 234 · GO5: The coast's lag, measured and the worst of it fixed

## What
The owner: "more optimizations, too laggy right now", about the Greek coast
(`?dev&scenery=coast`). The orchestrator's look in the owner's tab (dev server, 1470 × 694 at
DPR 2, 15 plants) found a steady 60 fps at rest, one freeze of about 150 ms and five frames over
33 ms when zooming in, and 15–18 s to open on a busy machine. This task measured the production
build, ranked what costs, fixed the two worst (ADRs 0390, 0391) and measured again. No pixel
changed: every pinned hash holds without re-pinning, and the new pins were taken from one-call
paints (the cat's and the lizard's from the old code itself).

## How it was measured
- `npm run build`, served by `vite preview`, the old and the new build side by side
  (`dist-before`, `dist-after`), alternated inside each round so the load cancels out.
- **Chrome for Testing in new headless mode with its Metal GPU** (Playwright's
  `executablePath`). Playwright's default headless shell rasterises with SwiftShader: there the
  coast draws at 16 fps at rest with 18 ms of work a frame, every glide frame is a 110 ms task, and
  nothing it says about lag is about the owner's Chrome. With the GPU the rest frame is 0.5 ms,
  like the owner's.
- Desktop 1470 × 694 at DPR 2; phone 390 × 844 at DPR 3 with `Emulation.setCPUThrottlingRate` 4.
  A fresh context per run (cold paint cache, service worker blocked), the state seeded in
  `localStorage` before the page loads: 15 finished plants in the garden on view (`addPlants(15)`,
  seed 5).
- Opening: the `sprout:boot:*` marks, then `scenePainted()` and `plantsReady()`; `sceneStats()`
  per step; `skyStats().paintMs`; long tasks (`longtask`) and long animation frames with their
  scripts (`long-animation-frame`).
- Zoom: `camera.autoFocus(false)`, overview, settled; then `zoomTo(2.5, centre, { animate:
  true })`, a pan (`glideTo` 250 units right, 60 down, animated), `overview({ animate: true })`. Each
  waits for the glide to end without `settle()` (which would cut), then for the scene's and the
  light's detail, then 1.2 s. Frame intervals from a `requestAnimationFrame` loop; "rest" is from the
  glide's end to the end of the detail.
- Profiles: CDP `Profiler` at 200 µs, mapped back through the build's source maps.
- The zoom: medians of 5 runs at a load (1 min) of 3.2–5.3. The opening and the switch: 9 rounds,
  each with the old and the new build; five rounds started at a load of 6.4–8.1 (the other agent's
  jobs ending). Their pairs still match, so the tables give the medians of all 9; the four rounds
  under 6 alone give the same picture (coast landscape 4.17 → 4.39 s, the first run of a round
  being the slow one). The phone: 3 runs. Scripts and raw runs in the session scratchpad, `go5/`.

## The answer in numbers (production build, owner's window)
- **Opening the coast takes 4.2 s to the first garden frame and 5.3 s to a finished picture with
  its 15 plants, the same as the oasis (4.2 s, 5.3 s); the Japanese garden 2.2 s and 3.1 s.**
  The dev server's 15–18 s was the unbundled code on a busy machine. The fixes do not change it.
- **Zooming in, the worst freeze went from 151 ms (median; 145–202) to 65 ms (0–131), and a pan
  at the close view from a 105 ms freeze to none.** The oasis has 105–107 ms freezes in both.
- Switching to the coast from the Japanese garden: 4.8 s to the garden, 6.1–6.3 s with its plants
  painted, before and after.

### Opening (cold paint cache, 15 plants; medians of 9 paired runs, before → after)
| | coast | oasis | Japanese garden |
|---|---|---|---|
| script runs (`sprout:boot:start`) | 0.12–0.19 s | 0.14 s | 0.13 s |
| first garden frame (`landscape`) | 4.22 → 4.20 s | 4.24 → 4.26 s | 2.24 → 2.24 s |
| painting complete (`scenePainted`) | 5.33 → 5.35 s | 5.28 → 5.30 s | 3.08 → 3.10 s |
| plants ready | 5.35 → 5.37 s | 5.31 → 5.32 s | 3.10 → 3.12 s |
| scene paint, CPU | 2.69 → 2.71 s | 3.04 → 3.03 s | 1.48 → 1.49 s |
| its longest part | 19 → 21 ms (land) | 14.5 ms (grove) | 18 ms (meadow) |
| sky plates, CPU | 503 → 508 ms | 286 → 285 ms | 296 → 293 ms |
| tasks over 50 ms | 5 → 5 | 6 → 6 | 4 → 4 |
| longest task (the sky plates' frame) | 330–577 → 322–518 ms | 198–291 ms | 195–374 ms |

The coast's longest opening task was 325–345 ms before 16:50 and 506–577 ms after, in both builds:
the dev clock follows the real hour, and from then the light blends midday with sunset, so the
first frame paints two sky plates. The pairs in each round match.

Scene steps (coast, ms CPU / longest part, before): far-hill 63/2.9, sea 280/6.7, caique 16/2.4,
village 22/1.6, promontory 224/8.1, temple 29/2.9, beach 95/7.5, pools 24/1.8, land 399/19.8,
walls 444/10.7, beds 236/9.7, cliff-foot 33/5.1, platform 44/5, shore-rocks 327/7.6, shore
107/6.1, maquis 120/8.6, olive 100/12.6, pine 56/11, margins 42/15.9. The plant sprites paint in
the worker: plants are ready 15–25 ms after the painting. The light plates come from the boot's
idle callbacks: `scenePainted` is 1.1 s after the first frame in every garden.

Long tasks while opening the coast (desktop, before): the main chunk's evaluation 190–210 ms, the
sky plates' frame 330–580 ms (`paintCoastSky` about 410 of it), then 180–200 ms frames: the light
plate composed when its cache lookup answered (`coastShadows` 113 ms), the cat's first paint
(122 ms), the night edge. On the phone (4×): landscape at 10.3 s, painting complete at 27.8 s
(the strip's extension, rank 6), the sky plates' frame 1.3 s, 27 tasks over 50 ms; after the fixes
10.2 s, 28.4 s, 1.3 s, 28 (three runs each).

### Switching to the coast (from the Japanese garden, `showScenery`, then 15 plants)
| | before | after |
|---|---|---|
| garden shown and painted | 4.79 s | 4.79 s |
| plants ready, light in place | 6.13 s | 6.30 s |
| frames over 33 ms / longest task | 12 / 365 ms | 12 / 389 ms |

## Ranked: what costs (before the fixes)
1. **After a zoom in, the cat's sharper sprites in one idle callback: 145–202 ms** (median
   151; phone 240–270 ms). The fauna's art follows a resting camera (ADR 0188); the soft copy keeps
   drawing and the sharp one is queued for idle time with an 8 ms budget, but one queued entry was
   a creature's whole set, the cat's 25 fur-washed sprites. **This was the owner's 150 ms freeze.**
   The green lizard's 5 sprites came next: 90 ms (phone 360 ms).
2. **After a zoom or a pan, the light plate's detail in one idle callback: 74–106 ms** (phone
   150–320 ms). `paintDetailStep` painted a whole phase per callback; the coast's own shadows are
   big glazes (the promontory's shade, the walls' faces and their cast shade), each a large wet
   layer at 2 px per unit. The oasis has the same (95–106 ms, its own `oasisShadows`).
3. **Opening, the sky plates painted inside the first garden frame: 503–642 ms** of painting
   (oasis 289, Japanese garden 295), the longest task of the opening (325–411 ms, oasis 199). The
   coast's sky is a large wet-in-wet wash and glazes cut round the temple, and its sea plate; on the
   phone 1.0–1.3 s in one frame. Not fixed (see Left).
4. **The scene's detail repaint after a zoom, 3.1–3.7 s cooperative**: 4–18 frames of 33–50 ms
   while it runs (its slices are 20 ms, ADR 0226). These are the owner's "frames over 33 ms". Not
   fixed: shorter slices make it take longer.
5. **A creature drawn for the first time paints its whole set inside that frame**: 89–135 ms on
   the desktop now and then at a glide's start, 200–630 ms on the phone (the gull 273, the rock
   thrush 439 in a profile). They come with arrivals, so they land at random in both builds.
6. **The phone's overview strip extended to the whole world** (ADR 0189): a second full paint of
   9.2 s of CPU at 4× throttling, cooperative, between the landscape (10.3 s) and `scenePainted`
   (27.8 s). Not a freeze; the same in the oasis.
7. Small: the coast's light plate at the overview composed in a frame (113–180 ms on the phone);
   the tortoise's `needs` (95 ms in a phone frame); the paper texture at boot (145 ms on the phone,
   every garden).

What was not the problem: the coast's scene paint. Its cold paint is 2.7 s of CPU against the
oasis's 3.0 s, its longest part 18–22 ms (land), and it opens at the same moment as the oasis.
GR1's question (a part's time holds Chromium's raster backlog) is real but small at the owner's
window with the GPU: no paint part over 22 ms. The zoom glides themselves run at 60 fps in every
garden (p95 16.8 ms).

## Fixes
- **ADR 0391: a creature's sprite set a sprite at a time.** `ArtCache.getParts(key, make)` takes a
  generator of pieces: drained when the part is needed at once (as before), stepped a piece at a time
  by `paintPending` from the idle queue. The cat (`paintCatParts`, 25 pieces) and the green lizard
  (`paintGreenLizardParts`) use it. Each sprite has its own painter and seed: the recordings of the
  pieces equal the one-call painters' (pins taken from the old code).
- **ADR 0390: a light plate's detail in parts.** `castPlateParts` is the plate's marks as
  `PaintParts` (the shared shadows pause inside every glaze and wash); `LightPainters.shadows` may
  return parts, and the coast's do (`coastShadows`, `withinParts` keeps its clip across pauses);
  `paintDetailStep(budgetMs)` keeps a plate under way and the ambience gives it 8 ms per idle
  callback. A plate painted one part per step records what one painted at once does (pins taken
  with no budget); the coast's and the oasis's plate pins hold.

## Zoom, before and after (medians of 5, ranges in brackets)
Desktop, 1470 × 694 at DPR 2, zoom 1 → 2.5 about the centre, then a pan, then back. "Longest
task" is the longest task from the glide's start to the end of the detail repaint. The glides
themselves were already smooth (p95 16.7–16.8 ms in every case, before and after).

| | coast before | coast after | oasis before | oasis after | Japanese garden |
|---|---|---|---|---|---|
| zoom in: longest task | 151 [145–202] | 65 [0–131] | 107 [104–150] | 105 [99–113] | 53 [0–67] |
| zoom in: tasks over 50 ms | 3 [3–4] | 1 [0–1] | 3 | 3 | 1 [0–1] |
| zoom in: worst frame | 167 [133–183] | 67 [50–133] | 150 [133–183] | 133 [133–150] | 100 [100–117] |
| zoom in: frames over 33 ms after the glide | 12 [4–18] | 9 [5–18] | 16 [13–18] | 18 [16–19] | 4 [4–10] |
| pan: longest task | 105 [103–156] | none | 106 [105–108] | 105 [101–110] | 50 [0–81] |
| pan: worst frame | 83 [83–133] | 33 | 83 | 83 | 33 [33–67] |
| zoom out: longest task | none [0–55] | none [0–89] | none | none | none |
| detail repaint (rest → sharp) | 3.6 s [3.1–3.7] | 3.2 s [3.1–4.4] | 4.7 s | 4.3 s | 2.1 s |

The coast's remaining over-100 ms frames (131 ms in one run of five, 89 ms in another) are a
creature's first paint at the glide's start (rank 5); they come and go with arrivals and showed in
the old build too.

Phone, 390 × 844 at DPR 3, 4× CPU throttling (medians of 3):

| | coast before | coast after |
|---|---|---|
| zoom in: longest task | 536 [534–543] (in a profile: the lizard 358, the cat 270 and 248, the light 260) | 214 [199–278] (a creature not yet in pieces 279, a lizard sprite 110) |
| pan: the light plate's detail task | 307–315 | none |
| pan: longest task | 335 [315–606] | 379 [60–610] |
| zoom out: longest task | 216 [0–512] | 217 [0–534] |

On the phone, what is left after a pan or a zoom out is creatures drawn for the first time inside
a frame (200–630 ms; rank 5), which land at random in both builds: a pan's median moved from 335
to 379 ms on three runs without the light's 310 ms task being in any of them.

## Left (with what each would gain)
- **The sky plates at the opening** (rank 3): paint them in parts before the first garden frame,
  between the scene's paint slices. `ScenerySky.paint` would have to return parts in all four
  gardens and `sky-light` compose would defer a missing plate; a redesign of the plates' contract.
  Gain: the opening's longest task 325–411 ms → about the scene's 20 ms slices on the desktop, about
  1.3 s → a few tens of ms on the phone; the time to the landscape unchanged.
- **The other creatures' sets in pieces**: the rock thrush (279 ms in a phone idle callback after
  the fixes), the gull, the crab, the dolphin, the octopus; the lizard's body sprites are still 110 ms
  each on the phone. Each is the same small change as the cat's. Gain on the phone: 200–280 ms → the
  largest single sprite.
- **A creature's first paint outside the frame** (rank 5): paint its set in idle pieces when it is
  scheduled to arrive, before its first draw. Gain: the 89–135 ms desktop and 200–630 ms phone
  frames, but an arrival could start a little later, which is a behaviour change to agree first.
- **The oasis's and the waterfall's own shadows as parts** (the coast's pattern): the oasis's
  105 ms task after a pan or zoom would go the way of the coast's.
- **A shorter slice for the scene's detail repaint** (rank 4): 12 ms instead of 20 would keep most
  frames at 60 fps during it, at about a third more wall time for the sharp view.
- **The phone's world extension** (rank 6): it repaints the strip it already has. Painting only the
  sides is not bit-identical (marks and blurs cross the seam).

## Tests
- `ambience/cast-detail-parts.test.ts` (GO5.1): detail plates one part per step against pins of a
  one-call paint (coast sunset and noon, Japanese garden sunrise); the coast plate pauses 40+ times.
- `fauna/art-cache.test.ts` › a part made in pieces, `fauna/creatures/pieces.test.ts` (GO5.2).
- Pins unchanged: `scenery/coast/daylight`, `scenery/oasis/daylight` and the rest of the unit suite.
- Run after the last rebase on `main` (the far village, devlog 233): `npm run typecheck`; the unit
  suite with one worker, 3078 tests (one failure on the way, `fauna/dev.test.ts`'s bench, which
  stubbed `ArtCache.get` only and so painted the cat for real; it now stubs `getParts` too); e2e,
  one spec at a time: `sceneries` 13, `scene` 5, `camera` 16, `lazy-painters` 1, `studio` 38, all
  passed.
- The coast's sunset detail pin was taken again after the rebase (devlog 233 moved the sunset
  warmth on the village); the parts run matches the one-call paint there too.

Shared files touched: `src/ambience/cast.ts`, `src/ambience/ambience.ts` (ADR 0390),
`src/fauna/sprite.ts` (ADR 0391), the `LightPainters` contract (`docs/ARCHITECTURE.md`); not
`src/main.ts`, `src/scene/**` or `src/camera/**`.
