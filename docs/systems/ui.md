# UI system

`src/ui/` — the page round the garden: a sheet of washi with the painting mounted on it, ink beside it and one red seal
(ADRs 0447, 0448). Nothing scrolls but a panel.
It drives the app **only** through the session controller (`src/core/controller.ts`) and reads
`controller.status()`; it never dispatches session actions or recomputes session maths (ADR 0050).

```ts
import { browserNotifications, createUI } from './ui';
const ui = createUI({
  root: document.querySelector('#ui')!, controller, store, bus, clock,
  getSpecies, slots: scene.slots, viewport: () => renderer.viewport,
  audio,                       // createGardenAudio(...) — optional
  widget: surfaces.widget,     // WidgetIntegration — optional (floating timer button)
  isKnownSpecies, reducedMotion,
  timeScale,                   // multiplies UI delays (dev `?uitime`); default 1
  schedules: scheduler,        // Scheduler — optional (Calendar section, waiting card)
  camera: { camera: renderer.camera, hitTest: (p, tol) => plants.hitTest(p, tol) }, // optional
});
plants.connectPlacement(ui.placement);
```
`surfaces = createTimerSurfaces(...)` (src/widget) is created just before the UI in `main.ts`; it
asks for notification permission inside `session:start` (the Begin click), so the UI passes no
`notifications` integration. Pass `notifications: browserNotifications()` only in a build without
the widget surfaces — the UI then asks in the Begin click itself.

## Components

The Study panel offers **Rename** beside the active task name, so editing does not require
finding a seedling in the garden. The plant card also offers **Rename** beside “Its story” for
growing, waiting and completed garden plants (ADR 0219). An inline, labelled text field uses the
existing task-name rules (40 characters, blank becomes “Study session”) and the planting sheet's
italic ink line (`.task-input`), which deepens on focus. Save (an ink slip) or Enter commits through
`controller.rename`; Cancel or Escape discards the draft and returns focus to Rename. A second
Escape closes the card. Ticks refresh progress without replacing the draft; closing or selecting
another plant discards it. In a phone card, which scrolls inside, opening the field scrolls the
whole form into view, so Save is not left below the cut. In Study, changing or ending the active
session discards its draft, so it cannot rename another session.

