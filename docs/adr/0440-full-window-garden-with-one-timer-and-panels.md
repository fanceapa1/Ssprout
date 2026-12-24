# ADR 0440: A full-window garden with one timer, panels, and a layout of its own for phones

- Status: accepted
- Date: 2026-12-24
- Supersedes: ADR 0005 (the scrolling page and dock only), 0130, 0131, 0134, 0135, 0180, 0200–0204, 0208, 0212 and 0225
- Amends: ADR 0123 (its paper band on phones is now covered), 0124 and 0181 (tips on a page that scrolls), 0132 and 0184 (the
  painting's paper edge), 0164 and 0168 (gestures, camera moves), 0175, 0176, 0190, 0244 (where the calendar, the due card,
  sheets and gardens live), 0425 (place and looks of the account button only)

## Context
The owner finds that the app feels like a game that asks for attention, when it should be a study tool in the background: one
glance should say "I am studying, and that grows a garden". On phones the interface was the desktop page made narrow. The owner
chose a full-window garden with one quiet timer, panels from a small menu, controls that fade while studying, and a separate
design for phones. Choosing a plant, plant locks, tips and garden messages stay.

## Decision
1. **The garden fills the window and nothing scrolls.** The canvas has one size. Panels lie over it and never resize it, because a
   new canvas size re-initialises every drawing system.
2. **One timer block** shows every state in one place, with one main button. It replaces the pill, the Study section, the waiting
   card and its slip.
3. **State is told by the picture first.** Focus: close on the growing plant, finished plants pale. Break: the whole garden and a
   blue corner. Paused: everything washed out. An icon, a word and the plan line say it again.
4. **Text stands where the painting thins out into paper**, not in boxes. A minimum opacity under the text guarantees contrast over
   any painting.
5. **Panels, not dialogs.** A `PanelHost` shows one panel at a time. What used to be a second dialog is a view pushed inside the
   panel. Modal dialogs are left to accounts.
6. **Three layout modes** from one pure function of the window's size, `desk`, `phone` and `rail`, for CSS and JS alike. Phones get
   a bottom navigation with full pages and one main button in thumb reach. A phone on its side gets a rail.
7. **Controls fade in focus and in breaks**; the timer never does. Faded controls stay in the tab order and the accessibility tree,
   and the tap that brings them back does nothing else.
8. **Plain visual system**: tokens for colour (day and night follow the garden's light), space, corners, one shadow, line icons.
   Green is growth, blue is a break, grey is paused. The typeface is left open behind tokens until the owner picks it.
9. **Progress is its own view** of the session log: time per day with the plants that day grew. No goals, streaks or comparisons.

The full design, copy, contracts and build plan are in `docs/research/ui-revamp.md`.

## Consequences
- The Status lines of the superseded ADRs change with the task that replaces their code (R3, R13), not before.
- The dock, guiding path, paper backdrops, custom scrolling and scrollbar go, with their tests. About 43 of 73 e2e specs change.
- `UI.dock`, `UI.scroll`, `UI.wayfinding` and `UI.plantView` are replaced by `UI.panels`, `UI.layout` and `UI.quiet`. `UIDeps` and the
  saved state do not change.
- The plant system gets `setEmphasis(id | null)`. The camera needs no change: `framePose` already takes an inset and anchors.
- The night's ragged paper margin (ADR 0184) has to be switched off in `src/ambience` for the garden to reach the edges at night.
- Two camera moves per break cost a repaint of the close view. If phones drop frames, the break's glide becomes a fade.

## Alternatives considered
- **Keep the page and restyle it:** the timer and what it belongs to stay apart, and phones stay a narrow desktop. Rejected.
- **A large card for the timer:** readable, but it hides the painting and looks like a dashboard. Rejected for the thinning wash.
- **Filling an upright phone's height with the painting:** 462 of 1600 units would show and most planting spots would be off screen.
  Rejected; the timer and navigation cover the band instead.
- **A glow or ring around the growing plant:** a game's highlight. Rejected for paling the others.
- **Fading the timer too:** then a glance finds nothing. Rejected.
