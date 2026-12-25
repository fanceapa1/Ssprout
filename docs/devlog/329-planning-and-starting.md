# 329 · Planning tomorrow, starting without thinking

## What
From a critique by someone who studied with the app for ten days:
- **Plan form**: Return no longer saves. *Today* and *Tomorrow* over the day; another day comes with a likely hour.
- **Start form**: a plan with breaks from 50 minutes on, minus and plus five minutes beside the number.
- **Both**: the last three names under the empty field.
- **A passed plan**: *Start now* and *Move to tomorrow* at the top of its form.
- **The resting garden**: *Next: Statistics ch. 5, tomorrow 9:00*.
- The tip about breaks waits for a plan that has some.

## Why/decisions
ADR 0450. No change of the stored state.

## Tests
- Unit: `recent-names`, `calendar` (Return, Today and Tomorrow, a passed plan), `start-panel` (breaks, minus and plus), `timer` and
  `timer-view` (the next plan), `core/plans`, `core/schedule`, `core/tips`.
- E2E: `planning.spec.ts`. `ui-session` › *a session survives a reload* now asks for *Unbroken*, which 50 minutes no longer give by themselves.

## Left / for others
- *Unbroken* is remembered until the page is reloaded only.
