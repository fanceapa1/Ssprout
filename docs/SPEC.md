# Study Sprout — Product Specification

Study Sprout is a browser study timer wrapped in a living Japanese watercolour garden.
There are four gardens to grow, a Japanese garden, a rocky waterfall, a Ksar oasis and the Greek coast (§1a). Each starts serene but sparse. Every completed study session blooms a new plant.
Over many sessions the garden fills, and wildlife slowly moves in.

**Guiding principle: subtlety.** Nothing shouts. No confetti, no badges, no streak guilt.
Rewards are quiet and beautiful, like a real garden changing over time.

> **Status notes.** Where the implementation differs from or does not yet meet a rule, the rule
> carries a *Status* note (audited 2026-10-23, after v2 and the Q tasks; the sceneries §1a, §3, §8
> and §9 again on 2026-11-03, when the waterfall was released). `docs/TESTING.md` maps every rule here to the tests
> that cover it.

Reference mood: hand-painted Japanese watercolour / sumi-e on warm washi paper — soft
sage greens, grey-blue water, warm grey stones, muted pinks/violets/whites for flowers,
a small wooden pavilion, stepping stones leading to a pond. (Owner's reference image lives
outside the repo at `/Users/tudor/Downloads/image (1).png`; do not copy it, use it for mood.)

---

## 1. The garden (initial state)

This is the Japanese garden, where every new garden starts. The other gardens are in §1a.

- One fixed scene (not scrolling): sky wash, distant hills, two groups of thin-trunked trees
  (left, right), a wooden pavilion/engawa corner at the right, grassy banks, a central pond
  with boulders around it, a stepping-stone path from the bottom-centre to the pond.
- Barren but serene: a few grass tufts, a couple of shrubs. No flowers.
- Scene composition is responsive: landscape shows the full scene; portrait crops around
  the pond (focus point) without distorting. The garden is framed by the page's stage (§12),
  not the window.
  *Status:* cover scaling (`src/render/viewport.ts`) shows the whole 1600 × 1000 world only at
  16:10; other landscape aspects crop a little top/bottom or at the sides. Tall phones show at
  least 600 world units of width with paper above and below (ADR 0123). The sky above the hills
  is painted per daylight phase (§5). Plants are drawn 1.25× their v1 size in the garden (§3).

## 1a. Gardens (sceneries; phase 10 and 12, ADRs 0240–0248, 0250, 0282, 0283)
There is more than one place to grow a garden. Each is a whole painted scene, in the same
watercolour language:
- **The Japanese garden** (§1): the pond, the pavilion's engawa, stepping stones.
- **The rocky waterfall**: falls dropping one sheet from a notch in a cliff into a plunge pool,
  mossy ledges either side, crown woods along the cliff top, a stream winding down toward the
  viewer, a trail of stepping stones, open sky to the right where the sun sets and rises.
- **The Ksar oasis**: a tended palm grove in the Draa valley, a mud-brick ksar on a red bluff,
  palm terraces stepping down to a stone basin fed by a seguia, and the oued bending past
  (phase 13, released in O8, devlog 140; docs/systems/scenery.md › Oasis).
- **The Greek coast**: dry-stone terraces under an old olive, stepping down to a turquoise cove
  below a ruined temple, a white village and its chapel on the far hill (phase 15, released in
  devlog 265; docs/systems/scenery.md › Coast).

Rules:
- **A new user starts in the Japanese garden.** A garden saved before there were sceneries is the
  Japanese garden. The garden on view is saved, so a returning user comes back to it.
- **Switching** is from the dock's **Gardens** section (§12): a card per garden, with its name, a
  line about it and a small painting of the whole garden; the one on view is marked. Choosing a card
  shows that garden without a reload: the old picture fades into the new one (0.9 s; a cut under
  reduced motion), at the overview. Cards work with the keyboard and stack on phones.
- **Each garden keeps its own planting**: its plants, its spots, its seedlings and its wildlife
  progress. A plant never moves between gardens. Pressed flowers go into one shared herbarium; once
  it holds specimens from two gardens, each names its garden.
- **The timeline is shared**: sessions, the calendar, history, stats, tips and settings. A session
  keeps growing in its own garden while another is on view, and the pill offers the way back
  ("Growing in the rocky waterfall"). Starting or switching to a session from another garden
  brings its garden into view first. The weather follows the active session in any garden.
- **Each garden has its own flora, fauna, light and sound**:
  - *Flora*: species are offered where they really grow (ADR 0250). The Japanese garden offers its
    25 cultivated species (§3). The waterfall, a cool mountain gorge in Japan, offers 17: twelve of
    its own (iwatabako, daimonjisō, iwakagami, wasabi, kurinsō, baikamo, mizubashō, hototogisu,
    yamabuki, taniutsugi, katsura, tochinoki) and five it shares with the garden by biology
    (maidenhair fern, Japanese maple, violet, wild strawberry, silver grass). The oasis offers its
    own and the olive. The coast offers 21: fifteen of its own (Aleppo pine, cypress, cyclamen,
    ice plant, lavender, Jerusalem sage, pink rock rose, rock samphire, sea daffodil, sea holly,
    sea lavender, tree spurge, Posidonia, Cystoseira, peacock's tail) and six it shares with the
    oasis (caper, grapevine, oleander, olive, pomegranate, southern maidenhair), with Greek names
    and notes of their own there.
  - *Fauna*: each garden has its own unlock table (§4). At the waterfall: a brown dipper on the
    wet rocks, a damselfly, iwana and yamame char in the pool, sawagani crabs, a kajika frog,
    house martins on the cliff, Genji fireflies at night, a rare crested kingfisher, and the shared
    striders, dragonfly, swallowtails, bees, wagtail and heron in their gorge forms. At the coast:
    an island cat from the first visit, then a gull, a cicada, a green lizard, butterflies, a rock
    crab, bees, swallows, a blue rock thrush, goats, a tortoise, damselfish, a scops owl, and the
    rare octopus, heron and dolphins. *Status:* the hoopoe and the gecko in its table are not
    drawn yet, so they never come.
  - *Light*: the four daylight phases (§5) are painted for each garden's own skyline.
  - *Sound*: each garden plays its own soundscape (§8): the pond's water at the Japanese garden,
    the roar and spray of the falls, splashes, the dipper and the kajika at the waterfall, the sea
    on the pebbles and cicadas at the coast.
  - *Motion*: the waterfall's falls move (pale surges and threads falling, churning foam, faint
    spray), drawn over the still painting; under reduced motion they stay still.
