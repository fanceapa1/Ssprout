# Progress

`src/ui/progress/`: what studying added up to (ADR 0440, docs/research/ui-revamp.md §8.2). A panel of the shell
(docs/systems/ui.md › The shell). Built and tested, **not on the page yet**: the orchestrator wires it.

| File | What |
|---|---|
| `model.ts` | pure: `progressModel(log, { range, at, now, weekStartsOn })` gives the total, the bars, the tasks and whether there is an earlier or later one; `step`, `periodLine`, `plantLines`, `spanTitle`, `barTime` |
| `index.ts` | `progressPanel(ctx, { openPlant })`, a `PanelDef`; `showPlant({ deps, close, openCard })`, what `openPlant` should be |
| `pressed.ts` | `pressedView(ctx)`, the pressed flowers as a `PanelView`, for this panel and for More |
| `pictures.ts` | plant pictures that paint as they near the window |
| `progress.css` | both views; needs `.ui` and the theme's tokens |
| `progress.studio.ts` | studio section `ui-progress`: 12 states at real sizes |
| `testing.ts` | fixtures for the tests and the studio: the week in the design's pictures |

## What counts
- **Source**: `state.log`, every garden's. Nothing new is stored.
- **Time** is `focusedMinutes` of finished and early-ended sessions. **Plants** are finished sessions. An early end
  without a full minute counts as nothing.
- A session belongs to the local day it **started** on, also when it ran over midnight. Ranges are built from calendar
  dates, so a daylight-saving day is one column.
- A month's weeks are cut at the month's ends, so its bars add up to its total. The week starts where the locale's does.
- **Tasks** with the same name are one: spaces trimmed, case ignored, the latest spelling shown.
- **Plants grown** is counted from the log. The grid shows those that still stand in a garden; the rest are the
  pressed flowers.

## The chart
One colour, one series, no axis: the time stands over each bar. A column with a session is one button, named
*Wednesday 23 December, 2 h 5 min, 3 plants*. An empty one is a label and its base line, with no button and no zero.
A visually hidden table holds the same numbers.
- **Week**: a press lists that day's sessions under the chart; another press closes it. Up to four plants stand under
  a day; with more, three and *+N*.
- **Month** and **All time**: a press goes into that week or month.
- **All time** has 44 px columns, so a finger can hit one, and scrolls sideways. It opens on the latest month.

## Behaviour
- It opens on the present week and keeps its place while the page lives. The present week or month follows the clock.
- It draws on every opening, and again while open only when the log, the plants or the pressed flowers change. The focus
  stays on the same control (`data-key`).
- Every picture has one size, so a plant is painted once. The previews paint in the plant view's worker (ADR 0222).
- `panels.open('progress', { view: 'pressed' })` opens the book directly.
- A visit does not change it: it always reads your own state.

## Wiring
```ts
import { progressPanel, showPlant } from './progress';
panels.add(progressPanel(ctx, { openPlant: showPlant({ deps, close: () => panels.close({ restoreFocus: false }), openCard }) }));
```
`@import '../progress/progress.css';` goes last in `theme/index.css`. `openCard` is `stageCamera.openCard`.
