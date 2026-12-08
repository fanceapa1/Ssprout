# ADR 0424: Unplaced sessions in the app

- Status: accepted
- Date: 2026-12-08
- Builds on: ADR 0402, ADR 0403

## Context
A merge of two devices' gardens can leave a session `unplaced` (ADR 0402, 0403): real study time
with no spot. Core already lets it hold no spot and press its plant on completion. Outside core,
several readers of in-progress sessions need a position, and `controller.complete()` returned
without an event for it.

## Decision
- **Position readers skip it.** The plant system's `gardenOnView`, the camera's follow and card
  lookup, the scenery host's garden switch, the pill's "growing in another garden" link, the plant
  card and the motes leave an unplaced session out. Everything else (timer, dock, calendar,
  statistics, widget, notifications, audio, weather) treats it as a normal session. The table is in
  docs/systems/sync.md.
- **Completion keeps its one event.** `session:complete` gains optional fields instead of a new
  event: `plant` is `PlantInstance | null`, and an unplaced completion sends `plant: null`,
  `unplaced: true` and `pressed` (the flower that went to the herbarium). Listeners that only need
  the moment (audio, tab title, widget, notifications) keep working unchanged; `plant:placed` and
  `plant:swapped` are not emitted because nothing was placed or swapped.

## Consequences
- A listener that reads `plant` from `session:complete` must handle `null` (the type says so).
  Today only the completion line in `ui/index.ts` does; it falls back to `pressed`.
- The completion line, the notification and the tab title still say the plant "bloomed". The words
  that tell the person where it went are a UI task; the event carries what it needs.
- A new reader of in-progress sessions that needs a position must skip `unplaced` (the table in
  docs/systems/sync.md lists the readers).