- The waterfall has 49 spots: water in the pool, its rim and the stream's banks, the grassy banks,
  beside the trail, the cliff's foot and crown, and the ledges.

*Status:* done (phases 10 and 12; offered to everyone since S17, devlog 95). Thumbnails show
each garden's whole overview at a fixed framing; a garden not yet seen here is painted small in
idle time (S5b, devlog 100). Shadows and rim light follow each garden's own sun side (S10b), and
the waterfall's rock forms were reworked (S6b). A first visit to
a garden paints it for a few seconds; later switches take it from the paint cache (devlog 95).
The coast is not painted ahead: its card is a shipped picture and it paints when first opened
(ADR 0399). On a tall phone its opening view holds the temple, the cove and the terraces' left
ends; the village and the olive are off to the sides until you zoom in and pan.

## 2. Study sessions — "every task is a plant"

The focus is the plant itself: **each study session is one plant**, chosen up front, that
grows live from seed to full bloom while you study. (Revised 2026-10-21, see ADR 0003.)

### Planting a session (start flow)
1. **Name the task** — free text, ≤ 40 chars (e.g. "Biology ch. 4"); placeholder suggestion;
   empty → "Study session". The name stays attached to the plant and can be renamed later
   from its card or beside the active session name in **Study**: **Rename**, edit the study
   session name, then **Save** (or **Cancel**).
   Growing, waiting and completed garden plants can be renamed; the study history follows
   the new name. Names keep the same 40-character limit and blank-name default. Changes persist.
   Under the empty field stand the last three different names studied or planned; one press fills the
   field, so the same subject keeps its spelling (ADR 0450).
2. **Choose the time** — total session length, slider 10–180 min in 5-min steps, minus and plus
   five minutes beside the number, chips 25/50/90, remembers last value. The total decides the tier (see §3).
3. **Choose a study plan** — 2–4 recommended plans for that total, breaks *inside* the total.
   Always includes "Unbroken" (no breaks). Examples (breaks in brackets): 60 → "Pomodoro"
   (30 · (5) · 25), "Long focus" (25 · (10) · 25); 90 → "Pomodoro" (30·(5)·25·(5)·25), "Long focus"
   (40 · (10) · 40), "Deep work" (50 · (15) · 25); 150 → "Two deep blocks" (65 · (20) · 65).
   The exact catalogue lives in `docs/systems/core.md` (plans table). Generated by pure `recommendPlans(totalMinutes)`;
   every plan sums exactly to the total and always ends with a focus block. Sessions < 30 min
   only offer "Unbroken". The plan is shown as a small segmented brush line.
   From 50 min on "Pomodoro" is chosen at first, below that "Unbroken"; a plan the person pressed stays
   chosen wherever it is offered, until the page is reloaded (ADR 0450).
4. **Choose the plant** — browse every species whose tier ≤ the tier earned by the total.
   They stand in groups by the time they need, the earned tier first. Higher-tier species are visible but locked; pressing one says
   "Weeping Cherry needs 90 min or more." and offers that time. Cards: painted preview, name, native name. The chosen plant's poetic line and habitat stand beside the button.
5. **Choose its spot** — placement mode (see §3 Placement). Choosing an occupied spot = swap.
6. **Begin.** First start asks (gently) for notification permission. The note about it comes once a time is chosen, not
   before; a browser without notifications says instead "Keep this page open to see when it ends." (ADR 0455).

### During the session
| Rule | Behaviour |
|---|---|
| Growth | A seedling appears at the chosen spot and **grows live** in the garden and in the widget: growth = focused time ÷ total focus time (0 = seed, 1 = full bloom). Breaks don't grow it. |
| Focus blocks | Timer shows remaining time of the current block and, beside the name, the clock time the whole session ends ("until 21:01"; it moves while paused, and a break says instead when focus resumes); plan segments show where you are. |
| Breaks | Breaks run by themselves and ask for nothing. At each break: soft notification "Your break has started." / "Focus resumes at HH:MM." Three seconds in, the plant is **watered on its own**, once per break → watering animation (can tilts, water arcs in droplets, soil darkens, leaves lift) in the garden, in Your plant and in the floating widget. It waits while paused; a break skipped before it, or passed while away, is let go. It never affects growth. *Status:* done (ADR 0441; tap-to-water is gone). "Skip break" is available (removes the rest of that break; the session ends that much sooner, tier unchanged). Next focus block starts automatically with a soft notification. |
| Pause | Unlimited, paused time doesn't count (focus or break). After 30 min paused, a soft "Still with us?" prompt offering Resume / End session. |
| Cancel | Light confirmation ("End this session? Your 38 min still count. The <plant> won't bloom this time."): first what is kept, then what is not; before the first minute only the second. The seedling gently withers and fades. A plant it was replacing returns. No penalty, counted in stats only. |
| Complete | When the plan finishes: the plant reaches full bloom, notification, the bell if it is on, the bowl if sounds are on, a quiet line "Your Japanese Iris for “Biology ch. 4” has bloomed." The timer says *Done* until it is closed; it adds when the session ended if nobody was looking ("Ended yesterday at 21:54.") and what today adds up to once there is more than this session ("1 h 40 min today.", ADR 0455). It becomes a permanent plant carrying its task name, minutes and date (shown on hover/tap). If it replaced a plant, the old one is pressed into the herbarium. |
| Persistence | Timestamp-based and saved. Reload/close and return → continues correctly (or completes if the plan ended while away). |
| Focus watering | During focus the plant is watered on its own **every 4–10 minutes of focus time** (random, but the same for a session wherever it is opened): the painted watering can visits it in the garden, in Your plant and in the floating widget. Nothing to tap, no notification, no tip, no sound spike. Never while paused or in a break (a break has its own watering) and not in the last minute of focus. After time away, missed waterings make one quiet watering, not a burst. *Status:* done (ADR 0153); a soft pour plays when the sound is on (ADR 0182). |

