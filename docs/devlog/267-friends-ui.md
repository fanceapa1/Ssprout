# 267 · A2: the Friends dialogs

## What
`src/ui/friends/`: the Friends dialog (list, requests, add by code, my code, invite links, the
per-friend menu, blocked people), the *Friend invite* dialog, Settings › Profile, and the badge.
Described in `docs/systems/friends.md` › The dialogs; the spec is `docs/research/accounts-ux.md` §8.

## Decided while building
- Row actions confirm themselves in a line (*Mika was removed.*, *Request declined.*); the spec gave
  words only for requests sent and accepted.
- *Not now* on an invite drops it, × keeps it in the menu, so closing by mistake loses nothing.
- *Friends see you as Mika. Edit profile* under the tabs is an addition to the spec: it answers what
  friends see and leads to Settings › Profile.

## Also fixed
A lazy chunk that failed while offline reloaded the page (ADR 0230's recovery after a deploy). With the
service worker's cache filled that only restarts the garden; on a first visit, before the cache is
filled, it left the browser's error page. Offline the page now stays.

## Tests
`model.test.ts`, `friends.test.ts` (the dialogs over the real store and a scripted client) and
`accounts-friends.spec.ts` (two real accounts in two contexts).

## Left
- A connection that is up but reaches nothing (`navigator.onLine` true) still reloads once.
- *Visit* is a button that calls the shell's handler; A3 implements it.
