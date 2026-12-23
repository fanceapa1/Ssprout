# Widget, tab surfaces & notifications

`src/widget/` — everything that keeps the session visible outside the garden canvas (SPEC §2, §6):
a Web Worker ticker, the tab-title countdown and painted favicon, notifications for breaks /
focus / bloom, and the Document Picture-in-Picture floating card. `public/sw.js` is the
notifications-only service worker. `src/plants/view.ts` (`renderPlantView`) draws the session's
plant for the card.

| File | What |
|---|---|
| `index.ts` | `createTimerSurfaces(...)`: the one integration call |
| `contract.ts` | `WidgetController` / `WidgetStatus` / `WidgetBus`: the slice of core the widget uses (ADR 0003 API) |
| `ticker.ts` | `createWorkerTicker()`: `Ticker` backed by an inline Blob worker, `setInterval` fallback (ADR 0090) |
| `title.ts` | `titleFor()`: pure title text |
| `favicon.ts` | `faviconModel()` / `faviconKey()` / `drawFavicon()` / `faviconDataUrl()`: quantised brush-ring icon; a bloom closes it around the sprout mark (`glyphPath` samples the `ui/icons.ts` sprout glyph) |
| `tab.ts` | `createTabSurfaces()`: applies title + icon, remembers an unseen bloom, restores on dispose |
| `notifications.ts` | policy (`decideNotification`, `reconcileSetting`, `shouldAsk`), `createNotifier`, browser env (ADRs 0091, 0092) |
| `view.ts` | `widgetView(status)`: pure card model (mode, task, times, state line, segments, buttons) |
| `card-art.ts`, `paper.ts`, `sprout.ts`, `brush.ts` | canvas painting: washi paper, backdrop, soil, plant, plan progress line; studio preview |
| `card.ts` | `mountCard(window)`: the card as DOM in any window; font-face copying |
| `pip.ts` | `createFloatingWidget()`: Document PiP plumbing, controller binding; `iframeHostOpener` for tests (ADR 0093) |
| `dev.ts` | `installWidgetDebug()`: `window.sprout.widget` (?dev) |
| `widget.studio.ts` | studio section **Widget** |
| `test-helpers.ts` | test builders: `session`, `timeline`, `status`, `fakeController`, `fakeBus`, `fakeStore`, `recordingContext` (tests only) |

## Wiring (`src/main.ts`, after the controller is created)

```ts
import { createTimerSurfaces } from './widget';
import { installWidgetDebug } from './widget/dev';

const surfaces = createTimerSurfaces({ controller, store, bus, clock });
// installs the worker ticker on the controller, the tab title/favicon, notifications and the widget

// UI: the "floating timer" button
//   button.hidden = !surfaces.widget.supported;
//   button.onclick = () => surfaces.widget.open();       // must run inside the click (user gesture)
//   surfaces.widget.isOpen() / surfaces.widget.onChange(open => …) for the pressed state
// UI (optional): call surfaces.requestPermissionFromGesture() in the Begin click. Not required:
//   the widget already asks synchronously inside `session:start`, which controller.start() emits
//   from within that same click.

if (speedClock) installWidgetDebug({ surfaces, controller, store, bus }); // window.sprout.widget
```
`createTimerSurfaces` also imports the app's web fonts (`src/ui/fonts.css`, ADR 0239: the card uses
Cormorant Garamond 500, 500 italic and 600 and Shippori Mincho 500, Latin and Latin-ext only). `surfaces.dispose()` restores the interval ticker, title and icon.

