# 261 · U16 (B3): The view store

## What
The app shows another `GardenState` in place of yours and returns, with no reload. Decision and
spike: ADR 0418. How it works: `docs/systems/scenery.md › Visits`.

- `src/render/view-store.ts` (new): `createGardenView(home, bus)` → `{ store, bus, visit }`.
- `src/scenery/host.ts`: follows the view, keeps the session rule at home, puts the camera back.
- A few lines each: `render/renderer.ts` and `render/types.ts` (`visit`), `plants/system.ts`,
  `fauna/system.ts`, `ui/stage-camera.ts`, `ui/types.ts` (`follows`), `main.ts`.
- Dev: `sprout.visit.enter(state, label?)`, `leave()`, `view(sceneryId)`, `current()`.

## The spike
The view store was taken, not the `?visit=` page: three systems read the store and all of them get
it from the renderer. Three things would have leaked without a guard: the Gardens cards store a
picture of whatever is on the stage; the fauna system remembers announcements; and the host's session
rule would have changed `scenery` on the way home.

## For the visit UI (U17)
- `view.visit` in `main.ts` is the API: `enter`, `leave`, `isVisiting`, `current`, `subscribe`.
  Await `sceneryHost.whenReady()` for the painted garden. Switch gardens inside a visit with
  `view.store.dispatch({ type: 'scenery/view', id })`.
- Plant cards: `camera.hitTest` answers null during a visit. Pass the plant system's again once the
  card reads `visit.current().state` and hides Rename.
- The dock still acts on your garden: a Gardens card clicked during a visit changes which of your
  gardens you come back to. Starting a session should call `leave()` first.

## Results
- **Home frames:** 25 plants and a session at 1440×900, 500 frames, three alternating rounds against
  `main`: mean work 1.25, 1.36, 1.28 ms before and 1.20, 1.37, 1.22 ms after.
- **Size:** all scripts of the default build together +1.8 KB before compression.
- **Screenshots looked at:** home, their pond, their waterfall, home again (1280×800, noon).
- **A leak found and fixed, on `main` too:** every garden switch kept the painted koi and iwana of the
  garden it left (each fish is painted by its own seed). Canvases alive after 3, 6 and 9 round trips,
  collected: 259, 346, 421 on `main` (plain switching); with the fix, for visits, 189, 159, 171, and
  123, 121, 121 for visits in the same scenery. `FaunaSim.resetResidents` now drops them
  (`ArtCache.drop`). Other creatures are painted once per variant and kept, so that count is bounded.

## Left
- The visit UI (U17).
- A unit test feeds the view store from `snapshotToState` (U14); the e2e garden is made by hand.
