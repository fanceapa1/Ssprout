# The UI revamp: design specification

For the engineers who build it. Decision: ADR 0440. Break behaviour: ADR 0441 (built). Copy in *italics* is exact.
**The contracts in §13 are binding.** Where this file and an older document differ, this file wins until the
system docs are rewritten (task R13).

Pictures are named here as `[name]`. They were static mocks over real garden screenshots, in a stand-in typeface
(§9.2), and are not kept in the repository. Prefixes: `desk-` 1440×900, `small-` 1280×720, `hd-` 1920×1080, `phone-`
390×844, `land-` 844×390, `tab-` 820×1180. Where a picture and a number here differed, the number won.

## 0. For the owner: decisions you may want to veto
1. **A break shows the whole garden; focus goes back to your plant.** The view opens out when a break starts and
   closes in when it ends. It is the strongest sign of a break from across the room (§4).
2. **While you focus, finished plants turn pale** and only the growing one keeps its full colour (§5.2).
3. **Paused turns the whole picture pale.** Nothing else in the app looks like that.
4. **"Your plant" is gone as a section.** The garden itself shows the plant, close up.
5. **On phones the calendar's day is a list**, not a 24-hour strip. Planning is a button there, not a tap on an hour.
6. **Creature messages and tips also appear during focus** (owner, 2026-12-24). They stay small and do not bring the faded controls back.
7. **The painted paper edge goes away**, by day and by night, so the garden reaches the window's edges.
8. **Green replaces the vermilion seal** for the main button. Green means growing, blue means a break.

Open: **the typeface.** You are choosing it from a separate type study. Sizes and weights in §9.2 may shift with it.

## 1. What the design has to do
Study Sprout sits in the background while someone studies. From across the desk, in under a second, a glance answers:
am I in focus, on a break, paused or idle; roughly how far along; and that a plant grows because of it. Nobody ever
*needs* to look. Outside a session, the app shows what the studying has added up to.

Rules that settle arguments:
- **One thing at a time.** One timer block, in one place, for every state. One main button at a time.
- **State is told three ways**: the picture, a colour with an icon, and a word. Never by one alone.
- **Only a small tip or a garden message may appear by itself during focus**, one at a time, clear of the timer and the growing plant. No toast and no panel.
- **The painting is the only decorated thing.** Controls are plain. No paper slips, torn edges, brush strokes or seals.
- **No streaks, goals, comparisons, percentages of a target, or guilt.** An empty day is just empty.
- **Hierarchy comes from weight, colour and space**, not from size.

## 2. Layout modes
One switch, for CSS and JS alike. No other breakpoint decides layout.

| Mode | When (window size, CSS px) | For |
|---|---|---|
| `rail` | height < 500 and width ≥ 560 | a phone on its side |
| `phone` | width < 720, unless `rail` | a phone upright, a narrow window |
| `desk` | everything else | laptops, monitors, tablets both ways |

```ts
layoutModeFor(w, h) = h < 500 && w >= 560 ? 'rail' : w < 720 ? 'phone' : 'desk'
```
- 820×1180 is `desk`; 844×390 and 667×375 are `rail`; 390×420 (an on-screen keyboard is up) stays `phone`.
- `#ui[data-layout]` carries the mode. Changing it moves nothing in the DOM and closes nothing.
- Inside `desk`, one container rule: panels are never wider than the window less 32 px, and the start panel's first
  column narrows from 290 to 280 px below 1000 px.

**The stage** is a fixed layer over the whole window (`position: fixed; inset: 0; height: 100lvh`). The page never
scrolls. The canvas keeps its size when panels open, when controls fade and when a phone's address bar moves, because
every new canvas size re-initialises all drawing systems. Controls position themselves against the *visible* window
(`100dvh`) and the safe areas.

### 2.1 Phones: what is cropped, and where the paper band goes
The painting shows 600 of its 1600 units of width on an upright phone (ADR 0123). We **keep that framing**. Filling the
height would show only 462 units and push most planting spots off screen.
- Measured at 390×844: the sky already runs on above the painting, so there is no band at the top, only a faint join
  about 97 px down. At the bottom 97 px of bare paper is left, with a hard edge.
- **The bottom band is always covered.** The timer's pale area and the navigation cover the lowest 226 px or more in
  every state that shows the whole garden, and the planting sheet covers 150 px `[phone-idle] [phone-break] [phone-spot]`.
  Garden and controls read as one composition: the painting thins out into paper, and the words stand there.
- In focus the view is close, so the painting fills the screen from edge to edge `[phone-focus]`.
- Cropped at the sides in the whole-garden view: about 500 units each side. Zooming in lets you pan to them.

### 2.2 What the garden needs at its edges (for the painting session)
| Need | Today | Ask |
|---|---|---|
| Dusk to dawn: the light runs to the canvas's edge, over the paintings' own faded margins too | `src/ambience/night-edge.ts` paints a ragged paper margin, up to 116 px deep at the bottom of a 900 px high window | an option `edge: 'none'`, set by the app |
| By day: the paintings' soft fades at the sides may stay; they read as watercolour `[desk-visit]` | fine | nothing |
| Upright phones: no visible line where the sky continues above the painting | a faint join at the world's top edge | blend the join |
| Upright phones: nothing needed below the painting | bare paper | nothing; the UI covers it |

Until the option exists, R3 may let the canvas reach past the window (68 px at the top and sides, 14 % of the height at the
bottom), at one constant size all day and night. If that costs too much drawing time, nights show the margin and R14 records it. The night pictures here were cropped by hand to show the wanted result.

## 3. Where everything lives

### 3.1 The map
```
desk    [Japanese garden v]                 [Progress  Calendar  Sound  More] [account]
                          the garden
        timer block  [its buttons]                                          [-  +]
                     panels hang under the bar, on the right

phone   [Japanese garden v]                                   [sound] [account]
                          the garden
                          timer block
                          [ one main button ]
        [ Garden | Progress | Calendar | More ]        each one but Garden is a full page

rail    [Japanese garden v]                                      | Progress
                          the garden                             | Calendar
        timer block  [its buttons]                               | Sound
                     panels slide in beside the rail             | More
```

