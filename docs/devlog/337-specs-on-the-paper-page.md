# 337: The browser specs on the paper page

**What.** The browser specs check the same promises on the page with the mounted painting (ADRs 0447, 0448). No promise was
dropped. Faults that turned up on the way, and are fixed:
- A tip about the menu had no room on a desk: the garden's name hangs over the menu. It goes past both now.
- A tip did not come back when a message left its place (`toast.ts` calls `changed()`).
- The note about choosing a spot lay over a spot on a phone, and its × took the press. It waits for room.
- Spots out of view on a desk could not be reached with the keyboard, and a spot lost the focus while the view moved.
- With reduced motion a week in the phone calendar opened 10 to 16 px off its day: the bar's margin was still on its way.
- With text at 200 % on a phone, *End* lay under the menu and the digits left the window.
- The menu's buttons on a phone on its side were under 44 px wide. The bold font was preloaded without being used.
- Under a phone's page one frame was still drawn, for the open garden's card (devlog 332), also when no card was in sight. The picture
  now waits until the page is gone or a card is seen.

**How.** `calmUiMotion` gives every element 1 ms transitions, as reduced motion does in the app. Something measured in the
same task as a change of style is then read before the change: turn the transition off there. `pickSpot` presses at a place;
*ui · nothing lies over a spot* checks that the spots themselves get the press.

**Left.** On a phone with many spots the note about choosing one may never find room. The bar says the same in short.