### Parallel sessions (v2, ADR 0005; ADRs 0150–0157)
Up to **three** sessions can be in progress — say, an essay, a problem set and some reading — each
with its own plant growing in its own spot. **Exactly one is active**: the timer, the garden's
weather, Your plant, the widget, the tab title and notifications follow it.

| Rule | Behaviour |
|---|---|
| Start another | While a session runs, "Another subject" (in the Study section) opens the same start flow. On Begin the new session becomes active and the one that was active waits, paused. |
| Switch | Each session in progress is listed under the controls: a tiny live painting of its plant, the task, its progress and time left, and **Switch**. Switching pauses the active session and resumes the chosen one. The floating widget can switch too (next session in turn). |
| Paused time | Never counts, whether the pause came from switching or from Pause. A waiting session's plant holds its growth. |
| Own state | Each session keeps its plant, spot, plan position, break and watering state and paused-at time. |
| Limit | At three, "Another subject" / "Start studying" say gently: "Three seedlings are growing — as many as can grow at once. Switch to one of them, or let one bloom first." — and offer the rows' Switch. No guilt copy. |
| Spots | The spots of sessions in progress are taken: another session cannot be planted there, not even as a swap. |
| End one | Ending a session (End, or "Still with us?" → End session) ends only that one; the others are untouched. |
| Bloom | Completing a session blooms it; the others stay paused and **nothing resumes on its own**. The Study section then says who is waiting and offers **Resume** on each, the one left last as a small seal (ADR 0152). |
| In the garden | Every seedling in progress grows in its spot at its own growth; the waiting ones stand calm (no session breeze, a gentler sway). |
| On the garden | The timer pill shows the active session and a quiet "+2" when others are in progress (it leads down to them). |
| "Still with us?" | Only for the active session, when the gardener paused it. Sessions left by switching wait without asking. |
| Reload | Every session continues: only the active one ran while away; the waiting ones stayed paused. |
| History | Every completed and cancelled session is kept in a session log (times, focused minutes, plan, plant, task) for the calendar (ADR 0151). |

*Status:* done (phase 7). The camera glides to the active plant on start and on switch (§12a).

### Active-session ambience (subtle!)
While a session runs, the garden visibly "works with you":
- Weather variant chosen per session: **sun** (most common: soft diagonal light falling across
  the garden — lifted out of a thin warm glaze, never painted over the sky — warmer light, warm
  glints on the water and on sunlit leaves), **soft rain** (fine slanted strokes, ripple rings on the
  pond, slightly cooler/greyer palette), **mist** (low drifting haze).
- Photosynthesis: faint light motes rising slowly from existing plants; plants sway a touch more.
- Paused session: ambience fades to stillness (a held breath), not off abruptly.
- All of this is low-contrast and slow. It must never compete with the plants.

*Status:* the sun is a warm glaze with diagonal bands of light lifted out of it, taking turns as
under drifting cloud (ADR 0193); the earlier pale shafts are gone.

## 3. Rewards

Tier by **total session length** (chosen at start; gates which species can be planted):

| Tier | Goal minutes | Character | Examples |
|---|---|---|---|
| 1 | 10–24 | Small wildflowers, ground plants | violets, clover, forget-me-nots, wild strawberry, moss with tiny flowers |
| 2 | 25–49 | Classic perennials | Japanese iris, anemone, bellflower (balloon flower), dianthus, cosmos, spider lily |
| 3 | 50–89 | Flowering shrubs, showy flowers | peony, hydrangea, azalea, camellia, chrysanthemum, lotus (water) |
| 4 | 90–180 | Spectacular centrepieces | weeping cherry, Japanese maple, wisteria (on a trellis), pine bonsai-like, ginkgo |

*Status:* the Japanese garden's species (`src/plants/species/`, 25): tier 1 violet, white clover,
forget-me-not, wild strawberry, dandelion, maidenhair fern · tier 2 Japanese iris, anemone, balloon
flower, cosmos, red spider lily, silver grass, water lily · tier 3 tree peony, hydrangea, azalea,
camellia, chrysanthemum, lotus · tier 4 weeping cherry, Japanese maple, wisteria, black pine, ginkgo,
plum blossom. Not yet: moss and dianthus. The waterfall adds twelve of its own (§1a).  Every species has a compatible slot in each garden that
offers it (`src/scenery/flora.test.ts`; which garden offers which species: ADR 0250); the lotus (size class `large`) fits the two large open-water slots
`water-1` and `water-3`.