### 3.2 Everything the app does today, and its new home
| Today | desk | phone | rail | Change |
|---|---|---|---|---|
| Start studying (pill and dock) | timer block | main button | timer block | **merged**: one button instead of two |
| Task name, time, plan, plant | start panel | two pages | full panel, two columns | same choices, less text |
| Choosing the spot | on the garden, bar at the bottom | bottom sheet | bar | camera starts closer on phones (§6.2) |
| Timer, block and total time, plan line | timer block | same | same | total time moves into the plan line and its label (§8) |
| Pause, resume, end, skip break | beside the timer | under the timer | beside the timer | same |
| "Still with us?", end question | in the timer block | same | same | no dialog |
| Rename the running task | press the task name in the timer block | same | same | demoted from a visible *Rename* button; also on the plant card |
| Up to three sessions, switch, *Plant another* | *Sessions* panel above the timer | bottom sheet | panel | **demoted** one press deep: most people run one |
| "Growing in the rocky waterfall · Go" | second line of the timer block | same | same | same |
| Planned session due | timer block | same | same | **merged**: one place instead of a card and a slip |
| Calendar, plan editor, pickers | *Calendar* panel | *Calendar* page | panel | the editor is a view inside it |
| Plant card | beside the plant | bottom sheet | beside the plant | same |
| Hover label on plants | same | none (as today) | none | same |
| Your plant | – | – | – | **merged** into the garden: close view in focus, *Done* at the end, plant pictures in Progress |
| Gardens | the garden's name, top left | same, and in More | same | the name says where you are and is how you switch |
| Sound on/off | *Sound* panel, first button | speaker button, one tap | *Sound* panel | same setting |
| Sound mixer | *Sound* panel | More › Sound | *Sound* panel | same |
| Floating timer | button beside Pause, and More | – (not supported there) | – | promoted: it is the best background surface |
| Pressed flowers | Progress, and More | same | same | **merged** into what your studying added up to |
| Garden data | More | More | More | demoted: rare |
| Hints list | More › *Tips* | same | same | renamed |
| Tips, one at a time | next to their control | same | same | also during focus: the tip and its control stay for 20 s, the rest fades; back in the break (ADR 0457) |
| Creature and bloom messages | top centre | under the top row | top centre | creatures also during focus; blooms become the *Done* state |
| Zoom + / −, *Whole garden* | bottom right; the wheel zooms too | pinch and double tap; *Whole garden* shows when zoomed | as phone | **dropped on touch layouts**: two buttons for what fingers do. Double tap is the one-finger way |
| Notifications setting | More › *Notifications* | same | same | **new row**: until now it could not be changed after the first question |
| Account, friends, visits | right of the bar | right of the speaker button | under the garden's name | same flows (§6.12) |
| Guiding path, dock headings and helper lines, page scroll, brush scrollbar, paper backdrops | – | – | – | **removed** with the scrolling page. What helper lines taught lives in the first visit's sentence, the tips and the panels |

## 4. The three glance signals
| | The picture | The timer's corner | Icon and word | Plan line |
|---|---|---|---|---|
| **Focus** | close on the growing plant, in full colour; others pale | paper colour, dark digits | sprout, *Focus* | green, filling |
| **Break** | the **whole garden** | **solid blue**, white digits | drop, *Break* | white on blue |
| **Paused** | the same view, **washed out** | paper, grey digits | two bars, *Paused* | grey |
| **Done** | close on the bloom, all plants in full colour | paper, the word *Done* | tick | full |
| **Idle** | the whole garden | no digits, a green button | – | none |

Checked by shrinking the pictures to 180 px wide (about a laptop seen from four metres): focus, break and paused stay
apart by picture and colour alone, by day and by night, without reading the digits. That is an acceptance check (R14).

The colours keep their meaning everywhere: green is focus and growth, blue is a break, grey is paused. The favicon, the
floating timer, the calendar and the plan line follow it.

## 5. The garden during a session

### 5.1 Framing: the growing plant is the subject
At Begin, on a switch and when a break ends, the camera glides to the growing plant `[desk-focus] [phone-focus]`. It
frames the plant's **full-grown box**, so the camera does not move while the plant grows.

`framePose` in `src/render/camera.ts` already takes `inset`, `anchorX`, `anchorY` and `fill`. **No change is needed in
`src/render`.** The change is in `src/ui/stage-camera.ts`: `focusSession` calls
`camera.focusRect(box, { reason, ...focusFrame(stageSize, layout, timerRect, box) })`. `focusFrame` is a new pure function in
`src/ui/focus-frame.ts`:

| Case | inset | anchorX | anchorY |
|---|---|---|---|
| the stage is taller than wide (phone, upright tablet) | bottom: from the *raised* timer block's top less 24 px to the stage's bottom | 0.5 | 0.54 |
| `desk`, wide | none | 0.54 | 0.5 |
| `rail` | none | 0.6 | 0.5 |
| wide, and the framed box would come within 24 px of the timer block (a weeping cherry) | left: the timer block's right edge + 24 px | 0.5 | 0.5 |

Today's default anchors (0.42 or 0.58) put the plant off to one side; these put it at the optical centre of the free area.
The timer never covers it. If the person has moved the view during this session, only the next Begin or switch moves it again.

### 5.2 Setting it apart
**Finished plants are drawn at 38 % while a session is in focus**; the growing plant, the ground, water, rocks and trees stay
as they are. Like a painter's first pale layer, the others are there but not finished with. No glow, outline, marker or arrow.
- New in the plant system (`src/plants/system.ts`): `setEmphasis(id: string | null)`. With an id, every other plant, its shadow,
  its rim light and its reflection in the water (the plant system draws that too) are drawn at 0.38 opacity. It eases over 1.2 s; under reduced motion it cuts.
- On at focus; off in breaks, when paused, when done, when idle, on a visit, while a plant card is open and while choosing a spot.
- Waiting seedlings of other sessions are pale too.

### 5.3 Breaks
The view glides out to the whole garden as the break starts, so the watering (3 s in) is seen. It glides back to the plant when
focus resumes. This follows the same rule: if the person moved the view, it stays where they put it.

### 5.4 Paused
`.stage-veil`, a flat layer in the paper colour at 0.7, fades in over the canvas in 600 ms. No blur, no filter.

## 6. Every state

### 6.1 First visit, idle, planned session due
| State | Block | Notes |
|---|---|---|
| First visit (no session ever) | *Study Sprout* / *Start a session and put this aside. A plant grows here while you study.* / **Start studying** | `[desk-first] [phone-first]`. The controls show before the painting is ready |
| Idle, studied today | *1 h 40 min* / *studied today, 3 plants grown* / **Start studying** | `[desk-idle] [phone-idle]` |
| Idle, nothing today | *16 plants* / *grown in this garden* / **Start studying** | never "0 min today" |
| Idle, sessions waiting | *Essay draft* / *Waiting, 41 min left* / **Resume** · *Start another* | with two waiting: *2 sessions waiting* / **Choose one**, which opens Sessions |
| Planned session due | calendar icon *Planned for 15:00* / *Organic chemistry* / *50 min, Pomodoro* / **Start** · *Not this time* | `[desk-due] [phone-due]`. Without a length: *You choose the time when you start* |
| Due, but three are growing | same title / *Three plants are growing. Finish one to start this.* / *See sessions* | |
| Due during a session | nothing on the garden; one notification. The plan waits in Sessions and shows when the session is over | |

### 6.2 Starting: what, plant, spot
The choices stay deliberate; nothing is chosen for you except what you chose last time (time and plan). Five presses when the last
settings fit: Start studying, a plant, Choose a spot, a spot, Begin. As many as today, but with nothing to scroll past or read first, and
the next button always in view. Pressing a spot twice begins at once, as today.

