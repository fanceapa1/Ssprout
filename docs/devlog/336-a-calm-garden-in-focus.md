# 336 · A calm garden while you study

**Why.** Battery during hours of studying. ADR 0427 promises half rate while the garden is calm, and a phone was seen to draw every frame at rest.

**What was wrong.** `frameStats().why` (new) names what kept each frame.
- **In focus every frame was drawn whole, on phones and desktops.** The camera frames the plant closer than the overview, and only the overview could rest.
- **At rest** the Japanese garden and the coast do keep the promise: a koi or a gull fills the frames between with small parts, and `frames` counts those.
- **The reading at rest came from a fault in `src/plants/system.ts`**: `moving` counts a finished plant whose first fade has not ended, and a fade only goes
  on while the plant is drawn. A plant beside a phone's view keeps the garden from ever being calm. Plants of the saved garden start without that fade.
- **The waterfall and the oasis are never calm**: their scene says so also when the falls are out of the view.

**Changed** (ADR 0427, amended; only `src/render` and the wiring in `main.ts`).
- Half rate in views up to 2.3 CSS px a world unit, so in focus and paused too; parts at any zoom, and none for what moves out of the view.
- While the controls are faded, every third frame in views up to 1.9 (`renderer.ease`). Fast creatures in view keep every frame.
- Every frame while a creature may stand in a part of the view the fauna does not judge.
- `running.ts` prints `why` and settles the plants it adds, so the fault above no longer hides the rest.

**Measured.** `running.ts`, installed Chrome, 390 × 844 at DPR 3, CPU slowed 4 ×, the Japanese garden, 15 plants, 5 s, one run each on a busy machine (load 15):
| | whole frames | main thread | GPU process |
|---|---|---|---|
| focus, controls faded | 303 → 101 | 31 → 18 % | 12.5 → 5.3 % |
| break, controls faded | 302 → 101 | 31 → 14 % | 11.8 → 3.7 % |
| at rest, 4 s | half whole, half in part, in both | | |

The one run alone on the machine was before the plants were settled: the fault held every frame, and both builds read the same.

Whole frames in 4 s with the new build (240 display frames), and what filled the rest:
| | rest | faded focus | paused |
|---|---|---|---|
| Japanese garden, phone | 118 | 87 | 190, a creature beside the overview |
| Japanese garden, desktop | 120 | 80 | 120 |
| coast, phone | 120 | 80 | 120 |
| coast, desktop | 120 | 80 | not read |
| waterfall, both | 238–240 | 239–240 | 240 |
| oasis, both (read before the limits were set) | 240 | 239 | 239–240 |

**Is it smooth?** `motion.ts`'s matching in focus, 95th percentile of a step in device px at DPR 2. Half rate: reflections and motes 0.8–1.2, the coast's foam 0.9–2.0.
Every third frame, up to 1.9: 1.0–1.7, spray on the coast's rocks 2.2. That is about one CSS px, on soft shapes. In the Japanese garden and the coast,
six frames in a row were looked at: no jump. Nobody has watched it live on a phone.

**Tests.** `render/renderer` › calm frames, `render/stray`. `partial-frames` also runs in a close view: a dragonfly at 1.6×, 10 px off of 373 (it is
thin, so its least change is 200 px, not the swallow's 500). The other specs were not run here.

**Left for the painting session.**
- `plants/system.ts`: count a plant in `moving` only while `visible(rec.inst.box)`.
- `scene/system.ts`: `motion.fast` only while the falls are in the camera's view, and a `patch()` round them. The waterfall and the oasis save nothing until then.
- `fauna`: judge creatures in the camera's view, not the overview's; then `restless` can go.
- After a watering the plants are not calm for 9 s while the soil dries.
- A creature that sets off while the page is faded starts up to 50 ms late (33 ms before).
