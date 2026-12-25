# Camera

`src/render/camera.ts` (maths and controller), `src/render/hand.ts` (fingers), `src/ui/stage-camera.ts` (gestures, controls,
focus), `src/ui/flick.ts` (a finger's speed), `src/ui/plant-card.ts` (the plant card), `src/plants/hit-test.ts`, `src/plants/notes.ts`,
`src/dev/camera-debug.ts`. ADRs 0160–0168, 0444; SPEC §12a.

## Model
- The renderer's base viewport (`createViewport`) is the **overview**, zoom 1: the resting view. It is the cover view, except on an
  upright phone (`uprightPhone`), where it shows `REST_W` = 1100 units of the width, halfway between the top bar and the timer
  (`phoneTop`, with at most `SKY_ABOVE` units of sky). `REST_W` may be anything from 600 to 1600; nothing else changes with it.
- **Closeness** is measured from the cover view: `coverZoom(base)` is 1, on a phone `REST_W / 600`. Every zoom
  named below is a multiple of it.
- A **pose** is `{ zoom, x, y }`: the world point at the stage's centre.
  `composeView(base, pose)` returns an ordinary `Viewport` (scale × zoom, the pose at the stage's
  centre); at the overview pose it is `base` itself.
- **Limits**: `maxZoomOf` = `MAX_ZOOM` (3) × the cover view; `minZoomOf` = 1, on a phone the zoom that shows all 1600 units. `clampPose` keeps the view inside `reachRect(base, zoom)`: the
  overview's visible rect at zoom 1, widening to that rect ∪ the world by `FULL_REACH_ZOOM` (1.25)
  — an upright tablet can look at the garden's sides its overview crops, a wide stage at the sky's top. A phone reaches both sides at
  every zoom. Up and down it stays where `phoneTop` puts it while the painting is smaller than the screen, then goes on past the world by
  `PAST` (150 units), below also by `BELOW` (what lies under the timer, and 60 units). `slack` (CSS px per
  side) lets the view go past the edge under a card (`camera.setInset`).
- `zoomAbout(base, pose, zoom, screenPt)` keeps the world point under the pointer still;
  `panBy(base, pose, dx, dy)` moves the painting with the hand; `framePose(base, rect, opts)`
  frames a plant box: about 46 % of the frame's height (0.9 × of its width at most), zoom
  1.6–3, its centre at 42 % / 58 % across (the side of the garden it stands on) and 54 % down,
  in the stage minus `inset`.

## Fingers (`hand.ts`, ADR 0444)
`grab()` when a finger lands or their number changes, `drag(from, to, factor)` per movement, `release(speed)` when the last lifts.
| | |
|---|---|
| Inside the limits | 1:1; a pinch keeps the world point between the fingers there while it moves and zooms |
| Past an edge | `give`: 0.55 of the pull at first, at most `EDGE_GIVE` (15 % of the stage); a pinch at most `ZOOM_GIVE` |
| An axis with nothing off the screen | stays put; pinched out past the limit, the painting shrinks about its middle on every window |
| After the lift | the speed falls by `FLING_TAU` (0.5 s, iOS's 0.998 per ms); at an edge and past it a critically damped spring (`SPRING` 14 rad/s) |
| A new touch | stops it where it is, without a jump, and does not press the plant there |
| A card closes while the view runs on | the limits change at once (`Pull.reach`), the spring brings the view back inside |
| A lift that was never told (a lost `pointerup`) | the next first finger (`isPrimary`) clears the ones left over |
| Reduced motion | firm edges, no running on |

`flick.ts` takes the speed from the last 90 ms; a finger that rests 60 ms before it lifts does not flick. `settle()` ends a fling where it would have ended.
While the view runs on, `moving()` is true, so the sharp repaint waits for the rest.

## Glides (`createCamera`)
- `glideTo`, `focusRect`, `overview`, `zoomTo`: van Wijk & Nuij's path (`glidePath`, ρ 1.35)
  timed by `glideSeconds(length)` (0.75–1.9 s) and eased with `easeGlide` (half a cosine). Poses
  are clamped every frame.
- `zoomBy(factor, about)`: gesture follow — the target zoom accumulates, the pose approaches it
  with τ = 75 ms; `{ instant: true }` (touch pinch) applies it at once. `panBy` is immediate.
- A new window size (`setBase`) keeps the point in the middle and the closeness (× `coverZoom`), also of a glide under way.
- Input interrupts (`interrupt()`); `settle()` finishes a glide or follow now.
- Reduced motion: every glide and follow is a cut.
- `update(dt)` is called by the renderer at the top of every frame with the frame's `dt`.
- `moving()`: a glide or follow, or less than `REST_S` (0.25 s) since the pose last changed.
  `detailView()` is the glide's destination (or the follow's target), else the view once it
  rests; `detailVersion` bumps whenever it changes. Caches key off it (below).
- `onChange(fn)` after every pose change and when a move starts or rests.

## Renderer integration (ADRs 0160, 0161)
- `renderer.camera`; `renderer.viewport` = the camera's view; `renderer.baseViewport` = overview.
- `SystemContext.viewport` stays the overview (init is not re-run on camera moves);
  `SystemContext.camera` is the live `CameraView` (`view`, `detailView`, `detailVersion`,
  `moving`, `isOverview`). `FrameInfo.view` is the view a draw is for.
- World layers are drawn through the view; the **paper is screen-fixed**.
- Background: overview cache (blitted as a sub-rect while moving), resting-view cache (built when
  the camera rests), direct draw while moving outside the overview's crop.

## Detail for a close view (ADRs 0163, 0165)
Systems poll `camera.detailVersion` in `update` and, **once the camera rests**:
| System | What | Cap |
|---|---|---|
| Scene | repaints the view's rect (+40 units) cooperatively, cross-fades it in; detail boulders/tufts; extends the overview painting to the whole world the first time a view leaves it | 2.8 px/unit (`maxDetailScale`) |
| Sky (`SkyLight.setDetail`) | upscaled plates under the view + sun, moon, stars punched sharp | 3 px/unit |
| Light plate (`CastLight.setDetail`) | grade wash upscaled, marks (shadows, crown lights, window light, stars) repainted, one phase per idle callback | 2 px/unit |
| Plants | plants in the view (+12 %) at `resolutionBucket(detailView.pixelScale)` (requested at the glide's start), others at the overview's; far-off high-res sprites evicted at rest | 6 px/unit, 2048 px per side |
| Fauna (ADR 0188) | parts at the resting view's pixel scale, painted in idle callbacks while the overview's parts keep drawing; two resolutions kept | 6 px/unit |
A layer uses its detail only when it covers the whole visible world rect of the draw, so its edge is
never on screen. The detail and the overview are the same painting at two resolutions (ADR 0185:
world-anchored flow, the rng kept in step, a continuous paper margin; ADR 0186: close-up marks
painted into both from world-anchored cells), and the detail fades in as an exact lerp. Plants read
as solid paint at every zoom (ADR 0187). Back at the overview the scene's detail painting and the detail plates go.

## The view during a session (ADR 0168, docs/research/ui-revamp.md §5)
`index.ts` calls `stageCamera.follow(timer.state())` on every tick and refresh, from the garden's first paint on.

| Timer | View | Other plants |
|---|---|---|
| `focus` | close on the growing plant | pale |
| `break` | the whole garden | full colour |
| `paused`, `still`, `ending`, `done` | as it is | full colour (`ending`: still pale) |
| nothing running | the whole garden | full colour |

- `session:start` and `session:switch` always go to the plant. Otherwise a view **the person has moved** (wheel,
  drag, pinch, keys, *Whole garden*) stays until the next start or switch. Opening a plant's card does not count.
- Choosing a spot shows the whole garden. A phone then frames all of the plant's spots above the sheet (`placement.ts › spotsPose`), and a tap
  means the nearest circle (`nearestSpot`). An upright tablet whose view holds none of them goes to the nearest at `FULL_REACH_ZOOM` (`showSpot`). Given up, it returns to the plant.
- A window that changes size (a phone turned on its side) frames the plant again, unless the person has moved the view.
- A page opened in the middle of a session goes to its plant once the garden is painted. A visit moves nothing.
- **Framing** is `focus-frame.ts › focusFrame(stage, mode, timer, box)`, pure, on the plant's full-grown box, so the
  view rests while it grows. In this order: (1) **never bare paper**; (2) nowhere over the plant more than 15 % of the timer's wash (`CLEAR`, with
  the real shape from `session/wash.ts`), and all of its painted part in the window and beside the rail's navigation; (3) else the least wash, over the
  plant's foot and never over its upper half. It takes the first good one of: the middle of the stage (54 % across, 60 % on the
  rail); beside the timer; above it; above it and closer; then every place and closeness down to the whole garden, the usual ones first.
  A phone and an upright tablet start with *above*.