**desk** `[desk-start] [small-start]`: one panel, 760 px wide, from 16 px below the window's top to 16 px above its bottom. Left column:
name, time, breaks. Right column: plants, scrolling on its own.
**The footer is fixed and always in view**, 68 px high: the chosen plant's picture, name, its line and where it grows, and the main
button. It is part of the panel's layout, not sticky content. Checked at 1440×900 and 1280×720; at 600 px of height both columns scroll
and the footer stays.

**phone** `[phone-start] [phone-plant] [phone-spot]`: page 1 *New session* with **Choose a plant**; page 2 *Choose a plant* with the same footer
as desk, the button full width. **rail** `[land-start]`: the desk panel over the whole window.

- **Name**: focused on open with a mouse or keyboard; on touch it is not, so no keyboard pops up. Empty is fine (*Study session*).
- **Time**: the number, a slider (10 to 180, steps of 5) and 25, 50, 90. The selected shortcut is marked.
- **Breaks**: one card per plan with its name, its blocks in minutes and a small plan line. Under 30 min only *Unbroken* shows, as text.
- **Plants**: groups by the time they need, the best this session can grow first: *50 min or more*, *25 min or more*, *10 min or more*. Then, greyed,
  *Needs 90 min or more*. Moving the slider regroups at once. A greyed plant, when pressed, says in the footer
  *Weeping Cherry needs 90 min or more.* and offers **Make it 90 min**.
- A plant whose spots are all taken by growing seedlings is greyed: *All its spots are taken by growing plants.*
- **Footer before a plant is chosen**: *Choose a plant to go on* and the button at 50 % (`aria-disabled`, still focusable).
- **Choose a spot** closes the panel. The garden shows whole, with every free spot marked `[desk-spot]`.
- On phones placement opens at 1.3× on the nearest free spot, so one finger can pan to all of them (the camera allows the whole painting from 1.25×).
- **Markers**: 18 px disc in a 44 px target, paper fill, green ring. Taken spots are blue rounded squares. The chosen one is a larger solid green disc.
- **The bar** `desk`, or sheet `phone`: the plant's picture, name, a line, *Back*, **Begin 75 min**. The line is *Choose a spot* → *By the pond. Pick another circle to
  move it.* → for a taken spot *Replaces Camellia. It will be pressed and kept.*
- *Back* keeps everything. *Esc*: back one step. Pressing Begin on the first session asks for notification permission, as today.

### 6.3 Focus `[desk-controls] [desk-focus] [phone-controls] [phone-focus] [land-focus] [tab-focus]`
Block: sprout *Focus* and the task; digits (time left in this block); plan line.
Buttons: *Pause*, *End*, floating timer (icon, desk only), *Plant another* (icon on phone and rail) or *2 waiting*.
After 4 s without input the controls fade (§7).

### 6.4 Break `[desk-break] [desk-breakfaded] [phone-break]`
Block: drop *Break*; for the first 6 s *Your iris is being watered*, then *Focus resumes at 14:40*; digits; plan line.
Buttons: *Skip break*, pause (icon), *End* (on rail: *Skip break* only; the others are in Sessions). Nothing to tap. Matches ADR 0441: the watering runs 3 s in and takes 2.5 s;
the wording *resumes* is the notification's. If the break was already watered when the app opened, the first line is skipped.

### 6.5 Paused, "Still with us?", ending
| State | Block | Buttons |
|---|---|---|
| Paused `[desk-paused]` | two bars *Paused*, the task; grey digits | **Resume** · *End* |
| Paused in a break | *Paused*, *Break* | **Resume** · *End* |
| Paused 30 min `[desk-still]` | *Still with us?*; under the line: *Paused for 30 minutes. Your iris keeps its growth.* | **Resume** · *End session* |
| End pressed `[desk-end]` | *End this session?*; under the line: *Your iris won't bloom this time.* The timer runs on | **Keep studying** · *End session* |

*Esc* or 15 s without an answer returns from the end question to focus.

### 6.6 Done `[desk-done] [phone-done]`
Tick, the task and its minutes; *Done* in place of the digits; full plan line; *Your Japanese Iris has bloomed.* A plan whose time has come is offered here (*Organic chemistry was planned for 15:00.* · **Start Organic chemistry** · *Close*).
**Start another** · *Close*. With sessions waiting: **Resume Essay draft** · *Close*. If it replaced a plant, add *Camellia was pressed and kept.*
It stays until a button is pressed or a session starts: that is how someone returning to the desk learns it. After a reload it shows
only if the session ended while the app was closed. A plant with no spot: *Your Japanese Iris was pressed and kept.*

### 6.7 Several sessions `[desk-sessions] [phone-sessions]`
Panel *Sessions*: a row per session with its plant, the task, *Growing now, 24 min left* or *Waiting, 41 min left*, and *Switch*. Under them *Plant another*; at three:
*Three plants can grow at once. Finish one to plant another.* A waiting row's ⋯ menu: *Rename*, *End session*. Switching closes the panel; the camera
goes to that plant. With one session, *Plant another* skips the panel and opens the start flow.

### 6.8 Progress `[desk-progress] [phone-progress] [desk-progress-night]`: see §8.2
### 6.9 Calendar `[desk-calendar] [phone-calendar] [land-calendar] [desk-plan] [phone-plan]`
- *Day*, *Week*, *Month*; previous, *Today*, next; *Plan a session*. The last view is remembered per device, as today.
- **desk**: day and week are the hour grids of today; week is the default there. The now line runs *behind* blocks. Pressing an empty time opens the editor with it.
- **phone, rail**: *Day* is the default: a strip of seven days, then the day's entries as a list, then the button. *Week* is the list for seven days with a heading per day. *Month* is the grid with a
  dot per plant grown (at most three, then a number) and a ring for a plan; a day opens its list.
- Entries: grown (pale green), growing now (solid green), planned (outline), passed (outline, secondary text, *Passed*), ended early (well colour, *Ended early*).
- **Plan a session** is a view inside the panel with *Back*: *What will you study?*, *Day*, *Time*, *Repeat* (*Once, Daily, Weekdays, Weekly*), *How long?* with *Decide later*, then *Breaks* once a length is chosen. **Save plan** · *Cancel*. The pickers are views inside
  it on phones and popovers on desk. For a repeat: *Change only this one, or this and all later ones?* Removing: *Remove* → *Remove this plan?*

### 6.10 Gardens, Sound, More `[desk-gardens] [desk-sound] [desk-more] [phone-gardens] [phone-more]`
- **Gardens**: a card each: picture, name, *16 plants, 21 h 40 min* or *No plants yet*, and *Open* or a tick *Open now*. Opening: the button reads *Opening…* and the panel stays until the garden is there, then closes. Failure texts as today (ADR 0429). The blurb moves to the card's accessible description.
- **Sound**: *Turn sound on* / *Turn sound off* and *Sound is off*; *This garden* / *Everywhere* (scenery and standard sounds); the starting mixes with *Follow the garden* first; a row per sound with its slider; *Clear this mix*. Same settings, same rules (ADR 0213).
- **More**: rows with an icon, a name and a line (§10). Each opens as a view inside the panel. *Floating timer* opens its window at once.