- The plant is chosen at session start from all species with tier ≤ earned tier (§2 step 4).
  There is no end-of-session picker.

### Placement
- The scene has ~50–60 predefined **slots** (not free placement), each with a habitat:
  `water` (on the pond: lotus, water lily), `shore` (pond edge: iris, reeds),
  `meadow` (grassy banks), `path` (beside stepping stones), `back` (far bank, for tall/trees),
  `rock` (crevices next to boulders, small plants).
- Each species lists allowed habitats. Only compatible slots are shown, as softly glowing seed
  markers. Each slot also has a max size class so trees only go where they fit.
- Where one habitat covers very different places (the coast's walls, headland ledge and rocks in
  the sea; its beach sand), a slot also has a **site**, and only species that grow there take it:
  no woodland or garden plant on a rock in the sea or on the beach (ADR 0383).
- A species whose every compatible slot holds the seedling of another session in progress has
  nowhere to go just now: the start panel shows it greyed, says "All its spots are taken by growing
  plants." when pressed, and it cannot be chosen (ADR 0205; mostly the lotus, which fits two slots).
- Occupied compatible slots can be chosen too → **swap**: while the session runs the old plant
  steps aside (fades out); on completion it is saved to the **Pressed Flowers** collection
  (a small herbarium book view); on cancel it returns.
- Choosing a higher-tier plant for an occupied slot is how "upgrades" happen.
- Growth is live during the session (see §2); finished plants sway gently.
- Plants in the garden are **1.25× their v1 size** (ADR 0148), painted at that size; slots are
  spaced so neighbours still read and nothing stands on the stepping stones or hides the engawa.
  The widget and the planting-sheet previews keep their own framing. Each plant casts a shadow
  away from the sun and catches a rim of light at sunrise and sunset (§5).
- Hover a finished plant → tiny ink label: task name · minutes · date (the day the session
  started). Click or tap any plant → its card (§12a); on touch a tap opens the card, not the label.

## 4. Wildlife (gradual, subtle)

Wildlife is unlocked by garden progress, introduced one at a time, rare at first. Animals behave
like real animals: koi drift and turn slowly, bees visit flowers that attract pollinators, birds
land on rocks then leave, dragonflies hover over water. Never more than a handful visible at once.
Unlock table of the Japanese garden (tune in `src/scenery/japanese-garden/fauna.ts`; each garden has
its own, the waterfall's in `src/scenery/waterfall/fauna.ts`, ADR 0248):

| Unlocks at | Creature |
|---|---|
| always | water striders / tiny ripples, drifting leaf |
| 2 plants | dragonfly (occasional, near water) |
| 3 plants | first koi |
| 4 pollinator flowers | butterflies (cabbage white, swallowtail) |
| 6 pollinator flowers | bees visiting flowers |
| 7 plants | second koi |
| 8 plants | small birds (wagtail/sparrow) landing on rocks & path |
| any water plant + 10 plants | frog on a lily pad |
| 14 plants | swallows crossing the sky occasionally |
| 20 plants | grey heron, rare visit at the pond edge |
| 25 plants | third koi, more frequent birds |

When a new creature first appears, a single quiet line may appear ("A koi has found your pond.").
It is announced when it is first actually in view, not when it unlocks (ADR 0120); water striders
are never announced.

## 5. Time of day (daylight phases, ADR 0005)
The garden follows the system clock in **four painted phases — sunrise, midday, sunset, night** —
placed on **today's real sun** at a rough location guessed from the time zone (no permission
prompt, no network; a table of common zones, else the UTC offset's longitude). Each change is a
**40-minute blend** centred on its boundary:

| Boundary | Change |
|---|---|
| civil dawn (sun 6° below the horizon) | night → sunrise |
| sunrise + 60 min | sunrise → midday |
| sunset − 60 min | midday → sunset |
| civil dusk | sunset → night |

Short winter days keep midday around noon; white nights blend sunset into sunrise at solar
midnight; polar day stays midday, polar night stays night (with civil twilight: sunrise then
sunset around noon).

Each phase is painted (sky, light, shadows), not a filter:
- **Sunrise**: cool violet-blue overhead into a peach and apricot glow behind the hills on the
  right, rose-lit cloud banks, the hills cool and blue; the sun rises over the right-hand hills;
  mist lying on the pond and the far bank, lifting as the sun climbs; long soft shadows to the
  left; light on the right side of the crowns; dew glints on the near grass.
- **Midday**: a wet-in-wet graded cerulean with soft whites lifted out of it (drifts, never cartoon
  cloud shapes, ADR 0184); the painting at its most
  saturated and crisp; short shadow pools under boulders, trees and plants; sparkle on the water.
- **Sunset**: rose-violet into crimson into an amber-gold glow on the left where the sun sinks
  behind the hills; crimson and gold cloud banks; warm rim light on crowns, boulders and plants;
  long violet shadows to the right; the pond reflecting the warm sky; the lantern and the shoji
  begin to glow.
- **Night**: a deep, granulating indigo (readable, never black or muddy), a painted moon showing
  its real phase arcing through the gap between the trees, a few faint stars, moonlight broken on
  the water, the lantern and a warm window glow; colours fade before they darken; plants remain
  readable. The night wash stops short of the page with a watercolour edge, so the margins stay
  paper and never turn into a grey haze (ADR 0184).

Diurnal creatures rest while it is night (§4). Plants remain readable at all times. No seasons.

## 5a. Colour
Colours are richer than v1 (ADR 0144): greens, water, stones and flowers carry about 1.4× the
chroma, balanced by each phase's light so the painting stays coherent — still transparent
watercolour, never neon.

## 6. Timer visibility & notifications
- **In the page** (§12): the session controls live in the dock's Study section below the garden;
  on the garden a small **timer pill** shows the current block's time left with pause/resume and
  a way down to the controls (idle: a small "Start studying"). The tab title and favicon below
  keep the time when the page is elsewhere.
- **Floating timer** (Chrome/Edge): a small Document Picture-in-Picture window that stays on top of
  other work. It says the state at a glance by colour, icon and word (blue in a break, grey when
  paused), with the time left, the plan line and **the session's plant** in its real artwork, growing live (every
  watering plays there too). With the mouse over it, it shows the task and pause/resume, Skip break, Switch
  and Open garden. Made smaller, it keeps the digits longest. Opened by a button.
