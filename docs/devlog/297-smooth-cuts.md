# 297 · CL1: Smooth edges instead of clips

**Why.** `clip()` on an OffscreenCanvas has no antialiasing, and every painting is made on one. Devlog 293 found the staircases
on the Japanese garden's boulders and stepping stones and mended those by hand. This is the shared way (ADR 0435).

**How visible each was.** Every clip of the four landscapes was recorded while they were painted, and the finished picture
read on both sides of its edge. Below: world units of edge with a clear step in tone (more than 14 of 255), at
the scale of a close view (2.8 px a unit, shown 1.6 and 2 times larger at zoom 2.5 and 3 on a desktop at DPR 2).

| Garden | Edges, most visible first |
|---|---|
| Coast | terrace walls 4030; sea rocks and seams 1940 (up to six washes each); the sea's own box 1120; headland 1060; pool stone 760; shelf 760; platform 620; pools 400; temple 440 |
| Oasis | shade on the houses 5320; house and tower fronts 2660; garden walls 1780; bluff 1530; basin 940 and its coping 790; channels 1050; oued 410; outcrops 240 |
| Waterfall | cliff 1520; buttress 1060; shore stones 1330; pool 600; gorge 670; stream 380; far ridge 210 |
| Japanese garden | boulders 1660, stepping stones 1300, pond 860 (devlog 293); roof 540; shore stones 360; wall 270; post 50 |

The clips inside the engine's own washes (`wetInWet`, `stone`, `waterBody`) cross the most units and show none: each of
their fills is a few hundredths strong and ends elsewhere than the last.

**What.**
- `src/paint/cut.ts`: `cutTo` for a wet layer, `holdParts` and `holdTo` over a picture that is there. Studio: `smooth-cuts`.
- All of the table but what 293 did, the light of the coast and the oasis on their water, 18 creatures (birds, heron, koi, trout, frogs,
  crab, cat, insects) and four plants (colocynth, mizubasho, wasabi, peacock's tail).
- Compared with the pictures before: 0.1 to 0.6 % of a landscape's pixels differ at all, along those edges only.
- The boulders, stepping stones and pond that 293 cut by hand use the shared cut.

**Cost.** A whole landscape at the overview's scale (1.84 px a unit), old and new by turns in headless Chromium, everything rasterised,
least of five each, on a busy laptop: Japanese garden 2.47 → 2.47 s, waterfall 3.17 → 3.18 s, coast 5.51 → 5.71 s (+3.8 %),
oasis 4.88 → 5.09 s (+4.2 %). The old code against itself differs by up to 2.4 %. The copies and cuts themselves take 6 to 80 ms.
- The first version cost 7 to 12 %, though its cuts took milliseconds. Its box was an object `{ x0, y0, x1, y1 }` with
  fractions, the shape the drying pass uses for its box of whole pixels. The JavaScript engine then seems to keep fractions in every object of that
  shape, and the drying of everything painted afterwards got slower (docs/systems/paint.md › Performance).

**Left.**
- Skies: the plates are still clipped at the coast's temple and at the skylines, where the land covers the edge or it is faded.
- `ambience/cast.ts`: a boulder's shadow is clipped at the water and at the stones before it, on a plate of 0.4 px a unit.
- On the stage (water, plants' reflections, weather) clips stay: a page canvas smooths them, and a copy per frame costs too much.