### 6.11 Plant card `[desk-card] [phone-card]`
Name, native name, the task with its minutes, the day planted (a seedling: *40 % grown, 24 min to go*), its line, its note, what it replaced, *Rename*. Beside the plant on desk and rail, 300 px wide; a bottom sheet on
phones, at most 60 % high, scrolling inside. During focus a click on a plant works only while the controls show.

### 6.12 Account, friends, visiting `[desk-account] [phone-account] [desk-visit]`
Flows and words stay exactly as in `accounts-ux.md`. Only looks and place change.
- The account button is a 48 px square (44 on phone) at the right end of the top row. Guests see *Log in* and *Sign up* from 1100 px up, a person icon below that. It fades with the controls. `!` and request counts do not bring the controls back in focus.
- Its menu, dialogs, forms and toasts take the new tokens. They stay modal dialogs above everything.
- **Visiting**: the garden's name is replaced by *You're visiting Mika's garden* (phone: *Mika's garden*) with **Back to my garden**. The navigation is hidden. With two or more of their gardens, the name opens their Gardens panel. A running session keeps
  its timer block; idle shows no block. Emphasis, veil and camera moves for your own session are off.

## 7. What fades, and what brings it back
**The timer never fades.** The block (icon, word, task, digits, plan line) stays at full strength.
**Fades together**: the garden's name, the navigation, account, zoom, the block's buttons, the mouse pointer (over the garden). A tip shown by itself stays with its control for 20 s and is back in the break (ADR 0457).

| | Fades after | In |
|---|---|---|
| Focus | 4 s without input (6 s after Begin) | 400 ms |
| Break | 8 s | 400 ms |
| Paused, "Still with us?", end question, done, idle, due | never | – |

**Held** (does not fade) while: a panel, menu, dialog, plant card or tip has been opened by the person; the pointer rests on a control; keyboard focus is inside a control; a
drag or pinch is going on; a screen reader's focus is on a control (it is keyboard focus).

| Input | Brings the controls back |
|---|---|
| Mouse | moving 8 px or more within 300 ms (a bumped desk does not count), a click, the wheel |
| Touch | a tap anywhere. **That tap does nothing else**: it opens no plant card and presses no button |
| Keyboard | any key but a lone modifier. *Tab* also moves to the first control; *Space* pauses or resumes when nothing is focused |

- Zooming or panning during focus works at once and brings the controls back.
- **Screen readers and keyboard**: faded controls stay in the page, in the tab order and in the accessibility tree. Only `opacity` changes; never `hidden`, `inert` or `visibility`. Focus on one shows them all.
- They stop taking the pointer while faded (`pointer-events: none`), so a tap in the corner cannot press an unseen button.
- Announcements stay as today: start, pause, resume, break, focus, 30/10/5/1 min left, done. The digits are `role="timer"`, not live.
- Reduced motion: the controls cut in and out; nothing slides.

### 7.1 On phones the block settles down, and rises without a jump
The buttons sit under the plan line, so without them there would be a hole.
- **Settling**: the buttons fade (400 ms); then the block and its pale area slide down 62 px into their place (500 ms, ease in-out) `[phone-focus]`. The painting gets that space. The camera does not move: it was framed for the raised block.
- **Returning** `[phone-controls]`: on the tap, the block slides up 62 px (240 ms, ease-out) and the buttons fade in where they always are (from 120 ms to 300 ms). They take taps from 300 ms on. So nothing under the
  thumb moves: the block moves *away* from the thumb, and the buttons never move at all.
- It is one `transform` on the block, no layout. On desk and rail the buttons stand beside the block, so nothing moves.

## 8. Progress

### 8.1 At a glance, on the garden
- **The plant**: growth is the progress. It is close, in the middle, in full colour.
- **The plan line** under the digits: one segment per block, wide as its minutes; breaks are the short blue ones. It fills from left to right over the whole session. 8 px high so it reads at a distance.
  Its label: *Block 2 of 2. 24 min left in all.*
- **The digits**: time left in this block. From an hour up, `1:04:13` at 0.78 of the size, so it fits the same width.

### 8.2 The Progress view: what studying added up to
In this order:
1. *Week* · *Month* · *All time*.
2. The total: *6 h 10 min*, and under it *21 to 27 December, 9 plants grown*. Arrows left and right go to earlier weeks or months.
3. **The chart**: focused time per day (week), per week (month), per month (all time; the last 12, then scroll). One colour, green. The time stands over each bar, the day under it, and **under each day stand the plants that day grew**. In month and all time
   the pictures become a count: *9*. An empty day has its base line and nothing else.
4. **What you studied**: tasks with the same name added together (trimmed, case ignored), most time first, six and *Show all*.
5. **Plants**: *42 plants grown*, a grid of every plant with its task on focus or hover; pressing one opens its garden and its card. Then *Pressed flowers*, *3 plants you replaced*, which opens the book.

Data: `state.log`, across all gardens. Time counts `focusedMinutes` of finished **and** early-ended sessions, because that studying happened. Plants count finished ones only. A session belongs to the day it started. No schema change.
Chart rules: a real table for screen readers (`<table class="visually-hidden">`); each bar is a button with *Wednesday 23 December, 2 h 5 min, 3 plants*; pressing it lists that day's sessions under the chart. Text never takes the bar's colour.
Empty: *Your finished sessions will add up here.*
Never: averages, "vs last week", goals, streaks, zeros.

## 9. The visual system

### 9.1 Colour
Taken from the paintings: washi, moss, pond, stone. Set on `#ui`, switched by `data-tone`.

| Token | Day | Night | For |
|---|---|---|---|
| `--surface` | `#fbfaf4` | `#17212b` | panels, buttons, bars (bars at 95 %) |
| `--wash` | `247 241 226` | `20 29 40` | the pale area behind the timer, the veil |
| `--well` | `#edf0e7` | `#222e3a` | segmented controls, shortcuts, empty tracks |
| `--tile` | `#f1efe2` | `#f1efe2` | behind plant pictures (they are painted for paper) |
| `--line` | `#d3d9cb` | `#35434f` | dividers, card outlines (decorative) |
| `--edge` | `#7b877d` | `#8595a0` | outlines of fields and buttons |
| `--ink` | `#1d2923` | `#eff3ee` | text |
| `--ink-2` | `#4b5850` | `#b6c2c4` | secondary text, on surfaces only |
| `--leaf` / `--on-leaf` | `#2e6143` / `#ffffff` | `#a6d3a3` / `#10211a` | main button, focus, growth, chosen |
| `--leaf-soft` | `#dce8d6` | `#2a4037` | chosen cards, current page |
| `--water` | `#1c5f73` | `#9ed2e2` | breaks on a plan line |
| `--break` / `--on-break` | `#1c5f73` / `#ffffff` | same | the break's corner, day and night |
| `--stone` | `#5c645e` | `#a9b3b5` | paused |
| `--danger` | `#9a3524` | `#f0a493` | delete account, field errors |

