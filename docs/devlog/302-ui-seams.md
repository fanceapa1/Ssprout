# 302 · The UI revamp: seams (R0)

## What
Behaviour that lived inside views is now in `src/ui/session/`, with unit tests. The app looks and works as before.
- `timer-view.ts`: the new timer block in words, for every state. Pure, and not on the page yet.
- `quiet.ts`: the fade, with all of the design's §7. The Study panel already runs on it in a `plain` mode that keeps today's
  behaviour (focus only, any input wakes).
- `announce.ts`: the spoken lines, same words as before. `begin.ts`: the draft, Begin, the notification question.
- `session-view.ts` gains `timerPhase` (it was written twice), the paused time and the garden the plant grows in.

## Where the code differs from the design's §13
- `PlanSegment` is `{ kind, minutes, filled }`, not the geometry type of the same name in `plan-line.ts`: that one needs a width
  and cannot say how far the line is filled. `TimerView.planLabel` is new: §8.1 asks for the label, the contract had no place for it.
- A button may have `modes` (the only layouts that show it): §6.3 and §6.4 hide buttons per layout.
- *Your iris* reads *Your Japanese iris*: a rule for short names fails on names like Baikamo or Rock Mirror.
- With other sessions waiting, *2 waiting* also shows in a break and when paused. §6 lists it for focus only, which would leave
  no way to switch there.
- Idle with nothing today and no plant in this garden: *Study Sprout* / *A plant grows here while you study.* §6.1 would say "0 plants".
- Icon names are today's (`drops`, `tick`, `floating`); `calendar` and `plus` are expected from R1.
- `LayoutMode` is written out in `timer-view.ts` until `shell/layout.ts` (R2) is there to import.
- Hints and garden messages are not held back during focus (owner, 2026-12-24, over §7). Nothing here ever queued them; a test keeps
  one that appears from waking the faded controls.

## Left
- R3/R9: today's `.is-resting .tips` rule hides hints once the controls rest. It must not come along to the new page.
- R4: show `timerView`, drop `plain`, put the new words into `SPOKEN`. On a phone on its side a break offers *Skip break* only, so
  Pause and End are out of reach there unless another session waits.
- R9: the stage must ignore a tap whose `pointerdown` was `defaultPrevented` (docs/systems/ui.md › The timer's seams).
- Found, not changed: switching from a long session to a nearly finished one says "30 minutes left", because the milestone
  compares the two sessions. The announcer has the session's id to tell them apart.