- **Tab title and favicon** (every browser; the only timer outside the page on Firefox/Safari):
  the title counts down (`24:13 · Study Sprout`; also `Break 4:10 · …`, `Paused · …`, `Done · …` until
  seen, `Time to study · …` when a planned session is due), and the icon has its own shape in each of
  these states; in focus it fills like a clock.
- **The screen stays on** while a session runs on a visible page, in focus and breaks, where the browser has the Screen
  Wake Lock API. It may go dark again when the session is paused or done, or the page is hidden. More › *Keep the screen on* turns it off
  for this device (ADR 0455).
- **Where the garden lives.** Without an account More says "This garden lives on this device."
- **Notifications**: Notification API (via service worker registration when available) at
  completion, and at each break and back-to-focus (§2); only while the page is not visible and
  focused (ADR 0091), and when a scheduled session's time comes (§13). Works with tab in background.
  Closed tab → no notification (no server); the reward (or the waiting card) waits on return. Timer ticks use a Web Worker so background throttling doesn't delay
  completion.

## 7. Tooltips / onboarding
- Very subtle, small handwritten-feel hints near the relevant control (its home in the dock or
  on the garden, whichever is in view; §12), only for non-obvious
  features: duration slider/presets, the floating widget, placement (choose a glowing spot),
  swapping, pressed flowers, sound toggle. (Also: the task name, the study plan, watering and the
  notification question, switching sessions and scheduling — 13 tips in `src/core/tips.ts`.)
- One tip at a time, the most relevant first; tips wait while the quiet line speaks or a plant card
  is open (ADR 0124).
- A tip stays on its control while the page scrolls, shows only when that control is on screen and
  the note has room (never over other controls), and a faded tip leaves nothing behind (ADR 0181).
- The tip about breaks shows only while the chosen plan has some (ADR 0450). The tip about sound waits until one session is done:
  the first visit is about starting.
- During focus a tip leaves by itself after 20 seconds on screen, with its control, and comes back in the break. There is one in a
  block of focus: none takes its place, and a pause, a switch or a reload brings no new one (ADR 0457). It waits while the
  pointer or the focus is on it.
- Each tip shows until the user first uses that mechanism, then is retired. The small ⓘ lists
  every tip, the retired ones marked as learned.
