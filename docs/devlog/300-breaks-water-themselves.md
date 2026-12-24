# 300 · Breaks run by themselves

## What
First step of the UI revamp: a break asks for nothing.
- Each break waters the plant by itself, once, 3 s after it starts (ADR 0441, docs/systems/core.md ›
  Automatic break watering). Same animation in the garden, Your plant and the floating card, same pour.
- Gone: the Water button on the page and in the card, the watering tip (also behind the ⓘ), "thirsty" copy.
  Skip break and Pause stay.
- The notification reads "Your break has started." / "Focus resumes at 14:35."
- The plan line fills the drop of every break already over, so a skipped one is not marked as missed.
- `sprout.water()` now jumps the dev clock to the break's own watering, like `focusWater()`.

## Why this way
- One condition in the controller's tick on state that was already saved: no timer, no new field, no
  migration. Reload, pause and switching follow from it.
- UI edits only remove. The new layout replaces these parts next.

## Tests
- New `src/core/break-watering.test.ts`: once per break, reload before and after, time away, paused,
  skipped, several sessions, same clock same waterings.
- Nine e2e specs changed: core-loop, parallel-sessions, plants, session-rules, ui-session, ui-shell,
  v2-acceptance, wayfinding and widget lost their taps. A spec that calls `toBreak()` and then
  `water()` must do both in one task: the tick waters by itself after 3 s.

## Left
- Opening the app in the middle of a break marks that break watered without showing it (as focus
  waterings have always done).
- `docs/images/studying.jpg` still shows the old break controls; retake it with the new layout.