- Only a phone's view may pass the world's lower edge, where the painting runs on (ADR 0432): see *Limits*.
- *Done* has more text than focus and the view does not move for it, so `DONE_ROOM` is kept free as well: a longer first line, and a
  note that also names a planned session.
- The timer's place is its box with the buttons shown, so the view does not move when the block settles on a phone.
  Where it cannot be measured (hidden while a spot is chosen) `usualTimer` stands in.
- `focus-frame.test.ts` goes through every spot of every garden in six windows and counts the plants with some wash on their foot. Trees at the right edge
  of a phone on its side stand partly under the navigation while it shows.
- **Pale plants**: `CameraIntegration.emphasize(id)` → `plants.setEmphasis` (docs/systems/plants.md). Off while a card is
  open, on a visit, and with `sprout.camera.autoFocus(false)`.

## Gestures and controls (ADR 0164)
The wheel (with or without ctrl/⌘) and the trackpad pinch zoom about the pointer (`ui.stage.onZoomGesture`);
double-click ×2 (at 3×: the whole garden); the mouse drags where there is more to see (`canPan`); fingers as above;
`touch-action: none`, and Safari's own `gesture*` events are stopped on the stage. A finger's double tap goes to 1.5 × the cover view (at least ×2) at
the point, or back to the resting view when it is closer than 1.3 ×; held and moved, it zooms about the point (130 px for a factor of e).
A finger's target is at least 40 px round every plant (`plantUnder`); a tap that only hits that, not the paint, opens the card after the double-tap time. A tap whose `pointerdown` is `defaultPrevented` presses nothing: it only brought the faded controls back
(`session/quiet.ts`). A drag that starts so pans at once. − / + show on desk only; "Whole garden" shows away from the resting view, as an icon on touch
layouts; on a phone its name is "Usual view". `.zoom` in `plant-card.css`: bars like the others. + / = / − / _ / 0 / arrows / Enter on the focused canvas.
Cursor: a hand over plants, `grab` when zoomed.

