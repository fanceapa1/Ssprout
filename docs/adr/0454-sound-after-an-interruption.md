# ADR 0454: Sound after an interruption

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0101

## Context
On an iPhone a call, Siri, another app or the lock screen stops the audio clock without asking
(WebKit's `interrupted` state). Nothing brought it back until the sound was turned off and on. And
the first touch after a reload never woke a remembered "sound on": the page unlocks on
`pointerdown`, which for a finger is not yet the gesture browsers ask for; that comes when it lifts.

## Decision
- The backend tells the controller whether its clock runs (`running()`, `onStateChange`).
- When it stops by itself the master goes to zero at once, so whatever starts it again starts from
  silence; when it runs the sound fades in over 1.5 s.
- While the sound is on and the clock stands still, the controller asks it to resume when the page
  is seen again (`visibilitychange`, `pageshow`) and at every gesture (`pointerup`, `click`,
  `keydown`). While it runs, these do nothing.
- Where the Audio Session API exists, the page says `ambient`: the garden mixes with the gardener's
  own music instead of stopping it, and the silent switch silences it.

## Consequences
- iOS stops web audio when the phone is locked or another app is in front. The garden is silent
  then, cues included; notifications are what reaches the gardener there.
- Checked with a fake backend only. It still needs a real iPhone: a call, the lock screen, a switch
  to another app and back.
