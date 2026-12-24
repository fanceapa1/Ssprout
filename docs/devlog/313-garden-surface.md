# 313 · The garden during a session

## What
Task R9 of the UI revamp (docs/research/ui-revamp.md §14): what the garden shows while someone studies, and what stands on it.
How it works: docs/systems/camera.md › The view during a session, docs/systems/plants.md › One plant set apart,
docs/systems/ui.md › Tooltips and Messages.

- The growing plant stands in the middle of what the timer leaves free; a break shows the whole garden; focus returns.
- In focus the other plants turn pale (0.38), with their shadows and reflections.
- Tips and creature messages show during focus, clear of the timer and the plant. A tip's control stays, the rest is faded.
- The plant card, the hover label, the zoom, tips and messages have the new look and the new words.

## Decisions, where the spec did not fit
- `focusFrame` takes no `scale` (it follows from the stage's size) and may return a zoom. The spec's four cases put the
  plant under the timer, or showed up to 390 px of bare paper, for plants near the painting's edges. It now tries several
  places and takes the first that is clear.
- The view also opens out when nothing runs (§4 says so, §5 does not), and a reload in mid-focus goes to the plant.
- Opening a plant's card does not count as moving the view, so the next break still shows the garden.
- "Whole garden" keeps its words on desk and is a 44 px icon on touch layouts.
- A message moves aside, or above the timer, when the growing plant stands at the top centre.

## Tests
Unit: focus-frame (every spot of every garden), stage-camera, plants/system, tip-place, quiet-line, plant-card.
E2E: camera, tips-dismiss, plant-card-phone, rename, polish, tools-visibility, plants. Looked at 1440×900, 390×844, 844×390 and
820×1180, by day and a card by night, in the Japanese garden; again on the joined page.

Two faults the joined page showed: a tip in a panel lay over the next control (it now stands in the panel's flow), and Tab from a tip's ×
came back to the same × once the timer was last in the tab order (the × is now reached from its control only).

## Left
- Frame time with the pale plants, and two glides a break on a real phone, are not measured.
- On a phone on its side, trees at the painting's far left edge come closer to the timer than 24 px.
- Dragging a phone's view right after a start in the lowest spots can jump once: the camera clamps to the painting.