**Controller requirements** (`contract.ts`, from ADR 0003): `status()` returning
`{ phase: 'idle'|'focus'|'break'|'paused', timeline, session, sessions? }` (`session`/`phase`/`timeline`
are the **active** session's; `sessions` lists every session in progress as `{ session: { id, taskName },
active, lastLeft? }`, ADR 0150) with
`timeline = { blockIndex, block, blockRemainingMs, totalRemainingMs, growth, progress, watered, complete }`
and `session = { id, taskName, plan: { id, name, blocks }, speciesId, seed }`; `onTick`, `pause`, `resume`,
`water`, `skipBreak`, `switchTo?(id)` (optional: without it the card offers no switch), `setTicker`,
`updateSettings`. Bus events used: `session:start | break | focus | water | complete | cancel |
switch` and `schedule:due` (payloads read defensively; `sessionId` used when present).

**Several sessions** (ADRs 0150, 0157): every surface follows the **active** session — the title and
favicon, the notifications (only the active session has breaks, focus blocks and completions) and
the card. With none active (after a bloom, others waiting) the title and icon rest (or say
`Bloomed` until seen).
If core's `status()` names differ, adapt in `contract.ts` only.

## Surfaces

### Worker ticker
`controller.setTicker(createWorkerTicker())`: one dedicated worker (Blob URL, no build entry)
runs `setInterval` per subscription and posts `{ type: 'tick', id }`. Background tabs throttle
main-thread timers (Chrome: down to once a minute), not dedicated-worker timers, so breaks, focus
and completion fire on time and the notification is not late. Worker creation failure, CSP or an
`error` event moves every subscription to `setInterval`. `mode` is `'worker' | 'interval'`.
`main.ts` also hands this ticker (`surfaces.internals.ticker`) to the scheduler, which subscribes while
any schedule exists, so a background tab notices a scheduled session on time (ADR 0174).

### Tab title & favicon (always on, every browser)
| Phase | Title | Favicon |
|---|---|---|
| focus | `24:13 · Study Sprout` (time left in the block) | ring = session progress, olive |
| break | `Break 4:12 · Study Sprout` | ring, pond celadon |
| paused | `Paused · Study Sprout` | ring, stone grey |
| completed while away | `Bloomed · Study Sprout` until the tab is visible + focused | full ring around the sprout mark (ADR 0194) |
| idle | original title | original icon |

Updated on each controller tick and store change; written only when the text or the quantised
icon (48 ring steps × tone) changes, icons cached by key — at most once per tick. The favicon is designed on a 32 px grid and
rendered to a 64×64 canvas (`FAVICON_RENDER_PX`, the grid at 2×, so a 2× DPR tab stays sharp and the
browser scales it down for 16 px) → PNG data URL on the existing `<link rel="icon">` (created if
missing); dispose restores title, href and type.

**No round red dot** (ADR 0194, amended by Q16). The bloom used to close the ring with a vermilion
dot. It now paints the house sprout mark inside the full olive ring: the `ICON_STROKES.sprout`
glyph from `ui/icons.ts` (cropped to `MARK_BOX`, 14 px wide on the grid), its leaves washed in
`MARK_LEAF` sap green with an olive rim and an ink outline, the stem a firm sumi stroke, the ground
faint. The washi disc behind keeps it legible on light and dark tab strips. The bloom notification's
icon is the same drawing at 96 px.

### Floating card (Document Picture-in-Picture)
`documentPictureInPicture.requestWindow({ width: 260, height: 340 })` — called synchronously in
`open()`, so `open()` must be called from a click. The card:
- top ~60 %: the session's plant at the live `timeline.growth` (`renderPlantView`, cached growth
  steps), on washi paper with a faint wash and soil; the generic seeded sprout is the fallback
  for unknown species;
- task name (italic), time left in the block (Shippori Mincho numerals), a thin brush progress
  line with plan segments (breaks are gaps holding a water drop), one state line
  (`focus 1 of 2 · 52:10 in all`, `growing quietly` for a plan with one focus block,
  `Break — your Japanese Iris is thirsty`, `Watered — your Japanese Iris is resting`, `paused`,
  `Your Japanese Iris has bloomed — return to your garden`, `No session running`);
- buttons: Pause / Resume, and **Switch** when another session is in progress (focus or paused;
  not in breaks, where the row is full): it makes the next session in start order active
  (`controller.switchTo`), cycling through all of them; with none active the idle card says who is
  waiting ("“Essay” is waiting" / "2 sessions are waiting") and offers **Resume** on the one left
  last — it never resumes on its own (ADR 0152), beside **Open garden**; in breaks **Water** (the
  primary, a small tilted vermilion square before the word; `controller.water()` + a 2.5 s
  watering animation, also played on every `session:water` — from the garden, and the automatic
  focus watering every 4–10 focused minutes, ADR 0153 — with nothing to tap), **Skip break**, Pause;
  after completion **Open garden** (focuses the opener — best effort — and closes the widget; on
  the idle card it only focuses the opener).

Updates every tick and on store changes; growth eases toward its target (0.6 s), and a freshly
opened card grows the plant in from seed. Closing the PiP window (`pagehide`) tears down; `open()`
again works. Fonts are copied as `@font-face` rules (URLs made absolute) from the app document.
Reduced motion: no easing, no watering animation.

**Type** (v2 polish, the app's "bigger, darker" rule of ADR 0136 brought to the card): task 17 px
italic, time 38 px Shippori Mincho, state 15 px italic, buttons 15.5 px, all in solid inks from the
app's palette (`CARD_INK`: `#3b352e` / `#5c5449`, `#6b6256` for a paused time; ≥ 4.5 : 1 on the
paper) instead of faded opacities. The footer is 150 px of the 340 px card. The state line keeps the
session total only when it fits (`fitStateLine`), so "Break — your Japanese Iris is thirsty" is never
cut mid-word. The DOM card and the studio preview share `CARD_FONTS`, `CARD_INK` and `LAYOUT`.

