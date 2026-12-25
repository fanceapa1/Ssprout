# 299 · OF1: The way back always ends

**Why.** Offline, a visitor picks a garden never opened: the message came, the app went back, but in some runs
the old garden stayed a still picture for good (`sprout.scenery().fade` 1).

**Cause.** Nothing hung. The scene's `init` of the *old* garden rejected, and the renderer keeps its cover over a garden
whose required system failed. The console hid it: a system's error is logged once, and the first was the new garden's.
1. A switch dropped the old garden's painting, so going back had to get it again.
2. The paint cache writes one picture at a time, in idle time. Soon after the opening the painting is not in it yet.
   The probe of the old build, 24 runs: 4 stuck, all 4 with one entry fewer written than 19 of the 20 that were not.
3. The scene had stopped using the paint workers, because one could not fetch the *new* garden's painters.
4. The page itself had never loaded the old garden's painters, since a worker had painted it. Offline they cannot be fetched.

`scenePainted()` does not wait for the cache, so the test that awaited it failed too. With `?nopaintcache` it is stuck every time.

**Changed** (ADR 0429, amended).
- The scene keeps the painting, sky, water and motion of the garden it left until the switch is over (`System.arrived`, new).
  Going back takes them from memory: no cache, worker or network.
- The way back ends whatever fails there: the host calls `renderer.uncover()`, and the garden is live without what is missing.
- Painters nobody can fetch no longer count against the workers.
- After going back from a failed visit, the garden to go back to is yours, not the visit's.
- Back online (`online`), the renderer runs `init` again for the systems that failed, and only those.

**Tests.** `opening-garden › offline, the way back ends though nothing…` (no paint cache; a card, then a friend's garden, then online
again): 3 of 3 failed on the old code. Units in render/renderer, scenery/host and scene/paint-away.

**Left.**
- During a switch two gardens' paintings are in memory (about 14 MB for a landscape at 1.5 px a unit, and its sprites and sky).
- Offline, the Gardens panel's pre-paint of the other gardens rejects unhandled and does not go on when the connection returns
  (`src/ui/gardens-section.ts`). The cards keep their shipped pictures.