## Plant card (ADRs 0166, 0167)
A click/tap hit-tests painted pixels (front-most wins). The card (`.plant-story`, a dialog named after
the plant) shows its name and native name, the task with its minutes, the day it was planted (growing: how far and how
long to go), the poetic line, `speciesNote(id)`, what it replaced, and *Rename* (`plantStory()` / `storyLines()`, pure).
On desk it is 300 px wide on the side away from the plant, above the timer or the zoom; on the rail always on the right;
on a phone a sheet over the timer and the navigation, at most 60 % high. Taller than that, it scrolls inside and is then
a keyboard region. The camera frames the plant beside it (inset + slack). Esc, *Close*, bare garden, or anywhere else
closes it; focus returns to the garden. The camera stays until the next block. The hover label stays for
desktop and shares the hit-test; taps open the card.

## Dev API (`?dev`, `window.sprout.camera`)
`state()` (pose, target, moving, gliding, overview, reason, detail, view, autoFocus,
touchAction, cursor), `focusSlot(id)`, `focusPlant(id)`, `zoomTo(z, about?)`, `glideTo(pose)`,
`overview()` (all take `{ animate: false }` to cut), `settle()` (finish, then wait for the scene
detail, the sprites and the light plate's detail), `autoFocus(on)`, `toClient(world)`,
`openCard(id)`, `closeCard()`, `glides()` and `clearGlides()`. `glides()` is a log of the last 20
animated glides, kept by `recordGlides` from the camera's `onChange` (no hook in the camera): one
record `{ reason, from, target, startedAt, endedAt, end }` per glide when it starts, `end` set to
`arrived` (reached its target, by frames or `settle()`), `interrupted` or `replaced` when it ends.
Cuts, reduced motion and gestures are not logged. Tests read it in the same task as the action, so
a glide that a loaded machine finishes before the next round trip is still seen (devlog 58). Also `sceneDetail()`, `lightDetail()`, `skyStats().detail`,
`plants.hitTest(world, tol)`, `ui.state().plantCard`.

## Studio
`camera/playground` (map + stage through the camera, gliding between poses), `camera-detail/moon`
and `camera-detail/shadows` (overview plate vs detail), `close-view/ground`, `/margin`, `/trunk`,
`close-view-plants/solid`, `close-view-fauna/*` (overview vs close view, ADRs 0185–0188), `ui-camera/*` (zoom, the card in
every layout, a message, a plant's name, tips; the seed picks the species, so every note can be read).

## Tests
`hand.test.ts` (1:1, pinch, resistance, fling, spring, catching, reduced motion), `flick.test.ts`, `camera.test.ts` (compose, clamp, reach, slack, zoom about a point, pan, framing, path, easing,
durations, controller), `renderer.test.ts` (camera views, caches), `hit-test.test.ts`,
`notes.test.ts`, `src/dev/camera-debug.test.ts` (the glide log), `sprites.test.ts` / `system.test.ts` (resolution, eviction, culling, hit-test),
`tests/e2e/close-view.spec.ts` (no seams at a pinned close view; a plant as solid at 3× as at 1×; no line where the sky plate ends at night),
`src/ui/focus-frame.test.ts` (a violet and a weeping cherry in each layout; every spot of every garden), `src/ui/stage-camera.test.ts`
(what moves the view and when, on the real camera), `tests/e2e/camera.spec.ts` (focus on start and switch, a break and back, the wheel about the pointer,
drag only zoomed, pinch, double-click, real touches on a phone (drag, flick, pinch to both ends, double tap, a tap beside a small plant), controls, keys, the card, placement while zoomed, detail
painted, glide frame cost, a close view's cost at rest against the overview's (ADR 0207), reduced motion, the
docked card).
