# 281 · V1: accounts, friends and visits with fresh eyes

## What
Three people who had never seen the app, one with a second device, went through every account flow against the real build and
server: once by mouse at 1470×752, once by keyboard alone, once by touch at 390×844. Before each of 70 steps the
expectation of an ordinary web user was written down, then compared. `?dev&accounts&speed=60`, 120 ms
added to every API call.

They arrived, studied, signed up (empty form, short name, common password, taken name), lost and found
the recovery code, logged out, logged in elsewhere with a garden of their own, forgot the password,
added a friend by code and by link, visited, switched gardens, came home by the button and by Back, went private,
removed a friend, went offline, and stopped at the last step of deleting an account. The mouse and keyboard rounds ran before fixes 1, 9, 10, 11 and 13,
the phone round before 13 only.

## Fixed, worst first
1. ***Only me* looked ignored.** A garden visited in the last 10 minutes still opened, from memory. Every
   visit asks the server now, which also shows new plants.
2. **Logged out without a word.** After a password change elsewhere, a page opened later was simply a
   guest: the server refused the device before the UI was there to hear it. The message now appears,
   with *Log in* and the username filled in.
3. **A new recovery code closed Settings** and said nothing. Settings comes back and confirms it; the same after
   *Cancel* on *Delete account*.
4. **Why can't I see my code?** Settings now says so beside *Get a new code*.
5. **Settings opened without keyboard focus.** It had gone to a field on a hidden tab.
6. **The tabs jumped** under the pointer when a panel had another height. Settings and Friends hang from
   the top.
7. After a wrong password the old one had to be cleared by hand; it is selected now.
8. *Account created* showed minutes late, over the friend's garden, when signing up from an invite.
9. A code typed with capitals and spaces was listed as typed; it reads as codes are written.
10. Friends kept old lines (*Mika's garden is private right now.*, a wrong code) when opened again.
11. Offline, *Can't load your friends* stood above the friends; now *Can't update this list.*
12. Under `?dev` the sync line blamed the device's clock for the sped-up one.
13. *Tick the box…* touched the *Continue* button.

## Larger ideas, ranked
1. **Name the inviter, and know a used link, before signing up.** *A friend invited you* asks a stranger for an account
   on trust, and a used link is only found out after *Accept*. Needs one server call that reads a token.
2. **Say when a request was accepted.** The sender finds out only by opening Friends.
3. **Copy an unused invite link again.** After closing the page only *Delete* is left; the token is
   not kept.
4. *Visit* beside *You and Noor are now friends.* after accepting a request, as the invite dialog has.
5. *Edit profile* in Friends should come back to Friends.
6. Offline with unsaved study, the menu says *Saved · 52 minutes ago* until the next attempt fails.
7. Keyboard: from the account button it takes more than 90 `Tab`s to reach Gardens, past the calendar's hours.
8. Being logged out elsewhere is still forgotten after a second reload (devlog 266).
9. A friend's garden cards can stay blank for long: 25 s for the second garden at 1470×752, and 20 s for the
   garden on view with `speed=60`. Measured on a heavily loaded laptop, once each; to be measured on a quiet one.
