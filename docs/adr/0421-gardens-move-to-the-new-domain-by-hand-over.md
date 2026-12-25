# 0421: Gardens move to the new domain by a hand-over between the two pages

**Status:** accepted, built, off until the domain is live; builds on 0403, 0404, 0407, 0408, 0230

## Context

The app moves from a GitHub Pages address to its own domain. All progress lives in the browser's storage of
the old address, and a browser never shows one address the storage of another. An embedded page of the other
address gets a storage of its own in Safari, Firefox and Chrome, so it cannot read it either. A redirect alone
would show everybody an empty garden.

## Decision

- **The old address becomes a page that hands the garden over** (`move.html`), for as long as Pages is kept. One
  switch, `moved` in `site.config.ts`, is off by default and changes only what the Pages build makes.
- **From window to window first.** The button opens the new address in a tab; the new page asks the window that
  opened it (`postMessage`), each side naming and checking the one origin it talks to. No size limit, and the
  sign-in may come along.
- **In the address's fragment second**, when no window opens or its opener is cut off. The new page always starts it
  with a random word of its own, goes to the old address and accepts only the answer with that word. Browsers send
  no server the fragment; the page removes it from the address at once. Zipped, three years of heavy use stay
  under a quarter of the limit we set (500,000 characters). The sign-in never travels this way.
- **As a file third**, and first for Apple's home-screen apps: their storage is not Safari's, so nothing handed to
  a browser would be found in the app again.
- **Taken in before the app starts**, so nothing else holds the storage. An empty address takes the garden as it is;
  one whose every plant and session is known does nothing; otherwise the person chooses: together
  (`mergeGardens`, no base), the one here, or the other. What was here is kept as a backup.
- **The old copy is never changed or deleted.**
- **No web app manifest at the old address**: it would invite people to install an app that is about to move.
- **No `Cross-Origin-Opener-Policy`** at the new address while gardens arrive: it would cut the first way.

## Consequences

- The old address must stay up with the switch on for as long as people may come back: a year or more.
- A fragment can stay in a browser's own history between the two pages for a moment, and a browser that syncs
  history could store it. That is why it is the second way and carries no sign-in.
- Every project page of the same GitHub user shares the old origin and could hand a garden over. They are ours.
- Tested in Chromium, and by the devlog in WebKit's engine; not on an iPhone.