### Notifications
| Moment | Title | Body |
|---|---|---|
| break starts | `Time for a break — your <plant> is thirsty.` | `Tap the watering can when you are ready.` |
| next focus | `Back to focus — <task>.` | `Your <plant> is growing again.` |
| complete | `Your session is complete` | `Your <plant> has bloomed — return to your garden.` |
| a scheduled session's time (`schedule:due`, ADR 0174) | `It’s time for “<name>”.` | `Whenever you are ready, a card in your garden will start it.` |

Policy (ADR 0091):
- **Ask** once, at the first `session:start` with `settings.notifications === 'unasked'` and
  browser permission `default`. `controller.start()` emits `session:start` synchronously, so when
  the UI calls `start()` in the Begin click the request runs inside the user gesture (verified in
  unit tests). `requestPermissionFromGesture()` is exported for the UI to call explicitly.
- **Store** the answer with `controller.updateSettings({ notifications })`. Dismissed → stays
  `unasked`, not asked again this page load. A browser-side grant/deny is mirrored passively, but
  an in-app `denied` is never flipped to `granted` without an explicit request.
- **Notify** only when permission is `granted`, the setting is not `denied`, the page is **not
  visible-and-focused** (otherwise the in-page flow — chime, garden, widget — already shows it),
  and that moment (session × kind × block) was not notified before.
- **Deliver** via `ServiceWorkerRegistration.showNotification` (SW at `${BASE_URL}sw.js`, scope
  `BASE_URL`, the app's one registration, made at boot or here once permission is granted,
  whichever comes first; waits ≤ 4 s for activation), else
  `new Notification`. One tag `study-sprout-session` with `renotify`, so each message replaces
  the previous one. Click → the SW focuses an open app tab (same path preferred) or opens the app.
- Closed tab → nothing (no server); the garden completes the session on return.

