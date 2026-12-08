# 250 · U7a: Unplaced sessions in the running app

## What
A session a merge left `unplaced` (ADR 0402) is now handled outside core (ADR 0424). Nothing sets
the flag until the sync engine merges, so nothing changes for placed sessions.

## Readers of in-progress sessions outside `src/core`
| Reader | Before | Now |
|---|---|---|
| `plants/system.ts` `gardenOnView` (seedlings, displaced plant, debug `seedlings`) | would draw a seedling at its slot | skipped |
| `ui/stage-camera.ts` `boxOf` (follow on `session:start` / `session:switch`, `openCard`, nearest plant) | glide to its slot | skipped: no glide, no card |
| `ui/plant-card.ts` `plantStory` | a growing card | null |
| `scenery/host.ts` | switched the garden on view to its garden | skipped |
| `ui/pill.ts` "growing in another garden" | offered a way there | skipped |
| `ambience/motes.ts` | emitter at its slot, hid the plant there | no emitter, the plant emits |
| `fauna/*`, `ui/plant-labels.ts` | finished plants only | unchanged |
| `audio/garden-audio.ts` | completion phrase on `session:complete`, bloom chime on `plant:placed` | phrase plays (the event now fires), no chime |
| `widget/*`, notifications, tab title | controller status and `session:complete` | unchanged: a normal session; completion now reaches them |
| timer, pill, session list, "Your plant", dock guide, calendar, statistics, log | normal | unchanged |
| `ui/index.ts` completion line | needed a plant | falls back to the pressed flower |
| herbarium | pressed flowers | unchanged |
| wayfinding, ambience weather, fauna liveliness | dock sections / the active session | unchanged |

## Completion event
`controller.complete()` used to return without events for an unplaced session. It now emits
`session:complete { sessionId, plant: null, unplaced: true, pressed }` (`plant` is `PlantInstance |
null`; the other two are optional, so a placed completion's payload is as before). No `plant:placed`
or `plant:swapped`. Why one event and not a new one: ADR 0424.

## Tests
- Vitest: `plants/on-view`, `scenery/host`, `ui/plant-card`, `ambience/motes`, `core/controller`
  (active and waiting unplaced completion), `audio/garden-audio`; `makeUnplaced` added to
  `core/testing.ts`.
- Playwright `unplaced-session`: a placed seedling and an unplaced session share a spot; one
  seedling is drawn, no card, switching to it moves no camera and the timer shows it; completing it
  adds a pressed flower and a log entry and leaves the plants as they were. It fails without the
  skips in the plant system and the camera.

## Left
- The copy that tells the person where the plant went (completion line, notification, tab title).
- No core change was needed.