- A tip about something that is one tap away has that tap in the note itself, in its own words
  (the bell's *Turn it on*).
- Every tip can be dismissed with a small hand-inked × on its note (the tool icons' ink, not an
  icon font or a red circle), or with Esc while focus is in the note. It is a real button named
  "Dismiss tip: …", reached from the tip's control with Tab, with a touch-sized target (32 px) and
  the shared hover and focus states. Dismissing retires the tip for good, as if learned (it is
  saved and stays listed under ⓘ). Focus goes back to the control. The next waiting tip may speak
  once the note has faded, still one at a time and still waiting for the quiet line. *Status:*
  done (ADR 0211).

## 8. Sound
Procedural Web Audio ambience (no audio files), made for hours of studying: soft water, wind in
leaves, birds and insects now and then, light rain during rain sessions (the active session's
weather, §2 › Parallel sessions). Nothing repeats audibly (ADR 0451), every change fades, all gardens
are equally loud, and the garden keeps back a little in focus and opens up in a break (ADR 0452). A
soft, short pour whenever the plant is watered (in focus and in breaks, ADR 0182). A bloom has a bowl, and a planned
session that is due a small bell.

**A bell at breaks and at the end** (ADR 0453) has its own switch, at the top of Sound, and rings even
when the garden's sounds are off: two notes down for a break, two up for back to focus, four up for
done; short, soft and always the same. Off at first, offered once as a tip in the first session, whose
*Turn it on* does it in one tap. Phones
with a motor vibrate too. **Muted by default**, speaker
toggle in the garden's corner and in the dock's Garden tools (one shared state); setting
remembered.

The **Sound mixer** (corner and Garden tools, ADR 0213) has two collections:
- **Standard sounds:** soft rain, ocean waves, wind in leaves, distant birds, fireplace,
  café murmur, an original lo-fi loop, white noise and brown noise. One mix follows the listener
  across every scenery.
- **Scenery sounds:** a palette belonging to the garden being viewed. The pond offers water,
  leaves, birds, crickets and rain. Each scenery remembers its own mix, so returning restores it.
  The default **Follow the garden** mode responds to weather and the hour; changing a slider,
  toggling a layer or choosing a starting mix makes a personal mix independent of weather/hour.
- Individual 0–100 levels, layer toggles, overall volume, starting mixes and Clear this mix.
  Editing never unmutes. Listen and the existing speaker shortcut share mute state. Changes save
  immediately through the settings controller and are included in garden exports.
- Each garden names its sound profile, and the audio and the mixer follow the garden on view
  (ADR 0283). The Japanese garden plays the pond (water, leaves, birds, crickets, rain). The
  waterfall plays the falls (a low plunge and a bright spray), wind, birds, crickets and rain,
  with splashes, the dipper by day and the kajika after dusk once one has been seen there; its
  starting mixes are "By the falls" and "Dusk in the gorge". The coast plays the sea on the
  pebbles, a breeze in the pines, cicadas, far gulls and goat bells, and an owl at night; its
  starting mixes are "Along the shore" and "A still night on the cove". *Status:* done; levels, spectra, repetition and the glide between gardens are
  measured; nobody has listened to the sound of ADRs 0451–0454 by ear yet (devlog 323).

## 9. Persistence
- `localStorage` only (key `studysprout:v1`), versioned schema with migrations: schema v3 adds
  sound preferences (ADR 0213); schema v4 gives every plant, pressed flower, session and log
  entry its garden and stores the garden on view (ADR 0240). A v3 garden or export lands whole in
  the Japanese garden. The v2 → v3 step preserves every plant, session, schedule and
  setting; an absent sound mix keeps the original automatic ambience. A v1 garden chains the
  v1 → v2 step too, with history back-filled from its plants (ADR 0154).
- Export garden → downloads `study-sprout-garden-YYYY-MM-DD.json`; Import restores (validated).
- Hidden dev mode `?dev` exposes speed-up (`?dev&speed=60`; `?speed` alone is ignored) and a
  debug API for tests (`window.sprout`, docs/ARCHITECTURE.md › Dev / test hooks).

## 10. Platforms
Desktop-first; works on phones (touch, portrait crop, controls reachable: the dock stacks in one
column below the garden, so no panel covers the painting). Modern evergreen
browsers. Respects `prefers-reduced-motion` (ambience/fauna reduced, no sway).

## 11. Developer tools
- **Studio** (`/Ssprout/studio.html`): a review page showing every sprite, creature, effect and
  paint primitive with seed/reseed, play/pause, speed, background and scale controls. Cards paint
  lazily as they come near the screen, so the page opens at once (ADR 0006).
- **`?dev`** exposes `window.sprout`, the debug API the e2e tests and screenshots drive (§9).

## 12. The app page (v2, ADR 0005; ADRs 0130–0136)
*Status (2026-12-25, ADRs 0440, 0447, 0448): what follows about a scrolling page, a dock and sheets is replaced. The page is one
sheet of washi that does not scroll, by night dyed indigo. The garden is a painting mounted on it, never covered by the timer
or the controls: on a desk above them, on a phone between the name and the timer, on a phone held sideways at their left. The
timer is the first thing read. The one main action is a red seal; other actions are words with a brushed line. Calendar,
progress, gardens, sound and settings open as a sheet of paper over the page.*

The page is no longer only a canvas. It scrolls as a normal document:

- **Stage.** The garden sits at the top with a small margin to the window's edges (14 px; 8 px on
  phones) and is ~94 % of the window's height on first load (ADR 0212), so the top of the UI peeks out below.
  Its edges dissolve into the page's paper like a wash thinning out — broadly at the bottom, where
  the UI begins, and softly at the top and sides. The page is the same washi as the painting.