### The service worker (`public/sw.js`)
- **What it does:** notification clicks (ADR 0092) and caching (ADR 0230).
- **Registration (`src/widget/service-worker.ts`, ADR 0230 › Registration):**
  - **One per page.** `registerServiceWorker(win)` registers `${BASE_URL}sw.js` with scope
    `BASE_URL` and memoises the promise per window, so the boot path and the notifications env's
    `prepare()` share it. It resolves null when service workers are missing, the context is not
    secure, registration fails (a `[sw]` warning) or it is blocked (Playwright's block mode
    resolves `register()` with nothing).
  - **At boot, after the garden.** `installServiceWorker({ afterPaint: renderer.whenReady() })` in
    `main.ts` waits for the first paint, then the `load` event, then an idle callback
    (`requestIdleCallback` with a 5 s timeout; 200 ms where there is none), and registers. The
    precache (about 620 kB) then downloads in the background instead of competing with the first
    load. Production builds only: the dev server never registers (its `'dev'` worker would do
    nothing anyway). If notification permission was already granted, the notifier's boot sync
    registers earlier through the same promise.
  - **Stale chunks after a deploy.** `installPreloadRecovery` (installed by `installServiceWorker`,
    dev included) listens for `vite:preloadError`. The first failure reloads the page and calls
    `preventDefault()` so Vite does not throw. sessionStorage `studysprout:preload-reload` records
    the build that reloaded (the entry chunk's path, from `import.meta.url`). If the same build
    fails again (a stale edge, offline, a chunk really gone), nothing reloads and the error
    surfaces: no loop. A later build may reload once after its own deploy. Without sessionStorage
    nothing reloads. Offline (`navigator.onLine` false) nothing reloads either and the reload is kept
    for later: on a first visit, before the precache is filled, it would replace the garden with the
    browser's error page. There are no lazy chunks yet; the handler is wired for those to come.
  - **Dev hook:** `sprout.sw.ready()` resolves once registration was tried (`{ scope }` or null);
    `sprout.sw.controlled()`.
  - **e2e:** service workers are blocked by default (`serviceWorkers: 'block'` in
    `playwright.config.ts`); `sw-*.spec.ts` and `widget.spec.ts` opt in (docs/TESTING.md).
- **Build manifest (ADR 0229):** the file starts with two placeholder lines,
  `self.__SW_VERSION__ = 'dev';` and `self.__PRECACHE__ = [];`. The production build replaces
  them in `dist/sw.js`. The `swManifest` plugin in `vite.config.ts` runs in `writeBundle`, after
  `public/` is copied, and the pure builder is `src/build/sw-manifest.ts`. The dev server serves
  the placeholders unchanged.
  - **The list:** every file `index.html` reaches, as absolute URLs under `/Ssprout/`. The HTML is
    listed as `/Ssprout/` and comes first, the rest sorted. That is the `main` and shared
    (`sky-light`) JS and CSS, any lazy chunks, the sprite worker, and the `latin` and `latin-ext`
    woff2 fonts the CSS references, all weights.
  - **Left out:** the studio, sourcemaps, `.woff` fallbacks, other font subsets and `sw.js`.
  - **Today's build:** 18 URLs, about 1.28 MB raw and about 620 kB on the wire.
  - **The version:** 12 hex digits of SHA-256 over the URL list and the HTML text. It changes when
    a listed name or the HTML changes, and not otherwise.
  - **Placeholders:** keep both lines exactly as written. The build fails if one is missing.
- **Caching (ADR 0230):**
  - **Caches:** one per version, `sprout-<version>`, plus `sprout-meta`, which records
    `{ version, previous }` under `/Ssprout/sprout-active-version`. Other names are never touched.
  - **Install:** precache every listed URL. A failed fetch is tried once more, and a file still
    missing fails the install: the current worker stays and the browser retries later, resuming
    with what landed. The page is fetched with `cache: 'no-cache'`.
  - **Activate:** delete the `sprout-*` caches except this version, the previous one and
    `sprout-meta`; enable navigation preload; `clients.claim()`.
  - **Fetch:** same-origin GET inside the base path only.

    | Request | Strategy |
    |---|---|
    | Navigation to the app (`/Ssprout/`, `/Ssprout/index.html`, any query) | Network first (navigation preload); the cached `/Ssprout/` when the network fails |
    | Other navigation in scope (`studio.html`) | Network (navigation preload), no fallback |
    | `/Ssprout/assets/*` | Cache first across our caches; a miss is fetched and a `200` stored in this version's cache |
    | Anything else (`sw.js`, cross-origin, non-GET) | Not handled: the network as usual |

    Lookups use `ignoreVary` (`Vary: Origin` from vite preview, `Vary: Accept-Encoding` from
    Pages would otherwise miss every module script).
  - **Dev (`'dev'`):** nothing is cached and no fetch listener is added, so the dev server and live
    reload behave as without a worker.
  - **Updates:** `skipWaiting()` and `clients.claim()` stay. A new deploy's worker installs, takes
    over at once and keeps the previous version's cache, so an open tab still finds its old chunks
    and fonts until it reloads. A tab open across two deploys can miss a file it never loaded;
    the `vite:preloadError` reload covers that. See ADR 0230, "The update story".

## Browser support

| Browser | Floating card | Title / favicon | Notifications | Worker ticker |
|---|---|---|---|---|
| Chrome / Edge 116+ desktop | ✓ Document PiP | ✓ | ✓ via SW | ✓ |
| Chrome Android | — (`supported: false`) | title only | ✓ via SW only | ✓ |
| Firefox | — | ✓ | ✓ (SW) | ✓ |
| Safari 16.4+ macOS | — | ✓ (favicon may not repaint) | ✓ (callback/promise permission) | ✓ |
| Safari iOS | — | — | — (needs an installed web app; no manifest yet) | ✓ |

## Debug API (`?dev`, `window.sprout.widget`)
`supported()`, `isOpen()`, `open()`, `close()`, `tickerMode()`, `title()`, `favicon()`,
`bloomed()`, `lastNotification()` (`{ kind, decision }`), `mountHarness()` (renders the card in
`iframe#sprout-widget-harness`, fixed bottom-right, through the same code path as PiP), `closeHarness()`,
`harnessMode()`, `harnessWatering()`.

## Tests
- Unit (`src/plants/view.test.ts` for the plant view): `ticker.test.ts` (fake worker, fallback,
  errors, the worker script, driving the real controller), `title.test.ts`, `favicon.test.ts`
  (model + drawing; pixels through `rasterContext`, a small software rasteriser in `test-helpers.ts`:
  no red anywhere and the sprout where the dot was, at 16 / 32 / 64 / 96 px on light and dark strips), `tab.test.ts`, `notifications.test.ts` (policy, permission flow, per-moment
  notifications), `view.test.ts` (view model), `card-art.test.ts` (card type sizes, line stacking,
  `fitStateLine`), `pip.test.ts` (card DOM via `mountCard`, PiP
  open/close/reopen/actions/bloom), `index.test.ts` (integration install/dispose).
- E2E (`tests/e2e/widget.spec.ts`): worker ticker, title countdown with `?speed=60`, favicon
  changes, pause, `Bloomed` while away, background notification via the SW (stubbed
  `showNotification`), no notification when attended, denied respected, PiP support detection,
  a faked PiP window (open / pause / resume / close), the iframe harness (plant painted, bloom), in
  a break the card waters the plant and skips the break. `tests/e2e/marks.spec.ts` decodes the
  bloomed favicon in the page and checks it at 16 / 32 / 64 px on light and dark strips (no red
  pixel, sap-green leaves, ink contrast). They run against the wired app (`main.ts`
  installs `window.sprout.widget` under `?dev`). Headless Chromium reports `Notification.permission === 'denied'`
  even after `grantPermissions`, so the spec's init script owns the permission value.
- Service worker caching: `src/build/sw.test.ts` runs `public/sw.js` in a fake worker scope (dev
  adds no fetch listener and caches nothing; which requests the fetch handler takes; install
  precaches with one retry, fails on a missing file and resumes; activate keeps this and the
  previous version and foreign caches). `src/widget/service-worker.test.ts` covers the registration
  (once, shared with notifications, null when unsupported or blocked, only after paint + load +
  idle, off when disabled) and the preload recovery (once per build, none without sessionStorage).
  `tests/e2e/sw-boot.spec.ts`: blocked by default the app boots without a worker; a dispatched
  `vite:preloadError` reloads once and a second one does not. `tests/e2e/sw-cache.spec.ts` waits
  for the app's own registration on the production build: one registration at `/Ssprout/`, the
  precache holds the list, a reload is controlled and goes through the worker, a miss under
  `assets/` is cached, an offline reload renders the garden, activation deletes a fake older
  version but keeps the previous one, and a notification click focuses the garden tab.
- Service worker manifest: `src/build/sw-manifest.test.ts` (the builder on a fake bundle: what is
  listed and left out, the base, when the version changes and when it does not, placeholder
  injection) and `tests/e2e/sw-manifest.spec.ts` (the served `sw.js` lists the served `index.html`'s
  entry script and links, the sprite worker, CSS and a latin woff2, nothing excluded, and every
  listed URL returns 200).
- Studio: section **Widget** (`#widget`): card at focus growth 0 / 0.3 / 0.7, break, watering
  mid-animation, paused, bloom, idle, another session waiting (Switch), two waiting (Resume), unknown-species fallback, favicons (enlarged + tab size on
  light/dark strips), `favicon-sizes` (the tab's PNG at 16 / 32 / 64 px, 1× and 2× DPR, light and dark
  strips, bloomed and running) and a 12 s loop of a whole session.
