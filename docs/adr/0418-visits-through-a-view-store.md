# ADR 0418: Visits in the page, through a view store

- Status: accepted; amended by 0419 (a visited plant can be clicked: the hit test answers for it)
- Date: 2026-12-23
- Builds on: ADR 0240, ADR 0243

## Context
A visit shows a friend's garden in place of yours, and returns, without a reload. A session of
yours keeps running meanwhile, and nothing of the visit may reach your document, its storage or the
sync engine. The plan (docs/research/user-gardens.md §4.3) wanted a store the garden systems read
through, with a separate page (`?visit=`) as the fallback if that reached into too many places
(more than about ten files outside `src/render` and the scenery host).

**What the spike found.** The garden systems get the store and the bus only from the renderer, in
`SystemContext`. Three systems read the store (plants, fauna, ambience), two the bus (plants listens
to `session:water`, fauna emits `fauna:arrived`), and the scenery host follows `state.scenery`. The
scene, the paper, the light plates and the sprite cache know neither. Everything else (controller,
timer, widget, audio, saver, sync, UI) is handed the home store by `main.ts`. So the seam exists
already: the fallback is not needed.

## Decision
- **`createGardenView(home, bus)`** (`src/render/view-store.ts`) gives a `store` and a `bus` with the
  ordinary interfaces, and the `visit` API. The renderer and the host get those two; nobody else does.
  - `store`: the home store until `enter(state, label)`, then an in-memory store of its own whose
    reducer knows only `scenery/view`. Every other dispatch is dropped. Entering and leaving are
    announced as a `state/replace`.
  - `bus`: silent both ways during a visit.
- **`SystemContext.visit`** (0 at home, a new number per `enter`) says whose garden it is.
  `renderer.setScenery(scenery, visit)` switches when either changes, so your pond and a friend's
  pond cross-fade like two sceneries. Plants and fauna treat a new number as a new garden: shown as
  it is, with no fade-in, wither or bloom.
- **Creatures of a visit are never announced.** A silent bus is not enough: the fauna system
  remembers what it has announced, so it would then never announce that creature in your own garden.
- **The host's session rule stays on the home store.** A session that becomes active brings its
  garden into view by changing your `scenery`. Read through the view, coming home would look like a
  session starting, and would move you to its garden.
- **The host keeps the camera's place** when a visit begins and cuts back to it on return, unless
  your garden on view changed meanwhile.
- **The Gardens cards take no picture during a visit.** `drawOverview` draws what is on the stage and
  the card stores it as yours. It refuses while visiting.
- **The stage reads no plant and follows no session of yours during a visit**: the hit test the UI
  gets answers null, and the camera does not glide to a session started at home.

## Consequences
- Outside `src/render` and the host: `plants/system.ts`, `fauna/system.ts`, `ui/stage-camera.ts`,
  `ui/types.ts` and `main.ts`, a few lines each.
- The visited garden is drawn by your build: a species or a scenery it lacks is skipped or read as
  the first garden. The snapshot should leave unknown sceneries out.
- Sound follows your garden, not theirs. Your weather does not follow you: a visit has no session, so
  it is sunny there.
- The visited garden's sprites share the plant sprite budget, which evicts the oldest.
- A home garden whose plants changed during a visit keeps its old card picture until it changes again,
  you leave it, or the page loads.
- Guest plant cards need the visit UI to pass the real hit test and read `visit.current()`.

## Alternatives
- **A visit boot mode** (`?visit=`, a second page with no saver): simplest isolation, but a reload
  each way, a second tab for the timer, and every painter loaded twice.
- **Replacing the home state and putting it back:** the timer would stop, and one missed save would
  overwrite your garden.