Measured contrast on `--surface`: `--ink` 14.4 (night 14.5), `--ink-2` 7.1 (8.9), `--ink-2` on `--well` 6.5 (7.6), `--on-leaf` on `--leaf` 7.2 (9.9), `--edge` 3.6 (5.3), `--stone` on the wash 5.4, `--danger` 6.9 (8.1), white on `--break` 7.2.

**Day or night** follows the garden's light, not the system setting: `applyUiLight` sets `data-tone="night"` when the light's luminance falls below 0.45 and `"day"` again above 0.55, so it cannot flicker. Colours cross-fade in 600 ms. `--ui-dim` and `--ui-dab` go.

**Text over the painting, without boxes.** Behind the timer the painting thins out into bare paper (at night into dark ink, in a break into blue). It is one static gradient, `.timer::before`, sized by the block itself, so longer text gets a larger area.
- desk, rail: `radial-gradient(ellipse 100% 100% at 0 100%, …)`, opacity .97 at 0, .93 at 52 %, .82 at 67 %, .48 at 81 %, .16 at 92 %, 0 at 100 %. It reaches about 190 px past the block to the right and 145 px above it (break: 280 and 175). *Built differently since devlog 314: a soft edge around the text, because the ellipse grew with a long name and hid the plant (docs/systems/ui.md › The timer block).*
- phone: `linear-gradient(to top, …)` across the width, .98 at 0, .95 at 70 %, .84 at 80 %, .4 at 90 %, 0 at 100 %; 226 px high settled, 292 px raised.
- **The rule that makes it readable over any painting:** opacity ≥ 0.80 under every letter below 24 px, ≥ 0.70 under the digits, and all text there is `--ink` (white in a break), never `--ink-2`. Then the worst case is 8.4 : 1 by day over black, 8.4 : 1 at night over white paper, and
  4.65 : 1 for white on blue over white paper. The mocks meet it in all states (computed from the gradient at each text box). A unit test should hold it.
- No `backdrop-filter`, no text shadow, no animated gradient.

### 9.2 Type
**Zen Antique** for digits, titles and state words, **Zen Kaku Gothic New** (500, 700) for small text: the owner's pick (ADR 0442). Where the table says otherwise: everything in Zen Antique is 400, small text 500, and 600 is 700; no letter-spacing. Do not name a face in component CSS.
```css
--font-text      /* labels, body, buttons */
--font-display   /* titles, totals, "Done" */
--font-digits    /* the timer; may equal either */
```
What the face must have: tabular figures (or digits of one width), the macrons ā ē ī ō ū in Latin-ext for native names, weights around 400/500/600, an open licence that allows self-hosting, woff2 files from an `@fontsource` package.
Budget: the first view's files together no larger than today's 76 kB. The build preloads them (ADR 0231) and fails if one is missing.

| Token | desk | phone | rail | Weight | Line height | For |
|---|---|---|---|---|---|---|
| `--t-digits` | `clamp(80px, 6.1vw, 104px)` (88 at 1440) | 64 | 56 | 500 | 1 | the timer |
| `--t-word` | 0.72 × digits | 46 | 40 | 500 | 1 | *Done* |
| `--t-total` | 30 | 28 | 28 | 500 | 1.2 | *1 h 40 min*, *75 min* |
| `--t-title` | 20 | 22 | 20 | 600 | 28 px | panel and page titles; 24 for *Study Sprout* and a due task |
| `--t-state` | 16 | 16 | 15 | 600, task 400 | 22 px | *Focus* and the task |
| `--t-body` | 15 | 15 (fields 16) | 15 | 400, buttons 500 | 22 px | text, buttons, fields |
| `--t-label` | 14 | 14 | 14 | 600 | 20 px | section labels, navigation on desk (500) |
| `--t-small` | 13.5 | 13.5 | 13.5 | 400 | 18 px | secondary text |
| `--t-micro` | 12.5 | 12.5 (navigation 11.5) | 11.5 | 400–500 | 16 px | chart times, native names, blocks in the week |

Fields are 16 px on phones so iOS does not zoom in. Digits: letter-spacing −0.03em, `font-feature-settings: "tnum"`. No capitals for labels, no italics. All sizes in `rem` (16 px root), so browser zoom and text size work; at 200 % text the block wraps instead of clipping.

### 9.3 Space, corners, depth
- Spacing: 4, 8, 12, 16, 20, 24, 36. Panel padding 20. Window margin 16 (phone 16, rail 12); the timer 40 from the left and 36 from the bottom on desk, 20 and 36 on phone, 28 and 22 on rail, plus the safe areas.
- Corners: panels 17, bars 13, cards and fields 11–12, pictures 9, chart bars 4 on top. A control inside a bar is 2 less than the bar.
- Depth: one shadow, for things that float over the painting (bars, panels, sheets): `0 1px 2px rgb(29 41 35 / .10), 0 8px 24px rgb(29 41 35 / .13)`; night `0 1px 2px rgb(0 0 0 / .3), 0 10px 28px rgb(0 0 0 / .34)`. Cards inside a panel have an outline and no shadow.
- Layers: canvas 0, veil 1, timer 2, bars 3, panel 4, phone navigation 5, sheet 6, tip 7, dialogs and menus in the top layer.

### 9.4 Icons
One set: 24-unit grid, 1.75 stroke, round ends, no fill, `currentColor`, drawn at 20 px (22 beside the state word, stroke 2). Needed: garden, progress, calendar, sound, sound off, more, sprout, drop, pause, play, check, plus, minus, close, back, forward, chevron down, floating window, book, save, bulb, bell, lock, person. Keep the names in `ICONS`. Icon-only buttons
have an accessible name and, with a mouse, a tooltip after 500 ms.

### 9.5 Motion
| Token | Value | For |
|---|---|---|
| `--m-fast` | 120 ms ease-out | hover, press |
| `--m-panel` | 200 ms ease-out | panels: opacity and 8 px; sheets and phone pages: slide from the bottom |
| `--m-fade` | 400 ms ease | controls fading |
| `--m-state` | 600 ms ease | veil, tone, the corner's colour |
| `--m-emphasis` | 1200 ms ease-in-out | plants stepping back |

Camera glides keep their own timing. Under reduced motion all of these are 0 and the camera cuts. The digits never animate.

## 10. Components
Every one has a studio entry. States for all: rest, hover (well colour or 4 % ink), focus (`outline: 2px solid var(--ink); outline-offset: 2px`, white in a break), pressed (6 % ink), disabled (50 %, `aria-disabled`).