- **Dock.** Below the garden, sections registered by features, read in one order at every width
  (ADR 0200): **Study → Your plant → Gardens → Calendar → Garden tools**, one under the other on one left
  edge. On wide screens a section may set two tracks inside it (the Study controls beside the
  sessions in progress; the plant's window beside its caption):
  - **Study** — the session controls: Start studying; task, block and total time, plan line,
    Pause/Resume, End with its gentle question, Skip break in breaks, "Still with us?";
    below them the sessions in progress (§2 › Parallel sessions) and "Another subject".
    The planting sheet is still a sheet over the page; choosing a spot brings the garden back
    into view. Every sheet sits on a leaf of the page's washi (the page is only a ghost behind it)
    and the page does not scroll under it (ADR 0190).
  - **Your plant** — a large painted view of the session's plant, growing live, with the watering
    animation whenever it is watered; idle, the most recent bloom with its task, or an empty bed
    waiting for a first session. No guilt copy.
  - **Gardens** — a card per garden to choose the one on view, each garden keeping its own plants
    (§1a, ADR 0244). Shown whenever more than one garden is offered, so for everyone since S17.
    A garden that takes a moment to open says so on its card and on the garden; one that cannot
    be opened says why, and the garden on view stays (ADR 0429).
  - **Calendar** — what was studied, what is growing and what is planned, by day, week or month (§13).
  - **Garden tools** — sound mixer, sound toggle, floating timer, pressed flowers, garden data, hints, with icons and
    visible names; the same tools stay as icons in the garden's corner and share their state.
- **Backdrops** (ADR 0208): each section lies on its own sheet of the page's washi, as if the
  painting went on over separate leaves laid on the paper: a little lighter than the page, torn at
  the edge (each sheet's tear its own), with a soft cool wash pooled under its lower and right
  edges. No card corners, borders, blur or drop shadows. The heading and helper line sit on the
  sheet; the guiding path and its stones stay in the lane outside it. The calendar's sheet is the
  firmest, a clear surface for its toolbar, grid and blocks, on which blooms, growing sessions and
  plans read a shade firmer. A sheet follows its section as it grows or the window changes, and
  every text on a sheet reads at ≥ 4.5 : 1 in every light.
- **Wayfinding** (ADRs 0200–0202):
  - *Headings.* Every section has the same heading (27 px, full ink; 25 px on phones). Under it is
    one short **helper line** in the quiet italic voice. It says what the section is for and what to
    do next, and it changes with the state: idle, waiting sessions, a planned session due, focus, a
    break, paused. It has no exclamation marks, no guilt copy, and repeats
    no tip. The same spacing separates heading, helper and content in every section.
  - *One primary action* in Study at a time:
    - idle: **Start studying**;
    - focusing: **Pause** (a calm slip);
    - a break: **Skip break** (a calm slip);
    - paused: **Resume**;
    - a planned session due: its card's **Start**.
    Secondary words (End, Skip break, Not this time, Another subject, Switch) recede to the soft ink.
  - *The guiding path.* A faint hand-inked line continues the garden's stepping stones out of the
    stage's dissolving edge. It runs down a lane left of the dock's content, with a small stepping
    stone beside each visible section heading, in order. It sits behind the content and never
    crosses text. It follows every change of the page: resize, a section appearing or going (the
    calendar, the waiting card), content growing. On phones it is a straight line down the left
    gutter. The stone of the section being read is a shade darker. It draws itself in gently once,
    the first time the dock comes into view; with reduced motion it is simply there.
- **Timer pill** on the garden: time left in the block, pause/resume, and a way down to the
  controls; "Start studying" when idle. It and the corner icons rest while you focus: a small step
  back, still clearly readable (ADR 0180). On wide screens it sits in the top-left corner,
  mirroring the tools; on phones, at the bottom. It steps aside (fades, inert) while the dock's Study
  controls are on screen, so two "Start studying" never show at once (ADR 0203).
- **Corner icons** are ~24 px ink glyphs on soft paper chips with ≥ 44 px targets, readable over
  any part of the painting at any time of day, labelled on hover and focus.
- **Scrolling.** Wheel (also over the garden), keyboard and in-page jumps move the page with a
  calm eased motion; touch scrolling is the platform's own; with `prefers-reduced-motion` there is
  no smoothing. A hand-made brush scrollbar on the right shows the position, can be dragged and
  fades when idle; it is decoration over normal scrolling (keyboard scrolling and focus are the
  browser's). ctrl/⌘ + wheel and pinch over the garden never scroll the page: they zoom the
  garden (§12a).
- **Type.** Bigger (base 21 px) and darker: body text ≥ 4.5:1 against the paper.
- **Marks, not dots** (ADR 0194). No round red "recording" dot anywhere. What begins a planting or
  is growing (Start studying, Another subject, Schedule a session, "growing now", a planned session's
  card, due and growing calendar blocks) carries a tiny inked sprout; anything chosen (a chip, a
  plan, a tool that is on, the current tier) gets a short vermilion brush stroke under its words.
  The month view's pigment dabs stay: they are paint.
- **Hover.** One calm language for every control (ADR 0204): words deepen their ink and a short
  brush stroke draws in under them; slips of paper lift a hair; a sprout mark opens its leaves. The
  same shows on keyboard focus; a press sinks the slip back. Nothing is said only on hover. With
  reduced motion only the colour changes.

## 12a. Camera & plant cards (v2, ADR 0005; ADRs 0160–0168)
The garden can be looked at closely, like leaning into a painting.

- **Zoom.** From the whole garden (the stage's usual framing, the farthest view) up to **3×**,
  where a small flower fills a good part of the stage. An upright phone rests on about two thirds of the garden's width,
  zooms out to all of it, and in as close as the other windows. A close view can look anywhere on the
  painting — on a phone also at the sides the whole-garden view crops — but never past it.
- **Moving the view.** The wheel and the trackpad pinch zoom about the pointer. Double-click or double-tap zooms in (at
  the closest view: back to the whole garden). Dragging pans while zoomed in; two fingers pinch. With a mouse **− / +**
  stand at the bottom right; **"Whole garden"** shows while zoomed in. With the garden focused, + / − / 0 and the arrow keys
  do the same and Enter opens the card of the plant in the middle.
- **Fingers.** One finger moves the garden with it wherever something is off the screen, and it runs on when the finger
  lifts; two fingers zoom and move it at once; a double tap goes closer at the point or back; a double tap held zooms with one
  thumb. At the edges it gives way a little and comes back. A touch stops it at once. A plant can be tapped within 20 px,
  however small it is drawn. On a phone **"Usual view"** goes back to the resting view,
  and from there **"Growing plant"** goes to the plant of the session.
- **Motion.** The view glides (a slow eased move that pulls back a little on long moves, never
  linear) and any touch of the wheel, a drag or a pinch takes over at once. With
  `prefers-reduced-motion` the view cuts instead of gliding.
- **Focus on the plant being grown.** When a session starts or is switched to, the view glides to its plant, in the middle
  of what the timer leaves free and never under it, and every other plant turns pale. A break shows the whole garden in full
  colour, and the view returns when focus resumes. If the person has moved the view, it stays where they put it until the
  next start or switch. With nothing running it shows the whole garden. Choosing a spot shows the whole garden too; on a
  phone it comes as close as it takes to tell the spots apart. Spots still too close share a circle that opens, and marks on the edge show where more lie.
- **Close views stay a painting.** Once the view rests, the painting, the sky (moon, stars, sun)
  and the light (shadows, crown lights) are painted again for that view, and the plants in view
  get sharper sprites; the change fades in within a few seconds. Fauna, weather, labels, markers,
  watering and reflections follow the view.
- **Plant card.** Clicking or tapping a plant (where it is painted, not its empty box; the
  front-most wins; the cursor shows a hand over plants) glides onto it and opens its card:
  the species and its native name in the language of the garden it grows in; a short note on its
  place in that garden's land and culture (every species has one); its poetic line (a species two
  gardens share speaks each garden's words, ADR 0385); and the plant's own story — what it was planted for,
  minutes of study, the day it was planted; for a seedling its growth and time to go (or that it
  rests while paused or waits while another session is active); the plant it replaced. On wide
  screens the card stands beside the plant; on phones it stands on the paper under
  the painting, in the place of the timer and the menu, and scrolls inside when it is longer (ADR 0448). Esc,
  the close mark, or a click elsewhere closes it; it is keyboard accessible (focus moves into it
  and back). The hover label stays as the quick glance on desktop.

*Status:* done (phase 7). Real touch pinch on devices is only covered by a synthetic e2e test;
ambience particles (rain, motes) are not repainted for close views (they are soft by nature).

## 13. Calendar & scheduling (v2, ADR 0005; ADRs 0170–0177)
A calendar in the dock shows the garden's study by **day, week or month**, and lets the gardener
plan sessions ahead. A planned session never starts on its own: at its time it waits with one tap.

### The calendar
| Rule | Behaviour |
|---|---|
| Views | **Daily / Weekly / Monthly**, **Daily by default**; the last choice is remembered on this device. Previous / next and **Today**. |
| Daily | A 24-hour timeline of the day by the wall clock in a scrolling window, opened an hour and a half before now (today, from 6:00), else half an hour before the first entry, else at 8:00. On a daylight-saving day the hours stay where the clock says: the skipped spring hour is absent and the repeated autumn hour folds onto one band (ADR 0210). Today's window keeps up with now while the tab stays open (a gentle glide), unless the gardener scrolled it; past midnight it turns to the new day (ADR 0191). |
| Weekly | Opens on the week's earliest work, or around now when that would leave now out of sight. Seven columns starting on the locale's first day, on purpose (Sunday in en-US, Monday in en-GB; Monday when unknown); tapping a day's head opens it. Blocks that look concurrent share the column; each keeps its short time ("4:10") and the start of its title, and a hovered or focused block grows to be read whole (ADR 0183). |
| Monthly | A month grid with quiet marks per day: a small picture of each plant grown (then one and a number), the minutes studied on a desk, a sprout for what grows now, an empty square for plans to come. Tapping a day opens its daily view. |
| Past sessions | From the session log: completed ones show the task, the plant, the minutes and the time, beside an ink stroke as long as the session; the stroke of one that ended early is grey. |
| In progress | Sessions growing (or waiting) appear in their place, the active one marked. |
| Planned | Scheduled sessions appear as an empty stroke, or an empty square in a list; one started from a plan shows as its session, "as planned". |
| Now | A gentle now line on today, starting with a firm brush stroke at the rail (no round head, ADR 0194). |
| Look | Paper, ink, brush underlines, soft washes; type and contrast as the rest of the dock (base 21 px, text ≥ 4.5:1). |

### Scheduling
| Rule | Behaviour |
|---|---|
| Create | Tap an empty time in the day or week (snapped to the half hour) or **Schedule a session**. A **name**, a **date and time**, and **optionally a length and a plan** — both can be left open and chosen when it starts. The day and the time are chosen in painted pickers that speak the calendar's own formats (12 h or 24 h, as the calendar), by touch, pointer or keyboard (ADR 0192). **Today** and **Tomorrow** set the day in one press: today at the next half hour, another day at the hour most of the last plans share, else 9:00; a time the person chose stays. Only **Save plan** saves: Return in a field ends that field (ADR 0450). |
| Repeat | Once, every day, weekdays (Mon–Fri) or every week (same weekday). |
| Not here | The plant and its spot are chosen when the session starts, so no spot is held for days. |
| Edit, remove | Tap a planned session. For a repeat: **only this one** or **this and the following**. A new repeat applies from that day on. |
| At the time | A soft notification while the page is in the background (none while the tab is closed). A card waits at the top of the Study section, and a small slip by the timer pill (under it on wide screens, above it on phones), with **Start** and **Not this time**. |
| One-tap Start | Opens the planting sheet prefilled with the name, and the length and plan when given; the gardener chooses the plant and the spot and begins. Never starts on its own. |
| Limit of three | With three sessions in progress the card says so gently and offers to go to them (switch, or let one bloom first). |
| Missed | If not started within **its length (30 min when open) plus 30 minutes**, it quietly passes: shown faintly in the calendar as "passed". No guilt copy, no streaks. Opened, it offers **Start now** if it was today's, and **Move to tomorrow** at its hour (of a repeat only this one, and not when tomorrow has its own) (ADR 0450). |
| What is next | With nothing running, waiting or due, the timer block names the next plan in one line when it is within a day: "Next: Past papers, 20:00", "Next: Statistics ch. 5, tomorrow 9:00". Nothing to press (ADR 0450). |
| Done | A session started from a plan is linked to it; when it blooms the calendar shows the plan done. One begun by hand with the plan's name counts as that plan, from two hours before its time until it passes. Given up before the plan's time, the plan waits again (ADR 0456). |
| Closed tab | Nothing is sent. On return, what is due waits and what passed is shown as passed. |
| Tip | One quiet tip by **Schedule a session** after the first bloom, until a session is planned. |

*Status:* done (phase 8). Schedules are stored in the garden (export/import included) without a
schema change (ADR 0170). Not yet: moving a planned session by dragging; a notification while the
tab is closed (no server, by design). Polish 2 (ADRs 0191, 0192): the day follows now; the editor's
day and time agree with the calendar's formats; on a phone, sessions side by side in a day keep a
short time and grow to read when focused. The day and week are a wall-clock face since ADR 0210
(they opened an hour off on a daylight-saving day, and following now could stop when the hours
were redrawn mid-glide; both fixed, devlog 33).

## Non-goals
Accounts, sync, server push, seasons, social features, streaks/penalties.
