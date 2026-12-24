# ADR 0441: Breaks run by themselves and water the plant

- Status: accepted
- Date: 2026-12-24
- Amends: ADR 0003 (tap to water in breaks), ADR 0005 and ADR 0153 (breaks keep tap-to-water), ADR 0201 (Water as the primary in a break)

## Context
A break asked for something: "your plant is thirsty", a can to tap, a tip about it. The app is a tool
to leave in the background while studying, so a break should need no attention. The owner chose to
drop the tap; tiers, tips and garden messages stay.

## Decision
- **Rule** (`breakWateringDue`, `core/session.ts`): the current block is a break, 3 s of it have run
  (`BREAK_WATER_DELAY_MS`), it is not in `session.waterings` and the session is not paused.
- **Where:** the controller's `check()`, after the block announcement and the focus watering. It
  dispatches the existing `session/water` and emits `session:water { auto: true }`, so the garden,
  Your plant, the widget and the pour play as they did.
- **Why 3 s:** the animation lasts 2.5 s, and one started by the last tick of focus should end first
  (a view that is still pouring ignores a second watering).
- **No burst:** only the current block is looked at. Breaks skipped before the 3 s, or passed while the
  app was closed or asleep, stay unrecorded. The plan line draws every break already over the same way.
- **No schema change:** `waterings` keeps its shape and meaning, and so do the action, the merge and
  sync. A saved `tips.water` loads and is ignored.
- **Removed:** `controller.water()`, the Water buttons, the `water` tip, `TipContext.now`, and
  `watered` in the widget's, the timer's and the helper lines' inputs. `sprout.water()` stays as a dev
  hook that jumps to the break's watering.
- **Words:** the break is called "Break". The notification says "Your break has started." and "Focus
  resumes at HH:MM.": a clock time stays true when the note is read late.

## Consequences
- Opening the app in the middle of a break records that break before anything listens, so its
  animation is not shown, as with focus waterings that come due while the app is closed.
- `auto` in `session:water` is always `true`. The field stays, since the event is a contract.
- Skip break is the one marked primary in a break, as it was after watering.

## Rejected
- Watering at the very start of the break: it could fall on a focus watering still playing.
- A seeded moment inside the break: a longer wait, and more breaks skipped before it, for no gain.
- Recording missed breaks as watered: a claim about something that did not happen, and a state write for nothing.
