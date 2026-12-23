# 269 · A4: a way back to an open invite

## What
A guest who closed the *Friend invite* dialog with × had nothing left to press at 1100 px and wider.
A *Friend invite* slip with *!* now sits under *Log in* and *Sign up* while the invite is held; it takes
the focus when the dialog closes. Below 1100 px the person button's *!* and
*Open friend invite* row already did this. Spec: `docs/research/accounts-ux.md` §3 and §8.

## Decided while building
- The label cannot name the inviter: only accepting reads the token, and that needs an account.
- A menu row asks for the button with `slip`, so the shell stays unaware of friends.

- Not in the row: at 1100×752 with a session growing in another garden the timer ends at 572 px, and
  a row with the slip put the tools at 408.

## Left
- Seen while measuring, not from this change: a signed-out visitor's tools start at 562 px in that
  same case, so the timer's *Go* runs 10 px under the first tool.

## Tests
One case in `accounts-friends.spec.ts` (FU7.1).
