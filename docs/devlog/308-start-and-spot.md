# 308 · Starting a session and choosing a spot

## What
Task R5 of the UI revamp (docs/research/ui-revamp.md §6.2, §14). The start panel and the garden's spots in the new look, in every layout, day and night. How they work:
docs/systems/ui.md › Starting a session, › Choosing a spot. The panel is not wired: R3 owns `index.ts`. `placement.ts` kept its interface and is already in use.

## Decisions
- **A new file, `start-panel.ts`.** `index.ts` still needs `planting-sheet.ts`, so that one stays, without tests or styles, until the wiring deletes it.
- **The bar can stand at the top.** The design has it at the bottom, where it would cover 2 to 9 spots in the Japanese garden, the waterfall and the oasis. It moves up only when a spot of the chosen plant lies there.
- **Other cropped windows come closer too**, not only phones: an upright tablet hides up to 29 spots.
- The timer and the bars are hidden while choosing. The timer block would lie over the left foreground's spots.
- Pressing a plant that needs longer and then making the time long enough chooses it, also with the slider.
- More than one break reads *2 breaks of 5 min*: *30, break 5, 25, break 5, 25* does not fit a card.
- The plan's small line is plain boxes, so it does not depend on the plan line R4 is rewriting.
- The previews are painted at 96 × 84 (they were 96 × 92), one painting for the card, the footer and the bar.

## Tests
- Unit: `start-panel.test.ts` (was `planting-sheet.test.ts`), `placement.test.ts` (new; every slot of the four gardens in ten window sizes), `prefill.test.ts`.
- Looked at in Chromium over a plain wash, at 1440×900, 1280×720, 1280×600, 820×1180, 844×390, 390×844 and 320×568.
- E2E: `ui-start-flow`, `planting-previews` and `lotus` are rewritten for the wired page and **have not been run**.

## Left
- Wire it, delete `planting-sheet.ts` and the start and placement rules of `shell/old-interiors.css` (they move the bar back down). *Back* from the garden must open the panel directly: through `prepare()` it would drop a planned session's name and link.
- `.ui-root :focus-visible` in `ui.css` squares the corners of focused controls until the old rules go.
- Some poetic lines hold a dash as a pause, which §12 does not want. They belong to the species.
- *Chrysanthemum* breaks in two on a phone's card; look again with the new typeface.