| Component | Size | Notes |
|---|---|---|
| Main button | 44 high, 48 on phone; padding 22; corner 11 | `--leaf`; one per view; full width on phone |
| Button | 44 high; padding 16 | `--surface`, 1 px `--edge`. Danger: `--danger` text |
| Icon button | 44 × 44 | |
| Garden name | 48 high, 44 on phone and rail | bar style, chevron |
| Navigation, desk | 48 high, items 44 | current: `--leaf-soft`, `aria-current` |
| Navigation, phone | 52 + safe area; items 48 high, a quarter wide | current: `--leaf` and 600 |
| Navigation, rail | 72 wide + safe area; items 62 × 54 | |
| Session strip, phone | 52 high above the navigation, on the pages | digits 19, task, pause; pressing it returns to the garden. Blue in a break, `--well` when paused |
| Panel | 400 wide; calendar 720; start 760; sessions 380; gardens 360 | header 52 with title and close; body scrolls; optional fixed footer 68 |
| Sheet, phone | full width, corner 17 on top | sessions, plant card, spot |
| Field | 44 high; corner 11 | label above, error in place of the hint |
| Segmented control | 44 high | tabs or a radio group |
| Shortcut | 44 high, at least 46 wide | chosen: `--leaf-soft`, 1.5 px `--leaf` |
| Slider | 44 high target, 4 px track, 20 px thumb | native `input[type=range]` |
| Plan card | 68 high | |
| Plant card (choice) | 3 columns; picture 76 high (phone 84) | chosen, greyed, taken |
| List row | at least 46, 58 with two lines | |
| Tip | 280 wide at most, `--surface`, 13.5 px, close button 44 | beside its control, small pointer; one at a time |
| Message | bar style, top centre; 6 s | creatures, *The Greek coast is open.* |
| Toast (kit) | as in `accounts-ux.md` | new tokens; above the navigation on phone |

## 11. Outside the page
| | Focus | Break | Paused | Done | Due | Idle |
|---|---|---|---|---|---|---|
| **Title** | `24:13 · Study Sprout` | `Break 4:12 · Study Sprout` | `Paused · Study Sprout` | `Done · Study Sprout` until seen | `Time to study · Study Sprout` | `Study Sprout` |
| **Favicon** | green disc filling like a clock | blue disc, white drop | grey disc, two white bars | green disc, white sprout | green ring | green sprout |

The favicon's **shape** changes with the state, not only its colour, since 16 px is small and colours fail some people. Two-pixel white rim for dark tab bars.

**Floating timer** `[desk-widget]`: 280 × 150, asked for with `requestWindow({ width: 280, height: 150 })`. Left, 188 px: icon, word, digits at 52, plan line, on the state's colour. Right: the live plant on paper. In a break the left part is solid blue; when paused
all is grey. The task name is the window's accessible name and shows on hover in place of the state word. Buttons appear over the plant on hover or focus: *Pause* / *Resume*, *Skip break*, *Switch*, *Open garden*. When it is made smaller the plant goes first, then the plan line; the digits stay.
Done: *Your Japanese Iris has bloomed* and *Open garden*. No session: *No session running* and *Open garden*.

**Notifications** (same rules as today: only when the page is not in view):
| When | Title | Body |
|---|---|---|
| Break | *Your break has started.* | *Focus resumes at 14:40.* |
| Focus | *Back to focus.* | *Biology ch. 4, 35 min.* |
| Done | *Biology ch. 4 is done.* | *Your Japanese Iris has bloomed.* |
| Planned | *Time for Organic chemistry.* | *Open Study Sprout to start it.* |

They share one tag, so a newer one replaces the older.

## 12. Words
Plain and short. Say *session*, *plant*, *break*, *garden*. No exclamation marks, no dashes as pauses, no "seedling" or "gardener" in the interface (*growing plant*, *you*). Times follow the browser's locale (14:40 or 2:40 PM); minutes are *25 min*, hours *1 h 40 min*.

| Place | Copy |
|---|---|
| Navigation | *Garden* (phone) · *Progress* · *Calendar* · *Sound* (desk, rail) · *More* |
| Buttons | *Start studying* · *Start another* · *Plant another* · *Pause* · *Resume* · *End* · *End session* · *Keep studying* · *Skip break* · *Switch* · *Close* · *Back* · *Cancel* · *Open* · *Rename* · *Save* · *Remove* |
| Start | *New session* · *What are you studying?* · placeholder *Biology ch. 4* · *How long?* · *Breaks* · *Unbroken* / *No breaks* · *Pomodoro* / *35, break 5, 35* · *Choose a plant* · *Choose a spot* · *Begin 75 min* |
| Another garden | *Growing in the rocky waterfall* · *Go there* |
| More | *Floating timer* / *A small window that stays on top of your work* · *Notifications* / *On, for breaks and the end of a session* · *Off* · *Blocked in your browser's settings* · *Not asked yet* · *Pressed flowers* / *3 plants you replaced* · *Garden data* / *Save a copy, or bring one back* · *Tips* / *How things work here*; on phone first *Gardens* / *Japanese garden is open* · *Sound* / *Off* |
| Garden data | *Save a copy* / *A file you can keep or move to another browser.* · *Bring one back* / *It replaces the garden here.* · confirm *Replace this garden? It has 16 plants.* **Replace** · *Cancel* · *Your garden is back.* Error texts stay |
| Pressed flowers, empty | *Plants you replace are pressed and kept here.* |
| Calendar, empty | *Nothing on this day.* · *Nothing this week.* |
| Sessions, limit | *Three plants can grow at once. Finish one to plant another.* |
| Rename | *Up to 40 letters.* · *Renamed.* |
| Spoken: start | *Japanese Iris is planted. 75 minutes.* |
| Spoken: break, focus | *Your break has started. Focus resumes in 5 minutes.* (as built) · *Back to focus.* |
| Spoken: pause, end, done | *Paused.* · *Resumed.* · *Session ended.* · *Done. Your Japanese Iris has bloomed.* |

**Tips** (ids and rules stay; copy and anchors change):
| Id | Anchor | Copy |
|---|---|---|
| task | name field | *Your plant will carry this name.* |
| duration | slider | *Longer sessions can grow more kinds of plants.* |
| plan | plan cards | *Breaks start and end by themselves. Your plant is watered for you.* |
| placement | the bar | *Pick a circle. That is where your plant will grow.* |
| swap | first taken spot | *You can replant a blue square. The old plant is pressed and kept.* |
| notifications | Start | *We will ask once if we may tell you about breaks and the end.* |
| widget | floating timer button | *Keep the timer on top of your other windows.* |
| switch | *2 waiting* | *Switch any time. The other plant waits for you.* |
| pressed | *Pressed flowers* | *Plants you replaced are kept here.* |
| schedule | *Plan a session* | *Plan a time to study. It will wait for you in the garden.* |
| sound | Sound | *Garden sounds are off at first.* |
| name-garden | account | unchanged (`accounts-ux.md`) |