| File | What |
|---|---|
| `index.ts` | `createUI` — composition (stage overlay, dock sections, fixed layers), modes (`garden` / `planting` / `placement`), dialog management, flows, store/tick/bus wiring |
| `stage.ts` | the garden stage: `.stage-ui` overlay, the edge mask, the zoom-gesture hook (ADR 0130, 0132) |
| `stage-edge.ts` | pure alpha mask for the dissolving edge (`stageEdgeAlpha`, `fadeHeight`, `featherWidth`) |
| `blob-url.ts` | `blobUrl(data, type)`: a short URL for an image CSS shares through a custom property (ADR 0428) |
| `dock.ts` | the dock section registry (`createDock`, `orderSections`; contract in ARCHITECTURE › Dock) |
| `backdrop.ts` · `backdrop-sheet.ts` | the sheet behind each dock section (ADR 0208): `createBackdrop(host, { seed, strength })` lays `div.backdrop` (wash + leaf) and draws its SVG mask and wash for the section's size, again only when it changes; pure geometry `createTear`, `sheetOutline`, `sheetFibres`, `shadowLayers`, `sheetMaskSvg`, `sheetShadowSvg`, `SHEET` (`leaf`, `firm`) |
| `backdrop.studio.ts` | studio section `ui-backdrop`: a leaf, the calendar's firm sheet, the edge ×4, one seed at two heights |
| `near-view.ts` | the gate for work below the fold (ADR 0225): `createNearView({ ready })`; `request(el, task, { idle })` runs a task after the garden's first paint, when `el` nears the window (IntersectionObserver, `100% 0px`) or on an idle moment; never inside the request; `flush()`, `opened()`, `near(el)` |
| `dock-guide.ts` | the helper line under each heading, by state (`guideLines`, `GUIDE`; ADR 0201) |
| `wayfinding.ts` · `wayfinding-path.ts` | the guiding path from where the scenery's path leaves the painting (`pathOut()`, default the Japanese garden's stepping stones) down the dock's lane, a stone beside each visible heading (ADR 0202); pure geometry `layoutPath`, `brushOutline`, `stonePath` |
| `wayfinding.studio.ts` | studio section `ui-wayfinding`: the wide lane, the phone gutter, the stops, the draw-in |
| `smooth-scroll.ts` · `scroll-math.ts` | custom smooth scrolling (notched wheel/keys/jumps, native adoption, reduced motion) and its pure maths (ADR 0131); trackpads scroll natively (`smoothWheel`, ADR 0428); a focused inner scroller keeps its scrolling keys (`keyDirection`, ADR 0190) |
| `scrollbar.ts` · `brush-path.ts` | the brush-stroke scrollbar; seeded vertical brush strokes |
| `plant-section.ts` | "Your plant": the **active** session's plant, live `drawPlantView` painted when due (ADR 0225; `settle()`, `data-paints`, `data-painted`), watering on `session:water` (in focus and in breaks, ADRs 0153, 0441) / `water()`, wilt on cancel of that session, latest bloom or an empty bed when nothing is active; `paintRoundWindow`, `paintEmptyBed` (ADR 0134) |
| `calendar-panel.ts` · `calendar.ts` · `calendar.css` | the Calendar panel: Day / Week / Month, hours on desk, lists on phones (ADRs 0175, 0440) — docs/systems/calendar.md |
| `calendar-model.ts` | pure: view ranges, items, overlap layout (`layoutColumns`), month marks, opening window, week start |
| `calendar-art.ts` | the old chevrons, for the plant card until R9 |
| `schedule-editor.ts` | *Plan a session*, a view inside the Calendar panel; `pickerSurface` (popover on desk, view elsewhere). |
| `pickers.ts` | day and time pickers in the calendar's `Intl` formats (ADR 0192), opened on a `PickerSurface`; pure `pickerFormat`, `uses12h`, `dayLabel`, `timeLabel`, `splitTime`, `joinTime`, `stepDay` |
| `calendar.studio.ts` · `calendar-fixture.ts` | studio section `calendar`: the panel, the editor and the pickers in every layout, on a made-up week |
| `session-view.ts` | the one adapter from `controller.status()` to what the timer shows, with the garden the plant grows in when it is another one; `timerPhase` names what the session is doing |
| `session/timer.ts` · `sessions.ts` | the revamp's timer block and Sessions panel (below, › The timer block); with `plan-bar.ts`, `rename-form.ts`, `timer.css`, `sessions.css`. |
| `session/timer-view.ts` · `quiet.ts` · `announce.ts` · `begin.ts` | behaviour without views: the timer block in words, the fade, the spoken lines, starting a session (below, › The timer's seams) |
| `duration.ts` | numeral + slider 10–180/5 + chips 25/50/90 + tier words |
| `session/timer-view.ts` · `quiet.ts` · `announce.ts` · `begin.ts` | behaviour without views: the revamp's timer block in words, the fade, the spoken lines, starting a session (below, › The timer's seams) |
| `start-panel.ts` | starting a session: name, time, breaks, plants, a fixed footer (below, › Starting a session); `applyPrefill` / `clearPrefill` for a planned start (ADR 0173) |
| `duration.ts` | the number between minus and plus, the shortcuts 25/50/90 and a slider 10–180 in steps of 5 |
| `recent-names.ts` | the last three names under an empty name field, in the start and the plan form (ADR 0450) |
| `start.studio.ts` | studio section `ui-start`: the panel and the spots in every layout, day and night; `demoStart` mounts them by hand |
| `plan-line.ts` | plan as a segmented brush line (focus strokes, water-drop breaks); pure geometry `planSegments`, `xAtMinutes`, `planSummary` |
| `placement.ts` | choosing a spot: markers `button[data-slot-id]` for `controller.placementOptions(speciesId)`, the bar with Back and Begin, `highlight` observable (below, › Choosing a spot) |
| `progress/` | the Progress panel and the pressed flowers as a view — docs/systems/progress.md |
| `visit/` | with accounts on (lazy): visiting a friend's garden (Visits below) |
| `garden-data.ts` | export (`study-sprout-garden-YYYY-MM-DD.json`) / import (validated, errors inline, confirm before replacing) |
| `kit/` | the account UI's shared controls (below, › The account kit); only in the account chunk |
| `account/` | with accounts on: the account button at the top right, its menu and every account dialog (docs/systems/accounts.md › The account UI) |
| `friends/index.ts` · `visit/index.ts` | `attachFriends(shell, deps)`, `attachVisit(shell, deps)`: the two features' entries |
| `hints.ts` | ⓘ list of every tip incl. learned (retired) ones |
| `tips.ts` | small notes beside their control, one at a time, during focus too (ADRs 0124, 0211) |
| `tip-turn.ts` | pure: how long a note may stay in focus, and which (ADR 0457) |
| `tip-place.ts` | pure: where a tip and a message stand, clear of everything else |
| `quiet-line.ts` | one sentence at the top: completion, fauna arrivals (ADR 0054, ADR 0120) |
| `plant-labels.ts` | hover a finished plant → "task · minutes · date" (the plant system's painted-pixel hit-test with a camera, else `hitPlant` over sprite boxes and taps too); hidden while a plant card is open |
| `stage-camera.ts` | the camera on the garden (docs/systems/camera.md): gestures, zoom, keys, presses → plant card; `follow` keeps the view and the pale plants with the session |
| `focus-frame.ts` | pure: the growing plant in the middle of what the timer leaves free |
| `plant-card.ts` | the plant card (ADR 0167): `plantStory()` / `storyLines()` (pure), a dialog `.plant-story` beside the plant or docked on phones (up to 62 % of the stage); Esc / close / click away; a seedling's card refreshes each tick; a taller card keeps its name and scrolls `.plant-story-body` with `data-more="above below"`, a fade at the cut and an ink mark, the body a focusable region only while it scrolls (ADR 0190) |
| `previews.ts` | `renderPlantPreview(canvas, species, seed, growth?, createCanvas?)`, `createPreviewCache(getSpecies, createCanvas?)`: `get`/`paint` draw now (herbarium); `prewarm`/`paintReady`/`whenReady`/`paintPlot` never paint a sprite on the main thread (planting sheet, ADR 0222); `cardPreview` and `createPlantPicture`, the one painting of a plant for its card, the footer and the placement bar; `paintPlot`, `previewPixels`, `previewSeed`, pressed-flower pixels |
| `paper.ts` | the seeded shapes of the paper look: `scripts/paper.ts` writes them to `theme/paper/` (Theme › Paper, ADR 0447) |
| `icons.ts` | stroke data: the ink icons (`ICON_STROKES`) and the revamp's line icons (`LINE_STROKES`), as inline SVG (`ICONS`, `LINE_ICONS`) and Path2D (`drawIcon`) (no emoji, no icon fonts); `iconSet(lead)` says which drawing a shared name gets (Theme below); the sprout mark (`sproutMarkSvg`, `drawSproutMark`) that replaces every round red dot (ADR 0194) |
| `format.ts` | pure copy helpers: tiers, habitats, spoken durations, milestones, tip priorities |
| `ambient-light.ts` | `applyUiLight(root, grade)`: `data-tone` for the theme (`lightLuminance`, `toneFor`) |
| `context.ts` | `UIContext`: state shared by the components (internal) |
| `dom.ts` | tiny DOM helpers (`h('button.primary', …)`, `setText`) |
| `sheet.ts` | `createSheet`: the modal `<dialog>`, one sheet of paper over the page; the page is locked while one is open (ADR 0190) |
| `types.ts` | `UIDeps`, `UI`, `UIState`, `PlantingDraft`, `PlacementHighlight`, widget/audio/notification integrations |
| `notifications.ts` | `browserNotifications()`: the Notification API as a `NotificationIntegration` |
| `ui.studio.ts` | studio section `ui`: plant previews at a few growth values, pressed-flower treatment |
| `shell.studio.ts` | studio section `ui-shell`: icons, the sprout and brush marks, corner chips, scrollbar, pill states and "+N", session thumbnails and rows, plant-view states, the seed bed, the garden's edge, a tip note with its × (`tip-note`) |
| `stage-camera.studio.ts` | studio section `ui-camera`: the zoom, the plant card in each layout, a message, a plant's name, tips |
| `theme/` | the revamp's tokens, base rules and controls, and `index.css`, the one list of UI stylesheets in cascade order (Theme below) |
| `theme/theme.studio.ts` | studio section `ui-theme`: colours, type scale, every control in every state, icons, in both tones |
| `ui.css` | the old look's tokens on `:root` (`--ui-ink`, `--ui-ink-soft`, `--ui-ink-mute`, `--ui-paper`, `--ui-vermilion`, fonts), slips and buttons, the dock and the sheet shell; base 21 px (ADR 0136, checked by `ink.test.ts`) |
| `start.css` · `placement.css` · `tips.css` · `plant-card.css` · `gardens.css` · `more.css` | one feature each: the start panel; choosing a spot; tips and the quiet line; the plant card, hover label and zoom controls; the garden cards and opening notice; garden tools, pressed flowers, garden data and hints |
| `fonts.css` | the app's web fonts, the one place they are declared (see Fonts below) |

## Theme (`src/ui/theme/`, ADR 0447)
Ink on one sheet of washi, one red seal. No boxes, round corners, green or grey surfaces: things are parted by
room, a fine rule or a brushed line. By night the paper is dyed indigo and the ink is pale.

- **Stylesheets**: `theme/index.css` lists every UI stylesheet. Shared rules come first (`tokens`, `base`,
  `controls`, `ui.css`), then one file per feature. Change a control in `controls.css`, never by overriding it in a feature.
- **Colours** are set on `#ui` by `data-tone="day|night"`, or on any element with that attribute:

| Token | For |
|---|---|
| `--surface` | the paper (`--wash` is the same as three numbers: `rgb(var(--wash) / 0.7)`) |
| `--well` | a deeper tone of it, for a chosen row or a filled block |
| `--line`, `--edge` | fine rules (decoration) · empty squares, thin tracks (3 : 1) |
| `--ink`, `--ink-2` | text, marks, bars, growth · secondary text |
| `--seal`, `--on-seal` | the main action, what is stamped, the page you are on, today and now. Nothing else is red |
| `--water` | breaks: words, icon and the line of a plan |
| `--break`, `--on-break` | a break as a ground (the strip, the floating timer) |
| `--stone`, `--danger` | paused · errors and deleting |
| `--lift` | the shadow of a small slip: `box-shadow: var(--lift)` |

- They are registered with `@property`, so `#ui` alone cross-fades them. Do not put a CSS transition on a property that
  uses one of them: it would lag behind the fade.
- **Sizes** are on `:root`: `--t-*` type, `--space-1` to `--space-7` (4 to 36), `--z-*` layers and `--m-*` motion (time and
  easing together; all 0 under reduced motion). `data-layout="phone|rail"` changes the type sizes. There is no radius token.
- **Typeface**: `--font-text`, `--font-display`, `--font-digits`, named in `tokens.css` only (see Fonts). Titles, words
  that act, tabs, answers, names of plants and tasks are in the display face (weight 400); the rest in the text face. A question over its
  answers (`.field-label`, `h3.t-question`) is smaller and in the lighter ink, so the two are told apart before they are read.
- **`.ui`** is on the page's root, so everything inside has the controls. Disabled is `aria-disabled="true"` or `disabled`.
- **Type classes**: `.t-digits`, `.t-word`, `.t-total`, `.t-title-big`, `.t-title`, `.t-state`, `.t-body`, `.t-label`, `.t-small`,
  `.t-micro` set size, weight and line height together. `.icon` is 20 px, `.icon-state` 22 px with stroke 2.

### Recipes
| Want | Markup |
|---|---|
| Main action, one per view | `button.btn.btn-main`: a low seal as wide as its words. Never full width |
| … standing alone, two short words | `button.btn.btn-main.btn-square`: a 92 px seal |
| Second action | `button.btn`: a word with a brushed line. Gap between two: 20 px |
| … that deletes · without a line | add `.btn-danger` · `.btn-bare` |
| Icon button | `button.btn.btn-icon[aria-label]`, 44 × 44 |
| Inside a sentence, or one of a few names | `button.btn.btn-text`: the text's own face, underlined |
| Tooltip | `data-tooltip="Pause"` on a button with the same `aria-label`; `data-tooltip-side="top"` or `"start"`. After 500 ms, mouse only |
| Field | `label.field` > `.field-label`, `input.field-input` (`aria-invalid`), `.field-hint` or `.field-error` |
| Tabs, one of a few words | `.seg` > `button` with `aria-selected`, `aria-checked` or `aria-pressed`: the brush ring, `--round` past the word |
| Number or short word to choose | `button.shortcut` with `aria-pressed` or `aria-checked`: a brush ring round the chosen one |
| One line of a list to choose | `button.choice` (`aria-pressed` or `aria-checked`): the ring goes round its first child, the name |
| One picture of many | `button.choice.choice-ring` > `.picture`, name: the brush ring goes round the picture |
| Tick box · radio | a plain `input[type=checkbox\|radio]` in a `label`: a small square, stamped · a ring of ink |
| Switch | `button.toggle[role=switch][aria-checked]` > `span.toggle-track`, word |
| Slider | `input[type=range].slider`; set `--fill` (0 to 1) with the value |
| List | `ul.list` > `li` > `.list-row` (a `button` if it can be pressed) with `.list-text` and a `.list-line` inside it |
| Note, message, menu, popover | add `.slip`: a small piece of paper with its shadow. Square corners, no border |
| Whole page or section of paper | add `.paper` |
| Panel, sheet | `ui.panels.add` only: the panel is one sheet and tears its own edge (`data-torn`, `tornOf` in `panels.ts`) |
| Dialog | `createSheet` or the kit's `createDialog` |
| A name and its number, dots between | `span.leader[aria-hidden]` between them in a flex row with `align-items: last baseline` |
| Today, over a day's name | a 7 px mark in the shape of the seal (next row), as the navigation has for its page |
| Fine rule · brushed line | `border-top: 1px solid var(--line)` · `background: var(--rule) 0 100% / 100% 3px no-repeat` |
| A mark in the shape of the seal · ring | `background: var(--seal); mask: var(--seal-cut) 0 0 / 100% 100%` · `var(--ring)` |

**Chosen is drawn one way**: a brush ring round one of a few, whatever they are (words, numbers, a line, a picture, a day). The red square is
for on and off (a switch, a tick box) and for where you are (the open page, the garden on view, today).

Pointed at, a line gets thicker, a word's ring shows very pale and an empty mark darker; pressed, a word sinks by 1 px. Focus is a 2 px ink outline (a
field's line gets thicker instead). Plants and pictures stand on the paper itself, without a tile or a frame.

### Paper (`src/ui/paper.ts`)
The fibres, grain, torn edges, ring, rules and the seal's cut are seeded shapes. `npx tsx scripts/paper.ts` writes them to
`theme/paper/` as small files, and `paper.test.ts` fails while a file is older than its shape. The page draws none of them.
Masks stay under 4 KB: Vite puts those into the stylesheet, so a control never waits for its shape. The grain is on the paper by day only: on indigo it reads as sand. The paper's colour is a
plain colour under the fibres, there from the first frame and part of the cross-fade. `ink.test.ts` checks every ink on
both papers, also over the strongest fibre and grain. Do not put `filter` or `mask` on something that scrolls or moves:
the sheets have them on a still `::before`.

## Fonts
Zen Antique 400 (digits, titles, state words) and Zen Kaku Gothic New 500 and 700 (all small text), ADR 0442.
`src/ui/fonts.css` declares them. The app (`index.ts`), the timer surfaces (`src/widget/index.ts`, which copies the
rules into the PiP window) and the studio (`src/studio/main.ts`, `src/widget/widget.studio.ts`) import it.
`theme/tokens.css` is the only stylesheet that names them. Studio section: `ui-type`.

- **Files**: `src/ui/fonts/*.woff2`, one per face (15.8, 9.0 and 9.1 kB), with the licences beside them
  (`OFL-*.txt`, no Reserved Font Name). They are built, not downloaded: `python3 scripts/fonts/build.py
  <folder> src/ui/fonts`, where the folder holds `ZenAntique-Regular.ttf`, `ZenKakuGothicNew-Medium.ttf` and
  `ZenKakuGothicNew-Bold.ttf` from `ofl/zenantique` and `ofl/zenkakugothicnew` of github.com/google/fonts.
  It needs the Python packages fonttools and brotli.
- **Letters**: Latin-1, common punctuation and arrows, plus ā ē ī ō ū with capitals, ḥ Ḥ, ʿ ʾ. Anything else falls
  to the next name in the font list.
- **Values** (`em` of the font size):

  | | Zen Antique | Zen Kaku Gothic New |
  |---|---|---|
  | Tabular digit / colon | 0.585 / 0.292 | 0.5 / 0.251 (500), 0.258 (700) |
  | Digits without `tnum` | 0.5–0.597 | 0.398–0.509 |
  | Capital height / x-height | 0.726 / 0.473 | 0.7 / 0.48 |

- **Digits that count**: `font-variant-numeric: tabular-nums` and no letter-spacing. The `font` shorthand resets it, so
  set it after. `24:13` is 2.632 em wide (232 px at 88, 168 at 64, 147 at 56), `1:24:13` 3.509 em. The colon is
  raised only with tabular figures. A canvas cannot ask for them: draw each digit centred in its slot.
- **Weights and italics**: Zen Antique only at 400. On small text 400 gives the 500 file and 600 gives 700.
  Neither face has an italic. `font-synthesis: none` on `:root` keeps the browser from making a false bold or slanting:
  an old `font-style: italic` shows upright. It does not reach canvases: ask them for 400, 500 or 700, never italic.
- **Stand-ins**: `'Zen Antique Fallback'` and `'Zen Kaku Gothic New Fallback'` follow the real name in a
  font list. They are Times New Roman and Arial (or Liberation), scaled. Android has neither and shows
  its own serif and sans-serif.
- **Greek** (a few words in the coast's plant notes): Avenir Next on Apple devices, the closest in shape and weight;
  the system's sans-serif elsewhere. The small stand-in's `unicode-range` leaves Greek out for that.
- **Preloaded** (ADR 0231): the built `index.html` has `<link rel="preload" as="font"
  type="font/woff2" crossorigin>` for the first view's two files (titles, digits and buttons; small text), so they load with the HTML's own
  requests and the text is in its own fonts at the first paint. A build-only plugin in `vite.config.ts` adds
  them, finding the hashed files by their names (`FIRST_VIEW_FONTS` in `src/build/font-preload.ts`). A missing
  face fails the build. `crossorigin` is required, or the file is fetched twice. The dev server and the
  studio have no preloads.
- **Adding a face**: add it to `FACES` in `build.py`, its rule in `fonts.css` and `FACES` in `tests/e2e/fonts.spec.ts`; if
  the first view uses it, to `FIRST_VIEW_FONTS` too. Keep `-latin-<weight>-` in the name: the service
  worker's list looks for it. A file under 4 kB needs `?no-inline`, or Vite puts it into the render-blocking CSS.

## The shell (`shell/`, ADR 0440)
Wired in `index.ts` (devlog 306).

| File | What |
|---|---|
| `shell/layout.ts` | `layoutModeFor(w, h)` (pure) and `createLayout(root)`: `desk`, `phone` or `rail` from the window's size, kept on `#ui[data-layout]`. The only breakpoint; a change moves and closes nothing |
| `shell/panels.ts` | `createPanels(opts)`: the `PanelHost`. One panel at a time; views stack inside it. `coverOf` (pure): what a panel lies over |
| `shell/nav.ts` | `createNav({ items, panels, layout })`: one element, a bar, a bottom bar or a rail by CSS. An item names its panel, its icon markup and the layouts that show it; `GARDEN` closes the open panel |
| `shell/garden-name.ts` | `createGardenName({ name, panels, panel, chevron })`; `setPanel(null)` leaves plain words, for a visit |
| `shell/shell.css` | all of the above, plus `.shell-top`, `.shell-end` and `.shell-square` for the top right corner. The tokens come from `theme/tokens.css` |
| `shell/shell.studio.ts` | studio section `ui-frame`: 19 windows at their real sizes |

**Wiring.** `root` is `#ui`. Its direct children are the stage, the timer, the garden's name and
`div.shell-top` (the navigation, then `div.shell-end`). `garden()` returns what a phone page makes inert
(the stage, the timer, the garden's name, the corner), `bars()` the navigation. `onCover(covered)` is for
`renderer.setVisible(!covered)`. `painted` is the garden's first paint; only `ready()` waits for it.

**Opening.** The panel shows at once with its heading focused. Its content mounts on the first open, in the
same task, also while the garden is still being painted: someone asked for it. Work nobody asked for (the
start panel's previews, the garden cards' pictures) waits for the first paint; a card shows its pale
placeholder until then. Then `onOpen(view?)` runs, on every opening; `view` is what `open(id, { view })`
asked for, and the panel pushes it. `open` on the open panel goes back to its first view.
`setHidden(true)` closes a panel and keeps it from opening. An unknown id throws.

**Views.** `push` swaps the title, body and footer and shows *Back*. `pop` restores them with the scroll
position and the focus. `onBack` runs whenever a view leaves: *Back*, *Esc*, or the panel closing, which
drops all its views. `section[data-view]` names the top view, so a feature can size its panel for it.

**Focus.** Closing returns it to the opener, unless it is somewhere else by then or `restoreFocus` is false.
A panel opened from inside another one returns to that one's opener. The panels' layer moves behind the
bar that holds the opener, so Tab reaches the panel after that bar.

**Esc.** The host listens on the document and steps aside for an event already handled, an open dialog or
`popover="auto"`, and `yieldEsc()` (a tip). Otherwise it pops a view or closes the panel, and stops the
event. Listeners that come later in the order (plant card, placement, end question, visit) must be added
after `createPanels`.

**Cover** (`section[data-cover]`): `none` · `bars` (the start panel on desk) · `page` (phone, the
navigation stays) · `full` (phone, and any view pushed in a phone page; the start panel on a rail) ·
`sheet` (phone, with a scrim that closes it). The canvas never changes size.

**CSS hooks**: `--strip-h` (the session strip above the phone navigation) and the mount's (Page layout). `data-torn` says which
edge of the sheet is torn: `side` (from the right), `end` (from the left, a rail), `up` (a phone's sheet), `none` (a slip), `page`.
`#ui[data-quiet="faded"]` fades every `.shell-bar` by opacity only.

Motion is CSS alone: `@starting-style` and a discrete `display` transition. One panel replacing another
cuts (`.is-swapped`). `ready()` waits for the mount and for the motion to end.

## Starting a session (`start-panel.ts`, ADR 0440)
`createStartPanel(ctx, draft, layout, { chooseSpot, closed })` gives a `PanelDef` (`id: 'start'`) for the panel host. It works on the
shared `PlantingDraft`, so *Back* from the garden finds every choice.
- **desk, rail**: two columns that scroll on their own over the panel's own footer, which is always in view. On desk the footer is as high with one line of text as with two, so choosing a plant moves nothing.
- **phone**: the first page has the name, the time and the breaks. *Choose a plant* pushes the view `plant` (`PLANT_VIEW`), which holds
  the same plants element while it is open. Turning the phone pops the view, so rail shows both columns. `open('start', { view: PLANT_VIEW })` is for coming back from
  the garden: it focuses the chosen plant.
- **The breaks** follow the time until a plan is pressed: `planToOffer` (core/plans) has breaks from 50 min on. `draft.chosenPlan` is what was
  pressed; it wins wherever it is offered, and is forgotten after a planned session, whose breaks were its own.
- **The last names** (`createRecentNames(field, state, onPick)`) stand under the field while it is empty. The row keeps its room once a name
  is typed, so nothing moves; opened with a name, it is not there. One row: names without room in it are left out.
- **Focus** goes to the name on opening, unless the main pointer is a finger, where it would raise the keyboard.
- **Plants** stand in groups by the time they need. A card never leaves its group: a change of time reorders the groups and renames
  their headings (*50 min or more*, *Needs 90 min or more*).
- **A greyed plant can be pressed** (`aria-disabled`, not `disabled`): the footer says why. One that needs longer turns the main button into *Make it 90 min*, which also
  chooses it. Making the time too short for the chosen plant says the same, and long enough again it is chosen again.
- The card shows the picture and the names. The line and the places are in the footer, and in the card's accessible description.
- **Shelves** (`shelf.ts`): the plants of a group stand on a drawn line, each as wide as it is painted. One scale holds for a shelf
  (`shelfScale`), so heights beside each other are true; a shelf of taller plants is a little taller, a plant under 40 px is enlarged to that.
  `PreviewCache.frame` says where the plant is in its canvas; until it is painted `guessFrame` holds its place. The canvas has bare margins
  that lie over the neighbours, so nothing between it and the panel may clip.
- **What stands on the footer's line** (`start-stand.ts`) fills the room the questions leave: on a phone's first page some of the plants this
  time can grow (a tap goes on to them), on desk the chosen plant, large, over its name, or the bare plot for it. Under 84 px it stays empty. It is `aria-hidden`.

Hooks for tests: `section[data-panel-id="start"]`, `[data-species-id]` (with `data-locked`, `data-full`), `[data-plan-id]`, `input.duration`, `button[data-minutes]`, `.shell-foot .btn-main`.

## Choosing a spot (`placement.ts`)
A circle for each free spot, a blue square for a taken one, larger and filled when chosen. The target is 44 px. The bar (`[data-ui="placement"]`) stands on the paper in the timer's place and
says where the plant goes or what it replaces. *Begin* is `aria-disabled` until a spot is chosen; pressing a spot twice begins.
With a mouse a spot out of view is not shown (`data-unseen`): a drag shows it, or Tab, which brings it in.
Esc and *Back* go one step back. While `#ui[data-mode="placement"]`, the bars and the timer are hidden.

**With a finger** (phone, rail, or a coarse pointer; `placement-view.ts`, pure; ADR 0449) no two targets stand closer than 36 px:
- The step opens as far out as keeps the circles 44 px apart (`spotsPose`), all of them in view where that is possible, and at most at
  0.8 px per world unit. Closer in, it takes the place that shows the most free spots, the chosen one always among them.
- Spots that would still be under 36 px apart share **one circle with their number** (`circlesAt`, `button.marker-group[data-spots]`). It never
  chooses: pressed, the view comes closer until they stand apart. Which spots share one follows the zoom the view has or is going to. At the closest view every spot stands alone.
  A spot chosen at the painting's edge moves in (`nudge`).
- A spot beyond the painting's edge has a small mark on the edge (`data-away`). Pressed, or reached with the keyboard, it is brought in. Of marks within 24 px of each other or of a circle one shows. The line under the plant's name says that a drag shows more.
- A press means the nearest mark on the screen, whichever button took it. Only two presses on the same spot begin, and for 400 ms after a circle opened a press does nothing.
- `SPOT_ROOM` keeps the lowest spots off the painting's edge on an upright phone.

**With a mouse** every spot has its own circle, and where the mount crops one away (`anyOutside`) the view comes closer, so that a drag brings it in.

Closing returns to the whole garden unless a session has taken the view to its plant. `placement-view.test.ts` goes through every spot of every
plant in every garden, in eight sizes. In a spec, choose a spot with `pickSpot(page, id)`.

## Page layout
```
#ui (.ui-root) ─ section#stage (fixed, the mount) ─ canvas#garden
               │        ├ .stage-veil (paused: the paper colour at 0.48)
               │        ├ .stage-edge (the page's paper, torn, over the canvas's straight edge)
               │        └ .stage-ui: quiet line · plant label · markers · placement bar · opening notice · plant card
               ├ button.shell-name
               ├ .shell-top: zoom · nav.shell-nav · .shell-end (the speaker on a phone, the account)
               ├ section.timer[data-ui=timer][data-state]
               ├ .shell-panels: one section[data-panel-id] per panel
               └ .tips · live region · dialogs (the account's, top layer)
```
- **Nothing scrolls** (`src/style.css`). The painting is mounted on the page (ADR 0448): `shell/mount.css` gives its place and size
  as `--mount-x`, `--mount-y`, `--mount-w`, `--mount-h` on `:root`, with `--nav-h`, `--safe-t/r/b/l` and on a rail `--col-x`, the left of the
  column beside it. They follow the window and the layout only. Its media queries repeat `layoutModeFor`: change both.
- **The desk's foot** has its own measures: `--foot-x` (its margin: in line with the painting, but the strip is never narrower than about
  1000 px where the window has them), `--foot-w` and `--menu-w` (what the menu needs; the account's corner adds `--account-w`). The timer gets the rest,
  `--timer-max`. Three steps: from 1360 px one row holds the zoom and the menu; below, the zoom stands beside the garden's name;
  upright or under 900 px the timer has a row above the name, the zoom and the menu. *Begin* stands where *Choose a spot* was.
- **Beside the start panel** the timer is whole or not there: always without its buttons, under 1200 px gone. Under 900 px a wide panel covers the page.
- **Round the painting**: desk has the timer at the lower left, the garden's name over the menu at the lower right; a phone the
  name and the sound above, the timer and the menu below; a rail all of it in the column. Place new things by the
  mount's properties. What lies *on* the painting is a `.slip` in `stage.layer`, in stage pixels.
- **`index.ts` is the one place that puts the page together.** Each panel is one `panels.add` with its task's
  number; the timer is one mount (`createTimer`).
- **Panels**: `start`, `sessions`, `progress`, `calendar`, `gardens`, `sound`, `more`, and `visit` during a visit.
  Add one with `ui.panels.add({ id, title, size, mount })`; give the navigation an item if it needs a button.
- **A phone page over the garden** calls `ui.onCover`; `main.ts` stops the drawing with `renderer.setVisible`. The
  session, the title and the sound run on (ADR 0224's rule, without its IntersectionObserver).
- **Ends of a scrolling page** are thin (`--thin-ends`, 10 px, on `.shell-body` and the plant card), so no word is cut through. The body's own
  10 px of padding stand under it: a sticky bar at its top takes them in (`top: -10px`). Text, fields, signs and tips share the 20 px margin.
- **The controls stay** while a panel, a dialog or a plant card is open (`hold` in `index.ts`). Tips and garden
  messages show during focus and hold nothing.
- **Gardens** not on view are painted ahead only once their cards are about to be seen. The panel closes by itself
  once the chosen garden is there.
- **The wheel** over the painting zooms, with or without ctrl/⌘; over a card or a bar it is that control's.
- **Planned sessions** (docs/systems/calendar.md): the timer's *Start* for a due plan calls `openPlanting(opener,
  startPrefill(o))`; Begin links the new session to the occurrence. A normal start clears a leftover link.

## The timer block (`src/ui/session/timer.ts`, ADR 0440)
On desk the first row may run on over the buttons and the note stands under them, so neither moves the digits.
Design: docs/research/ui-revamp.md §6, §7, §9.1.

- **`createTimer(ctx, { layout, panels, start, sessions })`** gives three elements. `el` (`[data-ui="timer"][data-state]`) and
  `strip` are children of `#ui`; `veil` lies right over the canvas. Create it after `createPanels`, so that a panel hears *Esc* first.
  Call `render()` on every tick and refresh, and when the mode or the guest changes. It owns the fade: `timer.quiet`.
- **`el`** holds the block and the buttons, in this order. `data-state` is `timerView`'s state, `data-kind` is `home` (a seal beside
  the text) or `session` (buttons beside it, under it on a phone and a rail), `data-look` is `plain`, `break` or `paused` and picks the colours.
  Every button has `data-act`. One element per action is kept, so a button that stays keeps the focus; if the focused one goes,
  the main button gets it.
- **The next plan** (`nextLine`) stands under the note at rest (`first` and `idle`) when it is within a day. The scheduler's tick redraws it
  when it comes within reach or its day begins.
- **Its place** is the paper beside the painting: under it on a desk and a phone, in the column of a rail, in the middle of the
  height that is free. A break has its colour on the words, the digits and the line; paused is grey, and the painting pales.
- **It holds its longest words** on a phone (tests/e2e/session-words.spec.ts). The room between painting and menu is 13.375rem. In a session
  the room of a two-line note is kept under the buttons as far as there is any, so asking to end moves nothing. A name over 16 letters
  (`data-long`) stands on its own line under the state and the time. A button's word is never cut: a plan's name breaks inside the seal.
- **Fading** takes the buttons, the menu, the name and the zoom by opacity; the block, its line and the painting stay where they are.
- **What it keeps**: the end question (*Esc*, 15 s), the name being edited, and *Done* until *Close* or the next session. The running
  session's id is noted in `localStorage['studysprout:running']`; a page that opens and finds that session finished shows
  *Done*. It is not part of the garden's data.
- **The strip** is the timer on a phone's pages, 52 px above the navigation. It sets `--strip-h`.
- **Sessions** (`createSessions(ctx, { panels, start })`): `panels.add(sessions.def)`, and `render()` with the timer's. It draws
  only while it is open. A waiting row's ⋯ unfolds *Rename* and *End session* under the row.
- **Studio**: section `ui-timer`, every state in every layout (`testing-page.ts` puts both on a real controller).

### The screen stays on (`session/keep-awake.ts`, ADR 0455)
`createKeepAwake({ running })` holds one `navigator.wakeLock` sentinel while `running()` (the timer's phase is focus or break),
the page is visible and the choice is on. `index.ts` calls `sync()` with every timer render: without a change it does nothing.
The browser takes the lock back when the page is hidden; `visibilitychange` asks again. A refusal (a low battery; Safari
before a tap) waits for the next click or return. The choice is `localStorage['studysprout:awake'] = 'off'`, on by default: it belongs to
the device, so it is neither exported nor synced. More shows it as a switch row (`Row.on`), only where the API is.

## The timer's seams (`src/ui/session/`, ADR 0440)
Behaviour pulled out of the pill, the Study panel and `index.ts`, so the full-window layout can replace
the views without touching it. Contracts: `docs/research/ui-revamp.md` §13.

- **`timerView(input)`** (pure): the ten states of the one timer block, with its words, digits, plan segments
  and buttons. The timer block draws it. A session that runs comes first, then *Done*, a planned
  session, the waiting ones, idle. Rows from the top: icon, `label` and `detail`; `digits`, or `total` in their place;
  `segments` (each `filled` 0 to 1, `planLabel` says them in words); `note`. A button's `modes` are the only layouts that
  have it, `iconOnly` those that show its icon alone. *Resume* without a session means `waiting[0]`, so pass the
  one left last first. `durationText` is the interface's *1 h 40 min*.
- **`createQuiet(deps)`**: the fade, as `#ui[data-quiet="shown|faded"]`. The caller says which block runs through
  `session()` (null: the controls stay) and calls `wake()` whenever that changes. 4 s after the last input in focus, 6 s after
  Begin, 8 s in a break. It holds by itself for a pointer resting on a control (moved there: not one the page puts under a
  mouse that lies still, as Begin does with *Another subject*), a pressed pointer and visible keyboard focus in a control; `hold(reason)` is for what the page opened. A mouse must travel 8 px within 300 ms, lone modifiers do
  not count. A touch that wakes swallows its click, and its `pointerdown` arrives with `defaultPrevented`: the stage
  must not treat that touch as a tap (it may still pan). `toggle` is Space with nothing focused.
  Hints and garden messages show during focus too (the owner's decision, over the design's §7). `quiet` knows nothing of them:
  one that appears neither holds the controls nor brings them back, so never call `wake()` or `hold()` for it.
- **`createSessionAnnouncer(say)`**: `follow(view)` on every render speaks pause, resume, break, focus, the long pause and the
  30/10/5/1 min left, once each. The words are in `SPOKEN`.
- **`createStartFlow(deps, draft)`**: `prepare(prefill?)` readies the draft or refuses at three sessions, `overtaken()` tells
  that another session took over, `begin()` wakes the sound, asks for notifications once (`askForNotifications`), starts,
  links a planned session and clears the draft. The views around it stay in `index.ts`.

## Opening a garden (ADR 0429)
`ui/opening.ts` follows `UIDeps.opening` (the scenery host's state):
- the chosen card has `aria-busy="true"` at once;
- after 150 ms its button reads "Opening…" beside a turning ring, the message `.stage-opening` under the
  bars says "Opening the Greek coast…", and the live region says the same;
- once the garden is there: `onOpened` (however short the wait), which closes the Gardens panel, and, if the wait
  was shown, "The Greek coast is open." for 6 s;
- a garden that could not be painted: the message says so for 8 s (offline has its own words). Its card
  says the same in place of its line, with "Try again", until the next switch, because on a phone the panel covers
  the message. The panel stays open;
- one message at a time: while it stands, tips and creature messages wait (`tips.ts`, `quiet-line.ts`), and one already showing steps back;
  `onGone` lets the next one speak;
- under reduced motion the ring stands still.

## Gardens (ADR 0244)
With two or more available sceneries (`UIDeps.sceneries`) the panel **Gardens** (`gardensPanel`) opens under the
garden's name; on a phone More has the same cards as a view. `createGardensSection` makes them once, before any
panel opens, and whichever shows them takes the element.
- a small painting per garden (`button.garden-card[data-scenery]`, a toggle: `aria-pressed` marks the garden on view), its title
  beside it: the name, a line and "Open", or "Open now" with a small seal. All of it is the button; large text goes under the painting. The line (`gardenLine`) is
  "16 plants, 21 h 40 min": the plants standing there and all time focused for it, ended early too; "No plants yet" without any.
  The blurb is the card's accessible description;
- choosing a card calls `controller.showScenery(id)`; the scenery host cross-fades the stage
  (what shows meanwhile: Opening a garden, below);
- the thumbnail is a small overview of the garden (ADR 0285, `src/scenery/thumbnail.ts`): always
  the whole world at the same framing, never the camera's view. The canvas holds 320×200 CSS px
  at up to 2×, shown whole; `tearEdge` cuts the sheet's torn edge into the canvas itself, since a mask on what scrolls is slow. Its `data-still` names where it came from,
  best first:
  - `live`: the garden on view, drawn by `deps.drawOverview` (`renderer.drawOverview`): painting,
    sky of the hour, water, boulders, plants, creatures, paper. It is taken 1.5 s after the garden
    is ready and after its plants change (idle time), and again just before a card switches
    gardens. Under a phone's page the take waits until the page is gone or a card is seen (`setCovered`):
    it needs a still frame there, and nothing is drawn for a card nobody sees. `main.ts` refuses a take until the scene's painting covers the whole world (a phone
    paints its strip first). A garden you leave keeps its live thumbnail. One left before its first
    live take is painted small instead;
  - `stored`: the paint cache's `scenery-thumb` entry (every live or painted one is put there),
    so a reload shows each garden as last seen;
  - `painted`: a garden with neither, made from its overview painting (no plants, no sky plate),
    which the section pre-paints into the paint cache (below). Without a paint cache, or when that painting
    is a phone's strip, it is painted small (`paintThumbnail`, `draft`). A garden with a shipped still
    (`Scenery.still`, all four) takes that picture instead, at once (ADR 0446);
  - `waiting`: a pale wash (CSS only: sky, two far hills, ground).

  A stored thumbnail and a shipped still need no painting (devlog 273): a card within 400 px of the
  window takes them at once (`Thumbnails.show`), also before the garden is ready, during a session
  and while another garden is being painted.

  Dev: `sprout.ui.gardenThumbs()` → `[{ id, source }]`; `sprout.ui.gardenThumbsReady()` resolves
  once the garden on view has its live thumbnail and the others have one too (it starts the fill).
- **Pre-paint** (ADR 0339): on an idle moment once the garden on view has settled and its own thumbnail
  is taken, and only when the cards are about to be seen (their panel opens), the section's fill
  goes over every garden not on view and calls `deps.paintOverview(id, w, h, yieldTo, thumb)`
  (main: `prepaintThumbnail` → `sceneSystem.prepaint`). That paints the garden's overview and its
  sprites into the paint cache at the view a switch would paint, unless the cache holds them
  already. It runs in 8 ms slices after the scene's own paint jobs: one per frame while a card in
  the window itself is still waiting for its picture (devlog 273), else one per idle callback
  (250 ms timeout). Cards in the window are filled first. It pauses while a session is active or the tab is hidden, and is skipped on
  `navigator.connection.saveData` or a battery at 20 % or less and unplugged (`prepaintSkip`).
  With `thumb` (the card has no stored thumbnail) the painting comes back and is composed into
  the card's thumbnail. The coast (`prepaint: false`) is left out: opening it is the first time its
  painters and creatures are asked for. Dev: `sprout.gardens.prepaint()` → `{ state, reason }`,
  `sprout.gardens.prepaintReady()`, `sprout.scenePrepaint()`.

When the active seedling grows in the other garden, the timer pill adds
`button.pill-away` "Growing in the rocky waterfall · Go" ("Waterfall · Go" at ≤ 600 px),
which brings that garden into view.

The rest of the UI reads the garden on view: `deps.slots()` (placement markers' positions, the
camera's seedling framing, plant labels, `slotScreen`) and `deps.habitatWords?.()` (the planting
sheet's habitat line, the markers' names and the placement prompt: "will grow in the plunge
pool"). The camera frames a seedling only in the garden on view. Studio: `ui/garden-thumbs`,
`garden-thumbnails/thumb-*` (the painted ones).

**Each garden's flora** (ADR 0250). The planting sheet lists `controller.selectableSpecies(min)`,
which is the garden on view's flora: the waterfall's sheet shows only what grows wild in a
mountain gorge (plus the `fx-*` fixtures, which grow everywhere). A card's habitat line names only
the habitats the garden's slots have, in its words (`Scenery.habitatWords`; `GARDEN_HABITAT_WORDS`
without `deps.habitatWords`). A native name's `lang` comes from the species (`nativeLang(def)`,
default `ja-Latn`) on the sheet, the herbarium, the plant card and the plant view. The herbarium is one
book across gardens: once it holds specimens from more than one, each says where it grew
(`.specimen-garden`, "in the rocky waterfall"; `data-scenery-id` on the specimen).

## Visits (ADR 0419)
Without a session of your own, the visit's bar stands where the home block does: whose garden, and the way home as the seal.
While your session runs it keeps that place, and the bar is one line beside it (over the painting on a phone).

With accounts on, `src/ui/visit/` frames a visit to a friend's garden (docs/research/accounts-ux.md
§9). `attachVisit(shell, driver)` registers the handler the friends list calls.
- `model.ts`: the words. `driver.ts`: `VisitDriver` over the friends client, `readSnapshot` (ADR 0417)
  and the view store (ADR 0418). `index.ts`: the bar, the ways home, the dock, focus.
- `ctx.guest` (`GuestGarden`) is set during a visit. `viewedState(ctx)` is the garden on the stage: the
  plant card, hover labels and the camera's hit boxes read it; the timer, sessions and settings keep
  reading `deps.store`. `ctx.setGuest` also closes an open card.
- During a visit: `.ui-root[data-visiting]` (the friend's id); the section `visit` (order 5) with their
  gardens; `plant`, `gardens`, `calendar` and `tools` hidden, `session` shown only while a session runs;
  corner tools other than sound, the idle pill and "Another subject" hidden by `visit.css`; tips and quiet
  lines held back; the stage's labels name the friend's garden.
- Home: the bar's button, `Esc`, the browser's Back (one `history` entry per visit), a reload,
  `openPlanting`, the toast after a completed session, logging out, and a garden the engine could not
  paint (`driver.onChange`).

## Flows
```
idle ── Start studying ──▶ planting sheet ── Choose a spot ──▶ placement ── Begin ──▶ focus
  ▲                          ▲   (Esc/close → idle)          │ (Back/Esc)            │  ⇅ pause
  │                          └───────────────────────────────┘                        ▼
  │                                                                   break: Water · Skip break
  └── End → "End this session? Your <plant> won’t bloom this time." Keep studying / End
  └── complete → quiet line "Your <Plant> for “<task>” has bloomed."
paused ≥ 30 min → "Still with us?" Resume / End session

several sessions (ADRs 0150–0156):
focus ── Another subject ──▶ planting sheet ── … ── Begin ──▶ new session active, the previous one waits
  ⇅ Switch (a row)                    at 3 in progress: the limit note, focus on the first Switch
bloom / End ──▶ nothing active: rows offer Resume (the one left last as a small seal)
```
- Starting while a session runs: the sheet opens over it (the session keeps running until Begin);
  the planting flow steps out only if the active session changes elsewhere meanwhile.
- "Still with us?" only ever concerns the active session the gardener paused; a waiting session
  never asks (ADR 0150).
- The `PlantingDraft` (task, minutes, plan, species, slot) is shared by the sheet and placement,
  so Back keeps everything. Changing the time re-reads plans and selectable species.
- Begin is in the placement bar; markers select a spot (aria-pressed), double-click begins.
  After Begin, keyboard focus lands on Pause; Escape steps back out of the end question.
- First Begin asks for notification permission: the widget surfaces do it inside `session:start`
  (or the UI, if given a `NotificationIntegration`); the answer is stored with
  `controller.updateSettings({ notifications })`.
- Plant previews use the shared PlantView (src/plants/view.ts, same renderer as the widget), which frames
  what is painted (ADR 0445); species it doesn't know fall back to `renderPlantPreview`.
- As many plants stand on a shelf as their pictures and names have room for: three on most phones, two at 320 px, one with large text. A place
  is as wide as its name, and has 6 % more than the longest word needs: Linux rounds every letter to whole px. No word breaks.
- **Large text.** Type and line heights are in `rem`, never a line height in `px`. Rows with buttons wrap; the
  navigation's names stop growing where the longest one would touch its neighbour.
- **The sheet opens at once (ADR 0222).** Opening it paints no species: each card calls
  `previews.paintReady`, which draws only a preview that needs no main-thread paint (composed
  already, or its prewarm has landed). Otherwise the card shows the **waiting plot**, a small pale
  patch of turned earth where the plant will stand (`data-preview="pending"`). When the worker's
  sprite lands, the preview fades in over the plot (`landed`, 35 % → 100 % in `--ui-mid`, none
  under reduced motion). A card drawn at once is `painted`. Cards on screen are hurried first (an
  `IntersectionObserver` → `previews.whenReady`, the `drawPlantView` pending path), and the rest
  follow once those have landed.
- **One card per species, kept** (ADR 0428): the first prewarm builds the cards, the click shows them,
  and a refill (the time slider) edits what differs: locked, full, order. Another garden or pixel
  density builds them anew. Cards below the fold are skipped (`content-visibility: auto`).
- **Prewarm**: `planting.prewarm()` queues every selectable preview at idle priority in card order.
  `createUI` calls it on the first idle callback after `deps.whenGardenReady()` (main:
  `renderer.whenReady()`), and on `pointerover`/`focusin` of a Start control
  (`[data-anchor="start"]`, "Another subject"). A preview is composed as soon as its prewarm lands,
  so a later open only blits. The prewarm key is the card canvas's pixel size, DPR included
  (`previewPixels`). `ui.previewsReady()` (dev: `sprout.ui.previewsReady()`) resolves once every
  card shows its preview. The herbarium keeps the synchronous `paint`.
- Placement makes the dock, pill and corner tools `inert` (dock faded, pill hidden), glides the page
  to the top so the whole garden is the map; markers follow the renderer's viewport.
- After Begin, focus lands on the pill's Pause (the page stays on the garden). The pill's
  "Session controls" glides to the Study section and focuses Resume or Pause.

## States (`window.sprout.ui.state()`)
`{ mode, panel: 'idle'|'focus'|'break'|'paused'|'longPause'|'done', sessions: { visible, rows: [{ id,
taskName, active, running, action: 'switch'|'resume'|null, suggested, totalRemainingMs, growth }],
limit }, confirm, resting, dialogs, tips, markers, line, plantLabel, plantCard, draft, calendar, due,
scheduleSheet }` (the last three are null without a scheduler). `resting`: the controls have faded.

## Dialogs (ADR 0190)
Only the account's dialogs are `<dialog>`s, opened through `ctx.openDialog`: it closes other dialogs, never a
panel. Behind one the page goes under a leaf of paper (`::backdrop`). `html.has-sheet` says that one is open;
the toasts read it. `createSheet` measures a sticky `.sheet-foot`, so keyboard focus never hides under it.

## Accessibility
Real buttons with labels; `role=radiogroup` for plans; locked plants, and plants whose every spot holds a growing seedling (`data-full`, ADR 0205), `aria-disabled`; ink focus
rings (`:focus-visible`); sheets are `<dialog>` with focus on the heading and focus returned to
the opener; one polite live region announces start, pause/resume, break/focus changes, milestones
(30/10/5/1 min left — never every second), completion and cancel. Reduced motion: no breathing,
no fades.

## The account kit (`src/ui/kit/`, ADR 0425)
Shared by the account, friends and visit UIs; import from `kit/index.ts` (it brings `kit.css`). The
signatures are in `docs/research/accounts-ux.md` §10. What they leave to know:

- `createDialog` wraps `createSheet` and registers the element through `AccountHost.addDialog`, which
  gives it the page lock and the focus return. It focuses the first empty field with a fine pointer,
  else the title; when the opener is gone, focus goes to the account button. A press that began
  inside the paper never closes it. `onClose` also runs when another dialog takes its place.
- A dialog with tabs hangs from the top (`--kit-top`) instead of being centred, so the tabs stay under
  the pointer when a panel is taller.
- `createForm` takes fields and plain nodes in `fields`, in order. Validate in `onSubmit` with
  `field.setError`: the first wrong field gets the focus when it settles. Typing clears both kinds of
  error.
- `checkOnLeave(field, problem)` checks a field when it is left with something in it. Use it instead of a
  `blur` listener: an error line that appears while a button is being pressed moves the button, and the
  click is lost. The check waits for the click.
- `createMenu` re-reads `items()` each time it opens and on `render()`; the panel is placed beside its
  trigger, so it works inside a dialog. `run` is called with the menu closed.
- `confirmRow` returns the group: put it in the row. It leaves by itself once answered.
- `createToaster`: one toaster per page, the shell's (`shell.toast`). Toasts wait while a dialog is
  open; the six seconds are real time, also under `?uitime`.
- A toast lies on the painting, above its lower edge (`--mount-*`), so the timer and the menu stay free.
- On paper: a part of a dialog starts with its name and a fine rule (`.friends-part h3`), rows are parted by fine rules, a
  question in place hangs from a brushed line, and names of people, devices and settings are in the display face.
- `kit/testing.ts` has `fakeHost()`, an `AccountHost` for unit tests.

## Tooltips
Tips come from the core registry (`activeTips(state, ctx)`); the UI only decides placement.
**One note at a time** (ADR 0124): `pickTips` (format.ts) takes the highest `TIP_PRIORITY` whose control is on
screen; the rest wait. A tip's `anchor` is resolved as `[data-anchor="<anchor>"]` (except `garden`: the placement bar,
or the first taken spot for `swap`); a control that exists twice takes the first with room. `format.ts` also holds
`TIP_GROUP` and `tipSides`. Tips retire when the controller retires them, or the UI calls `controller.retireTip`.

**Where** (`tip-place.ts › placeTip`, pure): on one of the tip's sides where it fits in the window and is clear of
everything `tips.ts › standing` lists: every `[data-ui]`, an open panel, the timer's block and buttons, and the growing
plant (`growingBox`). A panel counts at the place it slides to, from its first frame. On a desk a tip about the menu goes above the garden’s name, which hangs over it. Without room the tip waits. A tip for a control in a panel stands in the panel's flow, by its
control (`seat`), so it never lies over the next one. Notes wait while a message shows and while a plant card is open.

**During focus** tips show too. The control of a showing note has `data-tipped` and stays while the others fade
(`tips.css`); nothing else comes back. On a phone the timer sinks into its buttons' place, so a tip about one of them
goes and comes with the buttons.

**It leaves by itself** (ADR 0457, `tip-turn.ts`): after `TIP_FOCUS_MS` of the app's `Clock` on screen; one note in a block of focus. `count()` adds up
the time between two looks if the note was free at both; `index.ts` calls `tips.tick()` on the controller's tick, and every layout looks too. The
note's words let the pointer through, so `isHeld` compares places. A retired note's control has `data-tipped="leaving"` until the note
has faded, so its bar fades whole and the others in it do not show. In a test: `sprout.advance(20_000)`; `speed=0` keeps a note standing.

**The note about notifications** (ADR 0455) is anchored at `length`, which the start panel sets on *How long?* once a time is
picked, a plant is chosen or a plan brought one, and on the plants of a phone's second page. It goes before the panel's
other notes, because the browser asks at Begin. Without notifications (`canNotify`) `keep-open` stands in its place.

**The breaks tip** needs `TipContext.breaks`: the draft's plan has some. **The sound tip** waits for the first finished session
(`stats.completed`).

**A tip that can do what it says** has `action` in the registry (the bell: *Turn it on*): one button, an ink word on its line, under the
words. `createTips({ act })` does it, in `index.ts`. It answers the first tap, also while the controls are faded (`quiet.ts`), and Tab goes control →
action → ×.

**Dismissing** (ADR 0211): a note is `p.tip > span.tip-copy (+ button.tip-do) + button.tip-x`; only the buttons, 44 px, take the pointer. The ×, or
Esc in the note (stopped there), calls `controller.retireTip(id, 'dismissed')`, and focus goes back to the control. No
new note shows until the old one has faded. Notes stand in their own layer, so Tab is threaded by hand: control → × →
what follows the control, and the same way back; the × of a floating note has `tabindex="-1"`, or it would come once more
at the end of the page.

**Tips of the account layer** (ADR 0400): a tip may exist only in some builds (`TipDef.exists`).
The sign-up tip `name-garden` exists when `TipContext.accounts` is true and is relevant with
`TipContext.naming`; both come from `accountTipFacts()` (`garden-data.ts`, filled by the account
layer through `offerTipFacts`, empty without it), which `index.ts`'s `tipContext` and the ⓘ list
(`hints.ts`) spread in. It points at *Sign up* or the person icon (`data-anchor="account"`), ranks after placement and swap, and the account layer retires it.

**Add a tip**: add it to `src/core/tips.ts` (copy, anchor, relevance, retire rule), put
`data-anchor="<anchor>"` on its control, and (optionally) give it a group/priority/sides in
`format.ts`. Unknown ids still show (lowest priority, own group).

## Fauna & completion line
Arrival copy lives in `src/core/fauna-unlocks.ts` (`arrival`). **Add a creature line** by adding
its unlock there with `announce: true`. The fauna system emits `fauna:arrived {id}` the first time
an unlocked creature is actually in view (ADR 0120); the quiet line queues it, shows it when the
garden is calm and then records it with `controller.announceFauna(id)` (ignoring that echo). The
UI no longer watches `newlyArrived`. Completion copy is `format.ts › completionLine`; a session with no spot (`unplaced`) says its plant was pressed.

**Messages** (`quiet-line.ts`) show for 6 s, during focus too, and never bring faded controls back. `placeMessage`
(tip-place.ts) stands them level with the bars, else under them, else above the timer; in the middle, left or right;
clear of the same things as a tip. They wait while a dialog, a plant card, a spot being chosen, a visit or a phone's page
is in the way.

## Widget integration
`src/ui/types.ts`:
```ts
export interface WidgetIntegration {
  readonly supported: boolean;       // Document PiP available
  open(): void | Promise<void>;      // called inside the button click (user gesture)
  isOpen(): boolean;                 // drives aria-pressed
  onChange?(fn: () => void): () => void; // optional: open/close notifications
}
```
Pass it as `createUI({ widget })`. Without it (or `supported: false`) the button is not rendered
and the `widget` tip is not relevant. `?dev&widget=fake` uses `createFakeWidget()`.

## Renderer integration
`ui.placement.subscribe((h) => …)` gives `{ active, speciesId, slots: [{id,x,y,occupied}], focused,
selected }` in world units. `main.ts` wires it: `plants.connectPlacement(ui.placement)` draws the
in-canvas highlight of the hovered/selected slot (ADR 0117).

## Ambient light
`applyUiLight` also sets `data-tone` on `#ui` for the theme (ADR 0440). `lightLuminance` is the relative
luminance of white under the light's wash: about 0.3 at night and above 0.7 in the other phases, in every garden.
Below 0.45 the tone is `night`, above 0.55 `day`, and between them it stays, so dusk cannot flicker.

`main.ts`: once the painting is ready, `ambience.onLight((grade) => applyUiLight(uiRoot, grade))`.

## Audio
`sound-mixer.ts` / `sound-mixer.css`: `createSoundView` is the mixer, `soundPanel` the panel around it; on a phone it is
a view of More. From the top: the bell's switch, *Bell at breaks and at the end* (`settings.bell`, ADR 0453; turned on, it rings
once); right under it *Garden sounds*, the same switch (`toggleSound`, also for the phone's speaker button), with a line only when sound
is on and still silent, saying why; *This
garden* / *Everywhere* (scenery and standard sounds, `aria-pressed`); for this garden the starting mixes, *Follow the garden*
first; the volume; a row per sound; *Clear this mix*. A row is the sound's name (a toggle: off, and on again at its level; its
note is the tooltip), a native range and the level ("Off", or "Auto" while it follows the garden).
Both collections share playback and volume; their levels are independent, with each scenery's saved levels keyed by its
sound id. All writes use `controller.updateSettings({ soundscape })`. Editing never unmutes. Auto means Follow the garden; an
edit switches to custom without changing the visual weather, and pressing it again brings your own mix back. Clear is scoped to the
selected collection and place. The optional audio integration adds `getScenery()` / `onSceneryChange(fn)`.

`createGardenAudio` is created in `main.ts` and passed as `audio`. The sound button toggles
`settings.muted` via `controller.updateSettings` (audio follows `settings:changed`) and calls
`audio.unlock()` inside the click; a persisted "sound on" unlocks on the first pointer/key gesture; Begin unlocks for the bell too. The `bell` tip
(first session only) stands by Sound in the bar, or by More on a phone, and turns the bell on itself (`toggleBell`, which rings once).

## More (`more.ts`, ADR 0440)
`createMore(ctx, parts)` gives the panel `more`, set like a table of contents: a row per thing that is needed rarely, its name
and under it how it stands, without icons or arrows.
Each opens as a view inside the panel (`panels.open('more', { view: 'data' })` goes straight to one); *Floating timer* opens
its window at once, and is there only where the browser has one. *Gardens* and *Sound* show on a phone only
(`.more-phone`), where the bar has no button for them: their views borrow the elements of the two panels.
`render()` runs with every UI refresh; the rows also look again when the window gets the focus.
- **Notifications** (`notifications-row.ts`): `notificationState(setting, browser)` is `on`, `off` (the person's own choice, kept as
  `denied` under a browser that allows it, ADR 0091), `blocked`, `unasked` (also after a reset in the browser) or
  `unsupported` (then the view says to keep the page open). *Turn on* asks the browser when it has not answered; a dismissed question changes nothing.
- **Garden data** (`garden-data.ts`): *Save a copy* and *Bring one back*. Before it replaces anything it says what is lost and what the file
  holds. `GardenDataView.el` is the account host's `dataBody`; the account's Settings has a second copy of the rows.
- **Tips** (`hints.ts`): every tip, the learned ones marked.
- Under the rows: *This garden lives on this device.*, until there is an account (`TipContext.signedUp`).
- **Pressed flowers**: the book is `progress/pressed.ts`, through `parts.pressed()`.

Studio: `ui-more` (the three panels by day and night, in all layouts).

## Debug API (`?dev`)
`?fixtures` adds the `fx-*` species (ADR 0055); `?uitime=0.05` scales UI delays; `?widget=fake`.
`window.sprout.ui`: `state()`, `refresh()`, `setTimeScale(n)`, `placement()`, `widget`
(fake only), `showPlantLabel(world)`, `slotScreen(id)` (client pixels), `panels()`
(`{ open: { id, views } | null, list }`), `openPanel(id)`, `closePanel()`, `panelReady()` (mounted, still, fonts in),
`quiet('shown' | 'faded' | 'auto')` (hold the controls, fade them now, give the fade back), `layout()`,
`onZoomGesture(fn)`, `gardenStills()` (gardens whose card holds a still). `ui.state().plantCard` is the open card. The camera's hooks are
`window.sprout.camera` (docs/systems/camera.md). `window.sprout.advance(ms)` jumps the dev
clock and refreshes the UI (e.g. into a break or a long pause); `window.sprout.advanceTo('HH:MM')`
jumps it forward to the next local time of day (pins the hour for tests).

## Tests
Unit: `shell/*.test.ts`, `dom.test.ts`, `session-list.test.ts`, `format.test.ts`, `plan-line.test.ts`, `plant-labels.test.ts`, `previews.test.ts`, `planting-sheet.test.ts`,
`ambient-light.test.ts`, `icons.test.ts`, `scroll-math.test.ts`, `smooth-scroll.test.ts`, `dock.test.ts`, `stage-edge.test.ts`, `ink.test.ts`,
`tip-place.test.ts`, `plant-card.test.ts`, `pickers.test.ts`, `prefill.test.ts`, `session/{timer-view,quiet,announce,begin}.test.ts` (views from `session/testing.ts`; calendar: `calendar-model.test.ts`, `calendar.test.ts`).
E2E: `tests/e2e/gardens.spec.ts` (the Gardens section: offered without `?dev` and the choice kept on reload, both gardens listed, choosing switches, planting in the waterfall through the real flow, keyboard, phone width), `tests/e2e/deferred-dock.spec.ts` (nothing drawn in the dock before the garden's first paint,
every section drawn once scrolled to with no section moving, Begin's click under 100 ms with "Your
plant" current once scrolled to), `tests/e2e/backdrops.spec.ts` (a sheet per section holding its content, the calendar's the
strongest, re-layout on growth / resize / view and not on a tick or scroll, the lane outside the
sheets, text contrast from pixels in four lights at desktop, hd and phone),
`tests/e2e/wayfinding.spec.ts` (the spine, the path at desktop and phone, never over text,
re-layout on section/content/resize changes, the stop being read, helper lines by state, one primary
per state, the pill stepping aside, hover and focus, the draw-in and reduced motion),
`tests/e2e/camera.spec.ts` (zoom gestures and controls, focus on start/switch, the plant
card, placement while zoomed, docked card on phones), `tests/e2e/parallel-sessions.spec.ts` (start two, switch, waiting time frozen, limit of three,
automatic watering in Your plant, the widget and title follow the active session, reload),
`tests/e2e/ui-shell.spec.ts` (page and stage sizing, wheel/keys/reduced-motion scrolling,
scrollbar drag, pointer mapping when scrolled, dock order and columns, dock controls + pill,
duplicated tools, Your plant, tips in their new homes), `tests/e2e/ui-session.spec.ts` (sheet, begin, cancel, breaks/watering, long pause, completion,
swap → herbarium, reload mid-session, keyboard), `ui-menu.spec.ts` (tips + hints, sound persistence,
widget button, export/import, creature line, resting panel, mobile), `ui-start-flow.spec.ts` (task
name, total time, plant cards), `session-rules.spec.ts`, `polish.spec.ts` (one tip at a time,
keyboard focus, `plantsReady`, paper edges, tall phones), `overlays.spec.ts` (sheets on washi, the
page locked, focus clear of a sheet's sticky parts), `marks.spec.ts` (no round red dot; sprout marks),
`tips-scroll.spec.ts` (notes ride with the page), `tips-dismiss.spec.ts` (the × by mouse, keyboard, Esc and tap), `tools-visibility.spec.ts` (tools at rest in every
light), `plant-card-phone.spec.ts` (long cards on small phones), `v2-acceptance.spec.ts` (one primary
action, the hover language, the switch tip). Screenshots: `npm run shots -- --query "fixtures" --eval "…"`.
