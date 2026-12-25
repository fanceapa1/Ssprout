# The move to the new address

How a garden gets from the old address to the new one (ADR 0421). Addresses and builds: `docs/systems/site.md`.
Code: `src/move/`, `move.html`, `src/site/page.css`.

## The switch

`moved: true` in `site.config.ts`. Then `npm run build:pages` (what the Pages workflow runs) builds `move.html` as
`index.html` and `404.html` under `/Ssprout/`, and the app at the new address shows *Bring it from the old address*
in More › Garden data. Off, Pages deploys the app as always. `npm run build` never looks at it. To undo the
move, turn it off and deploy: the old gardens are all still there.

**Reaching a browser that knows the old app.** Two caches stand in the way of the switch:

- *The old service worker.* Its navigations are network first (ADR 0230), so it lets the move page through.
- *The browser's own cache.* Pages lets a browser keep the page for ten minutes, the worker's request included. A visit
  in that time still opens the old app. But every visit also checks `sw.js`, past that cache. The move page's
  worker (`self.__MOVED__`) installs, takes charge, asks each open page whether it is the move page, and loads the ones
  that do not answer again. It fetches the page past the cache itself. So the old app turns into the move page
  in every open tab; a running session is saved on the way and keeps its time. Measured on 2026-12-25 from the build of
  `30328496` (the spec also passes from `58df9d4c`, live that night; their workers are the same code): at once when the ten minutes are over;
  within them the old app shows first and is replaced after about 35 s in Chromium, which looks for a new worker
  only when the old one falls idle.

Safari can do that from version 16; before it, the first visit after the ten minutes shows the move page. The last app
version's file cache stays, so nothing breaks in between. Offline before the first visit the old app still opens.

## Leaving (`leave.ts`, `leave-page.ts`)

| Opened with | Does |
|---|---|
| no garden, or one whose text is as it was when it moved (`studysprout:moved`) | goes straight on to the new address |
| a garden | says what is in it and offers *Take my garden along* and the file |
| an Apple home-screen or Dock app | the file, with the three steps; never the direct way |
| `#again` | the page, also after everything moved; without a garden it says so |
| `#send=<word>` | back to the new address at once with `#garden=<word>.<text>` |

It only reads the garden. The one thing it writes is `studysprout:moved` (`{ at, stamp }`).

## What travels (`parcel.ts`)

| Key | Window to window | In the address |
|---|---|---|
| `studysprout:v1`, letter for letter | yes | yes |
| `…:calendar-view`, `…:running`, `…:local-only`, `…:account-wanted` | yes | yes |
| `…:account` (the sign-in), `…:sent-codes` | yes | never |

Paint caches, backups, unreadable leftovers and the sync engine's base stay behind; the engine merges a garden with
the same `createdAt` by itself. A new device-wide key belongs in one of these lists. The new address keeps any
of these keys it already has.

A running session is times in the document (`startedAt`, pauses), so it goes on to the millisecond.
The browser asks about notifications again: that permission belongs to an address.

## The two ways (`protocol.ts`)

1. The button opens `<new>#move`. That page posts `ready` to its opener every half second for six seconds; the old
   page answers `garden`; the new one says `arrived` when it is stored. Each side checks `event.origin`, the new one
   also `event.source`.
2. No window opened (`#move=here`), or no answer: the new page keeps a random word in `sessionStorage`, goes to
   `<old>#send=<word>` and takes only an answer with it. `parcelToText` zips (gzip, base64url) and falls back to
   plain. A text that was cut or changed is refused.

Sizes: a garden of three years' heavy use is over 400 KB and under 125,000 characters as text; we stop at
500,000 and offer the file. Chromium allows about 2 million; Safari's limit is not documented.

## Arriving (`arrive.ts`, `arrive-page.ts`)

`main.ts` calls `receive()` before the app reads the storage, only in the build for the own domain
(`__TAKES_GARDENS__`) and only for these addresses. It empties the fragment first.

| Here | Then |
|---|---|
| nothing made yet | taken as it is |
| knows every plant, ended and running session of it (`bringsNews`) | nothing; the app opens |
| something else | *There are two gardens*: together, keep the one here, use the other |
| it cannot be read, or there is no room | says so, changes nothing |

Before anything is replaced the garden here goes to `studysprout:backup:<now>` (`core/backup.ts`, the last three).
Other open tabs of the new address let go of their copy and reload (`channel.ts`).

## Limits

- Safari keeps a home-screen app's storage apart, so an app installed from the new address starts empty even if the
  garden is in Safari already: bring the file, or sign in.
- Safari deletes a site's storage after seven days of use without a visit. The move cannot bring back what is gone.
- An old app left open in a tab during the move goes on with its own copy. Moving again brings its news.

## Tests

`src/move/move.test.ts` (what travels, each case of arriving and leaving, sizes) and `tests/e2e/move.spec.ts`
(`npm run e2e:move`: the built pages on two origins; `E2E_BROWSER=webkit` for WebKit).
