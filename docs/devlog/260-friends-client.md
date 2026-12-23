# 260: The Friends client and store (U15, data half)

**What.** Everything the Friends section needs, with no UI: the friends methods in
`src/account/api.ts` and their readers in `wire.ts`, the store `friends.ts`, the invite link
`friend-invite.ts`, `layer.friends` and `sprout.account.friends`. The behaviour is described in
docs/systems/friends.md › Client.

**Why it is shaped this way.**
- Optimistic changes are patches laid over the server's last answer, not edits with a saved copy to
  restore: two changes or a refresh in between cannot bring back or lose the other one's effect.
- The server says of a sent request only its id and time, so the code typed is remembered on the
  device, under its own key, until the request is gone.
- The UX spec merged during this task (docs/research/accounts-ux.md §8) sets three things followed
  here: the invite token stays in memory, a return to the tab reads again only after 5 minutes, and
  the sent codes are under `studysprout:sent-codes`.

**Left.**
- The section itself (U15).
- The visit engine and UI: `getFriendGarden` gives the snapshot; nothing draws it yet.
- A reload (also a phone discarding the tab) forgets a waiting invite; the link must be opened again.
- `src/account/index.ts` is the account UI task's path in that spec: the wiring here is a few lines.
- The plan's "an invite opened by a friend goes straight to the visit" cannot work: an invite says
  nothing about its sender until redeemed (`already_friends`).