## 13. Contracts (land first, change only by agreement)
```ts
// src/ui/shell/layout.ts
export type LayoutMode = 'desk' | 'phone' | 'rail';
export function layoutModeFor(w: number, h: number): LayoutMode;             // pure
export interface Layout { mode(): LayoutMode; onChange(fn: (m: LayoutMode) => void): () => void; dispose(): void }
export function createLayout(root: HTMLElement): Layout;                     // sets #ui[data-layout]

// src/ui/shell/panels.ts
export interface PanelDef {
  id: string;                                   // 'progress' | 'calendar' | 'gardens' | 'sound' | 'more' | 'sessions' | 'start' | 'visit' …
  title: string;
  size: 'narrow' | 'wide' | 'start';            // 400 · 720 · 760
  side?: 'end' | 'garden' | 'timer';            // under the bar (default) · under the garden's name · above the timer
  phone?: 'page' | 'full' | 'sheet';            // page: the navigation stays · full: over it · sheet: from the bottom
  mount(body: HTMLElement, panel: Panel): void | (() => void);   // on first open, after the garden's first paint
  onOpen?(): void; onClose?(): void;
}
export interface PanelView { id: string; title: string; body: HTMLElement; footer?: HTMLElement; focus?(): HTMLElement | null; onBack?(): void }
export interface Panel {
  readonly id: string; readonly el: HTMLElement; readonly body: HTMLElement; readonly heading: HTMLElement;
  setTitle(t: string): void; setHidden(h: boolean): void; setFooter(el: HTMLElement | null): void;
  push(view: PanelView): void; pop(): boolean;  // a view stacked inside the panel, with Back
}
export interface PanelHost {
  add(def: PanelDef): Panel; get(id: string): Panel | null; remove(id: string): void;
  open(id: string, o?: { opener?: HTMLElement | null; view?: string }): void; close(o?: { restoreFocus?: boolean }): void; toggle(id: string, opener?: HTMLElement): void;
  current(): { id: string; views: string[] } | null;
  list(): { id: string; title: string; hidden: boolean; mounted: boolean }[];
  onChange(fn: () => void): () => void; ready(): Promise<void>; dispose(): void;
}

// src/ui/session/timer-view.ts   (pure; replaces the view logic of the pill and the timer panel)
export type TimerState = 'first' | 'idle' | 'waiting' | 'due' | 'focus' | 'break' | 'paused' | 'still' | 'ending' | 'done';
export interface TimerView {
  state: TimerState; icon: IconName | null; label: string; detail: string | null;
  digits: string | null; total: string | null;  // '24:13' · '1 h 40 min', 'Done', a due task's name
  segments: PlanSegment[] | null; note: string | null;
  actions: { id: TimerAction; label: string; icon?: IconName; iconOnly?: LayoutMode[]; primary?: boolean }[];
}
export function timerView(i: TimerInput): TimerView;

// src/ui/session/quiet.ts        (the fade; sets #ui[data-quiet="shown|faded"])
export interface Quiet { state(): 'shown' | 'faded'; wake(): void; hold(reason: string): () => void; onChange(fn: () => void): () => void; settle(): void; dispose(): void }

// src/ui/focus-frame.ts          (pure, §5.1)
export function focusFrame(stage: Size, mode: LayoutMode, timer: Rect, box: Rect, scale: number): Pick<FrameOptions, 'inset' | 'anchorX' | 'anchorY'>;

// src/plants/system.ts
setEmphasis(id: string | null): void;
```
**Panel rules.**
- One panel is open at a time; opening another replaces it. **Nesting is `push`**, never a second panel or dialog: the plan editor, its pickers, pressed flowers, garden data, tips, and Sound inside More on phones.
- Panels are `<section role="dialog" aria-modal="false" aria-labelledby>`, not `<dialog>`. They lie over the garden and never resize or inset the canvas. On desk and rail the garden stays usable beside them. On phones a page covers it: the garden and its controls are `inert`, and `renderer.setVisible(false)` stops the drawing.
- `openDialog` stays for the account dialogs. It closes other **dialogs** only, never a panel; focus returns to the opener inside the panel.
- **Esc**, first match: menu, dialog, tip, a pushed view, the panel, the plant card, placement (one step back), the end question, a visit.
- Focus goes to the heading on open and to the opener on close. Tab is not trapped on desk; the panel follows its opener in the tab order.
- A panel mounts on first open and is kept. Nothing in it paints before that. Exception: the start panel's previews are still painted ahead (ADR 0222) and Gardens' pre-paint starts on an idle moment after the garden's first paint, with today's skip rules (ADR 0339).
- During focus a panel holds the controls. It never opens by itself.

**Hooks for tests and for the account chunk** (keep stable): `[data-ui="timer"][data-state]`, `[data-act="pause|resume|end|skip|start|…"]`, `[data-ui="nav"] [data-panel]`, `[data-ui="garden-name"]`, `section[data-panel-id]`, `[data-slot-id]`, every `data-ui` and `data-dialog` in `accounts-ux.md` §12.
`AccountHost` gets `panels: PanelHost` and `topEnd: HTMLElement` (where its button goes) and loses `dock`. `UIDeps` does not change. `UI` loses `dock`, `scroll`, `wayfinding` and `plantView`, and gains `panels`, `layout` and `quiet`.
Debug API: `sprout.ui.panels()`, `openPanel(id)`, `closePanel()`, `panelReady()`, `quiet(state?)`, `layout()`; `state().panel` keeps its name and values for the timer, plus `'done'`.

## 14. Build plan
Automatic break watering is done (ADR 0441). Nobody edits `src/{paint,scene,ambience,fauna,render}` or `docs/ROADMAP.md`.
Every task: only its own files; phone, rail and desk; day and night; a studio entry; its tests and its rows in `docs/TESTING.md`; heavy commands through the shared queue. `docs/TESTING.md`, `docs/adr/README.md` and `docs/devlog/README.md` are shared: add rows, rebase, keep both sides.

```
R0 seams ─┐
R1 tokens ┼─> R3 the switch ─> R4 timer · R5 start · R6 progress · R7 calendar · R8 gardens, sound, more
R2 shell ─┘                     R9 garden surface · R10 background surfaces · R11 accounts ─> R13 clean up ─> R14 acceptance
              the owner's pick ─> R12 typeface (any time after R1)
```

| Task | Owns | Needs | Done when |
|---|---|---|---|
| **R0 Seams.** Pull behaviour out of views; no visual change | new `src/ui/session/{timer-view,quiet,announce,begin}.ts` + tests; `timer-panel.ts`, `pill.ts`, `session-view.ts`; the begin, permission and prefill code of `index.ts` | – | all suites pass unchanged; `timerView` has a test per state and per count of sessions; `quiet` tests cover §7's table with a fake clock |
| **R1 Tokens.** Tokens, base controls, icons; split `ui.css` by feature | `src/ui/theme/{tokens,base,controls}.css`; `ui.css` → `timer.css`, `start.css`, `placement.css`, `tips.css`, `plant-card.css`, `gardens.css`, `more.css` (moved, unchanged); `icons.ts`; `ambient-light.ts`; `ink.test.ts`; `theme.studio.ts` | – | a test computes every pair in §9.1; a studio page shows every control in every state, both tones; nothing on the page has changed yet |
| **R2 Shell parts**, not wired | `src/ui/shell/{layout,panels,nav,garden-name}.ts`, `shell.css`, tests, `shell/shell.studio.ts` (new) | names from R1 | layout table tested at the sizes in §2; panel tests: replace, push and pop, Esc order, focus return, a dialog opened from a panel leaves it open, mount once |
| **R3 The switch.** Full window; old interiors move into panels | `index.ts`, `types.ts`, `context.ts`, `stage.ts`, `src/style.css`, `index.html`, `near-view.ts`, `src/dev/ui-debug.ts`, `tests/e2e/{fixtures,ui-helpers}.ts`, `scripts/perf/ui.ts`, `account/room.ts`, the host seam of `garden-data.ts`, `tools.ts`. **Deletes** `dock*`, `dock-guide*`, `wayfinding*`, `backdrop*`, `smooth-scroll*`, `scroll-math*` (first move `keyDirection` to `dom.ts`), `scrollbar.ts`, `stage-edge*`, `plant-section.ts`, their studio files and the specs wayfinding, backdrops, tips-scroll, offscreen, deferred-dock; `ui-shell.spec.ts` → `shell.spec.ts` | R0–R2 | the page does not scroll in any mode; the canvas is not resized by panels, fading or a phone's address bar; every feature in §3.2 can be reached; `plantSession` works; the perf script runs and is no worse than devlog 264; contrast read from pixels, "Begin stays short" and "a session counts while nothing is drawn" live on in `shell.spec.ts`. **One person, merged at once** |
| **R4 Timer block** | `src/ui/session/{timer,sessions}.ts`, `timer.css`, `plan-line.ts`, `schedule-card.ts`; deletes `pill.ts`, `timer-panel.ts`, `session-list.ts`; specs ui-session, parallel-sessions, session-rules, core-loop, marks | R3 | every state of §6.1 and §6.3–6.7; fade and settle of §7, with an e2e that taps where *Pause* will be and proves it is not pressed; faded buttons are reachable by Tab and in the accessibility tree; the wash rule of §9.1 is a test |
| **R5 Start and spot** | `planting-sheet.ts`, `duration.ts`, `previews.ts`, `placement.ts`, `start.css`, `placement.css`; specs ui-start-flow, planting-previews, lotus; `prefill.test.ts`, `planting-sheet.test.ts` | R3 | the footer button is inside the window at 1440×900, 1280×720, 844×390 and 390×844 (e2e); five presses to begin, without scrolling when a plant of the first group is chosen; locks, taken plants, swap and prefill work; on a phone every free spot can be reached with one finger; Begin's click stays under 100 ms |
| **R6 Progress** | new `src/ui/progress/{model,index}.ts`, `progress.css`, tests, studio; `herbarium.ts`; new `progress.spec.ts` | R3 | totals tested against `fill-history` over a daylight-saving day, a month's end and three gardens; checked at `E2E_CLOCK` 17:00, 00:30 and 23:50; the table and bar names are right; no zeros, no comparisons |
| **R7 Calendar** | `calendar*.ts`, `calendar.css`, `calendar-art.ts`, `pickers.ts`, `schedule-sheet.ts`, `calendar.studio.ts`; `calendar.spec.ts` | R3 | the editor is a pushed view and Back returns to the same day; phone list and month; keyboard; the now line never crosses text; all 25 cases kept or replaced one for one |
| **R8 Gardens, Sound, More** | `gardens-section.ts`, `opening.ts`, `sound-mixer.ts`, `sound-mixer.css`, the interiors of `garden-data.ts`, `hints.ts`, new `more.ts` and `notifications-row.ts`, `gardens.css`, `more.css`; specs gardens, opening-garden, prepaint, sceneries, garden-import, sound-mixer, ui-menu | R3 | §6.10; the notification row is right for all four permission states; import and export unchanged |
| **R9 Garden surface** | `stage-camera.ts`, new `focus-frame.ts`, `plant-card.ts`, `plant-labels.ts`, `quiet-line.ts`, `tips.ts`, `tip-place.ts`, `format.ts`, `src/core/tips.ts` (copy, anchors), `tips.css`, `plant-card.css`; `setEmphasis` in `src/plants/system.ts`; specs camera, plant-card-phone, tips-dismiss, rename, plants, polish, tools-visibility | R3 | `focusFrame` tested for a violet and a weeping cherry in each mode: never within 24 px of the timer, centred within 6 % of the free area; view out in a break and back, unless the person moved it; plain wheel zooms, `touch-action: none`; a tip or a creature message during focus is clear of the timer and the plant and does not bring the controls back; the frame time with emphasis is no worse |
| **R10 Background surfaces** | `src/widget/**`; `widget.spec.ts` | R1; the look of R4 | §11; six favicons told apart in greyscale at 16 px on light and dark tabs; the floating timer at 280×150, 240×100 and 400×300 |
| **R11 Accounts** | `src/ui/{kit,account,friends,visit}/**` (but `account/room.ts`); specs accounts-* | R3 | flows and words of `accounts-ux.md` unchanged; the class names the visit code hides by are replaced by `data-` hooks; the default build has none of it |
| **R12 Typeface** | `fonts.css`, `package.json` and lock file, `src/build/font-preload.ts` + test, the `--font-*` and `--t-*` values; specs fonts, font-preload | R1 and the owner's pick | one place names the face; budget of §9.2; ō and ū render in it; the digits do not shift as they count; sizes looked at again in every mode |
| **R13 Clean up and docs** | `hover.css`, `paper.ts`, `page-paper.ts`, `brush-path.ts`, what is left of `ui.css` and old tokens; `SPEC.md`, `ART_DIRECTION.md` (UI style), `ARCHITECTURE.md` (page, panels), `systems/{ui,widget,camera,calendar}.md`, `README.md` pictures; specs overlays, v2-acceptance | R4–R11 | no old class or token is left; the CSS is smaller than before; the docs describe what is built |
| **R14 Acceptance** | `tests/e2e/revamp.spec.ts`, its devlog | all | below |

**Acceptance (R14)**
1. Every state in §6 shot in its modes, day and night, in all four gardens, and compared with the pictures here.
2. The glance test: focus, break and paused at 180 px wide, day and night, told apart by someone who has not seen the design.
3. Contrast from pixels for all text over the painting in four lights and four gardens.
4. Keyboard only, and VoiceOver: start, pause, a break, end, plan, switch gardens.
5. 200 % text, reduced motion, forced colours, safe areas, an on-screen keyboard over the name field.
6. A real phone: address bar, rotation during a session, one-handed reach.
7. The perf script against devlog 264; frame time in focus, in a break and paused.
8. The full e2e suite once, and the accounts suite once.

**Risks**: the night edge depends on another session (§2.2). R3 is large and blocks everyone: keep the old interiors ugly but working, and merge it the day it passes. Class names used across the lazy account chunk break silently: run its suite in R3 and R11. Emphasis and two camera moves per break cost drawing time: measure in R9, and if a phone drops frames, cut the break's glide to a fade.
