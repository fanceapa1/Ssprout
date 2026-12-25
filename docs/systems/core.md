# Core logic

`src/core/` — pure, framework-free game logic. No DOM, no canvas, no `Date.now()`/`Math.random()`:
time comes from a `Clock`, randomness from a seeded `Rng`, and both enter the state only through
action payloads. Everything here is unit-tested (`src/core/*.test.ts`; fixtures in `testing.ts`).

**Every session is one plant** (ADR 0003, ADR 0036): task name, total time, study plan, species and
slot are chosen at start; the seedling grows live in its slot; breaks run by themselves and water the plant once each.
**Up to three sessions are in progress** (ADRs 0150–0154): `state.session` is the active one,
`state.waiting` the others (paused); ended sessions go into `state.log`.
**Each scenery has its own garden** (ADR 0240): plants, pressed flowers and the sessions'
seedlings carry a `sceneryId`, and `state.scenery` is the garden on view. Sessions, history,
schedules, stats and settings are shared by every garden.

| File | What |
|---|---|
| `state.ts` | `GardenState` types, `createDefaultState`, `Action` union, `createReducer(world)`, `createStore`; selectors `inProgressSessions`, `canStartSession`, `lastLeftSession`, `sessionsIn`, `heldSlotIds`, `plantsIn`; `logEntry`, `uniquePressedId`; `MAX_SESSIONS`, `MAX_IN_PROGRESS` |
| `sceneries.ts` | `SCENERY_IDS`, `SceneryId`, `DEFAULT_SCENERY`, `isSceneryId`; `slotLookup(of)` (slots by scenery and id), `slotsOfAny` (ADR 0240) |
| `plans.ts` | `PlanBlock`, `StudyPlan`, `recommendPlans`, `findPlan`, `planProblem`, `focusMinutes`, `hasBreaks` |
| `session.ts` | `sessionTimeline`, `sessionPhase`, plan position/growth maths, pauses, goal clamping, task names, weather, `formatClock`, the focus-watering schedule (`focusWateringTimes`, `dueFocusWaterings`, `nextFocusWateringIn`) |
| `schedule.ts` | scheduled sessions: the rule + notes model, DST-safe recurrence (`expandSchedules`), due / missed / done (`occurrenceStatus`, `dueUntil`), `startPrefill`, validation — docs/systems/calendar.md (ADRs 0170–0173) |
| `schedule-reducer.ts` | `schedule/*` reducers; `planEdit` / `planRemove` ("only this one" / "this and following", ADR 0171) |
| `schedule-controller.ts` | `createScheduler` — the API for schedules, the due tick and `schedule:due` (ADR 0174) |
| `session-log.ts` | history queries over `state.log` (`entriesBetween`, `dayRange`/`weekRange`/`monthRange`, `entriesOnDay`/`InWeek`/`InMonth`, `dayKey`, `groupByDay`, `focusedMinutes`) and `backfillLog` |
| `rewards.ts` | `tierForMinutes`, `TIER_MIN_MINUTES`, `selectableSpecies` |
| `placement.ts` | `isCompatible`, `compatibleSlots`, `freeSlotIds` |
| `fauna-unlocks.ts` | unlock table, `gardenCounts`, `unlockedFauna`, `newlyArrived`, `faunaSeenKey`, `faunaSeenIn` (per garden) |
| `tips.ts` | tip registry, `activeTips`, `allTips`, `tipsRetiredBy` |
| `persistence.ts` | localStorage load/save, migrations, validation, export/import |
| `controller.ts` | `createSessionController` — **the API the UI and widget use** |
| `clock.ts` | `Clock`, `realClock`, `createSpeedClock` (`SpeedClock`, ADR 0035), `createManualClock` |
| `rng.ts` | `Rng`, `createRng(seed)`, `hashString`, `toSeed`, `entropySeed` |
| `events.ts` | `EventMap`, `EVENT_NAMES`, `createEventBus` |
| `testing.ts` | test fixtures: `MIN`, `T0`, `plan(shape)`, `makeSession`, `makePlant`, `makePressed` |
| `fixtures/garden-v1-*.json`, `garden-v2-parallel.json`, `garden-v3-sound.json` | real v1 documents (a running session with plants, a paused session), a v2 one (active and waiting sessions, log, a schedule) and a v3 one (the same with sound mixes and announced wildlife) for the migration tests |

## State machine

```
                 start({ task, total, plan, species, slot })
   idle ───────────────────────────────────────────────▶ focus ◀──────────┐
    ▲  ▲                                                  │  ▲             │ break over (tick)
    │  │                                   block ends     │  │ skipBreak   │  → session:focus
    │  │                                   (tick)         ▼  │             │
    │  │                     session:break ◀────────── break ─────────────┘
    │  │                                          watered by itself 3 s in, once per break (tick)
    │  │  cancel (seedling withers, displaced plant stays; stats.cancelled++)
    │  └──────────────── focus / break / paused
    │
    │  plan ends (tick, or on boot after the app was closed)
    └── complete: finished plant (task name), displaced plant pressed; plant:swapped → plant:placed → session:complete

   focus ⇄ paused ⇄ break   (pause / resume; paused time never counts; ≥ 30 min → longPause)
```
`sessionPhase(state, now)`: no active session → `idle` (even if others wait); `pausedAt` set →
`paused`; otherwise the kind of the current block (`focus` / `break`).

## Parallel sessions (ADRs 0150–0152)
```
   A active ── start B ──▶ B active, A waits (paused at that moment)
   B active ── switchTo(A) ──▶ A active (resumed; its wait never counts), B waits
   A active, B waits ── A completes / is ended ──▶ nothing active, B waits (the dock offers Resume)
   nothing active ── switchTo(B) ──▶ B active, running
```
- At most `MAX_SESSIONS = 3` in progress; a fourth start is a no-op. Selectors: `inProgressSessions`
  (oldest start first), `canStartSession`, `lastLeftSession` (max `pausedAt` among the waiting),
  `heldSlotIds(state, sceneryId)` (that garden's slots of sessions in progress: not plantable, not
  even as a swap; an `unplaced` session holds none).
- **After a merge of two devices (ADR 0402)** a garden may hold up to `MAX_IN_PROGRESS = 9`
  sessions in progress. Nothing is ended for being over three; `canStartSession` stays false until
  fewer than three remain, and switch, pause, resume, cancel and complete work as usual.
- **`activeSince`** is when a session last became the active one: `session/start` sets it on the new
  session, `session/switch` on the one switched to, `session/resume` on the active one. Pause leaves
  it, and a session pushed into `waiting` keeps its own, so the active session always has the latest
  (the merge picks the active session by it).
- **`unplaced: true`** marks a session a merge found no free spot for. It holds no spot (another
  session may start there, validation allows a placed seedling in the same spot), it keeps growing
  and counting, and on completion its plant goes straight to `pressed` (id = the session id) while
  the spot's plant stays. No reducer sets it; the merge (U3) will.
- A waiting session is always paused (checked on load). Only the active one can be paused by the
  gardener, so "Still with us?" never concerns a waiting session.
- Pause, resume, water, skip break and the automatic watering act on the active session; cancel and
  complete take an optional `id`.

## Gardens (`sceneries.ts`, ADR 0240)
- `SCENERY_IDS = ['japanese-garden', 'waterfall']`, `DEFAULT_SCENERY = 'japanese-garden'`. The ids
  live in core; `src/scenery/ids.ts` re-exports them, and core never imports `src/scenery`.
- A slot is identified by `(sceneryId, slotId)`: the same slot id may hold a plant in each garden.
  The world's slots are injected: `ReducerWorld.getSlot(sceneryId, slotId)`, and the controller's
  `slots` is a function `sceneryId => Slot[]` (a plain list means the default scenery's). `main.ts`
  builds both with `slotLookup` from the scenery registry (a scenery not registered has no slots).
- `state.scenery` is the garden on view (`scenery/view`, `controller.showScenery`). A session starts
  in it unless it names another, and keeps growing in its own garden while another is on view;
  switching sessions does not change the view (S3 will follow the active session's garden).
- Selectors: `plantsIn(state, sceneryId)`, `sessionsIn(state, sceneryId)` (oldest start first),
  `heldSlotIds(state, sceneryId)`.
- **Each garden offers its own flora** (ADR 0250). Core does not know why: `main.ts` injects
  `speciesIn(sceneryId)` into the controller (what `selectableSpecies` lists and `placementOptions`
  accepts) and `ReducerWorld.grows(speciesId, sceneryId)`, which `session/start` checks. Nothing else
  does: loading, importing, `state/replace`, completion and swaps leave plants that a garden no longer
  offers where they are (grandfathered). Tiers stay global: they come from the session's length.

## Visits (`visit.ts`, ADR 0417)
What a friend may see of a garden, and the garden a visit shows. The server and the client share it.
- `visitSnapshot(state)` → `VisitSnapshot`: per garden with plants, each plant's species, spot, seed and
  the UTC month it bloomed, sorted by spot. An allow-list: a new state field is private unless added here.
- `readSnapshot(raw, { hasSpecies?, hasScenery?, hasSlot? })` → the snapshot, or null when `raw` is not one.
  What the build does not have is skipped.
- `snapshotToState(snapshot, sceneryId?)` → a valid `GardenState` with those plants and nothing else, on the
  given garden or the fullest. Never save or sync it. `completedAt` is noon on the 15th (only its month
  means something); `sessionMinutes` is 0 and `taskName` empty.
- `visitSummary(snapshot)` → `{ gardens, plants, mostPlanted }`, the friend card's counts.

## Automatic focus watering (ADR 0153)
`focusWateringTimes(seed, focusTotalMs)`: focused-time offsets, the first 4–10 min in, each next
4–10 min later (`createRng(seed).fork('focus-water')`), none in the last minute of focus.
`dueFocusWaterings(s, now)` counts those reached by `focusDoneMs`; `session.focusWaterings` counts
those done. The controller's tick records the due ones (`session/focusWater`) and emits one
`session:water { blockIndex, sessionId, auto: true }` if the current block is focus (a batch due after
a gap collapses into one; one first seen in a break is recorded silently). Pauses and breaks never
advance focused time.

## Automatic break watering (ADR 0441)
`breakWateringDue(s, now)`: the current block is a break, at least `BREAK_WATER_DELAY_MS` (3 s) of it
has run, its index is not in `session.waterings` and the session is not paused. The controller's tick
then dispatches `session/water` and emits one `session:water { blockIndex, sessionId, auto: true }`.
- **Once per break, also after a reload**: the index is saved with the session.
- **Paused**: it waits, and comes after the resume. **Waiting sessions** are paused, so only the active one drinks.
- **Skipped or slept through**: only the current block is looked at, so breaks already over are let go.
- **Opened in the middle of a break**: the check at creation records it before anything listens, so
  the animation is not shown for that break.

## Session log (`session-log.ts`, ADR 0151)
`state.log: SessionLogEntry[]` — `{ id, outcome: 'completed'|'cancelled', taskName, speciesId,
slotId, seed, plan (null if back-filled), goalMinutes, focusedMinutes, startedAt, endedAt,
backfilled? }`, oldest first, appended by `session/complete` and `session/cancel`. Completed:
`focusedMinutes` = the plan's focus minutes; cancelled: focused time so far (rounded).
For the calendar:
```ts
import { entriesOnDay, entriesInWeek, entriesInMonth, groupByDay, focusedMinutes } from './core/session-log';
const today = entriesOnDay(state.log, clock.now());                      // touching today (local)
const week = entriesInWeek(state.log, clock.now(), { weekStartsOn: 1 }); // Monday weeks
const done = entriesInMonth(state.log, clock.now(), { outcome: 'completed' });
for (const [day, entries] of groupByDay(week)) console.log(day, focusedMinutes(entries));
```
Ranges are half-open and local; an entry is in a range when `[startedAt, endedAt)` overlaps it (a
session across midnight is on both days); `dayKey(entry.startedAt)` is "the day it started".

## Time model (`session.ts`)
- **Session time** `elapsedMs = max(0, (pausedAt ?? now) − startedAt − pausedTotalMs)`.
- **Plan position** `planPositionMs = min(goalMs, elapsed + skippedMs)` — skipping a break moves it
  forward. Blocks, growth, progress and completion are measured on this axis.
- `isComplete ⇔ elapsed + skippedMs ≥ goalMs`; never while paused short of the end.
- `sessionTimeline(s, now)` → `{ elapsedMs (plan position), blockIndex, block, blockElapsedMs,
  blockRemainingMs, totalRemainingMs, focusDoneMs, focusTotalMs, growth, progress, watered, complete }`.
  A block boundary belongs to the next block; at the end it reports the last block, full.
- **Growth** = `focusDoneMs ÷ focusTotalMs` (0 = seed … 1 = full bloom). Breaks don't grow it.
- `completionTime(s) = startedAt + pausedTotalMs + goalMs − skippedMs` (null while paused short of it).
- `pausedFor`, `isLongPause` (≥ 30 min, `LONG_PAUSE_MS`), `blockStartsMs`/`blockStartMs`.
- `clampGoalMinutes`: 5-minute grid, 10–180 (NaN → 25). `GOAL_PRESETS = [25, 50, 90]`.
- `normalizeTaskName`: collapse whitespace, trim, ≤ 40 characters, empty → `"Study session"`.
- `pickWeather(rng)`: sun 60 %, rain 25 %, mist 15 %. `formatClock(ms)`: `24:13`, `1:05:09`.

## Study plans (`plans.ts`)
`recommendPlans(total)` (off-grid totals are snapped first):

| Plan id | Name | Offered for | Shape | Examples |
|---|---|---|---|---|
| `unbroken` | Unbroken | always, first | one focus block | 25 → 25 |
| `pomodoro` | Pomodoro | 30–180 | ~25 focus / 5 break, ≥ 2 focus blocks | 30 → 15·(5)·10 · 60 → 30·(5)·25 · 90 → 30·(5)·25·(5)·25 |
| `long-focus` | Long focus | 60–180 | ~50 focus / 10 break | 60 → 25·(10)·25 · 90 → 40·(10)·40 |
| `deep-work` | Deep work | 75–115 | long block · 15 break · shorter block (2 : 1) | 90 → 50·(15)·25 |
| `two-deep` | Two deep blocks | 120–180 | two halves around 20 | 150 → 65·(20)·65 |

Focus minutes are split on the 5-minute grid, larger blocks first. Every recommended plan sums
exactly to the total, starts and ends with focus, has no back-to-back breaks; a plan whose blocks
are identical to an earlier one's is dropped. < 30 min → only Unbroken; otherwise 2–4 plans.
`planProblem(plan, total)` explains why a plan is unusable; it checks only non-empty id/name, ≥ 1
block, known kinds with positive finite minutes, the sum and ending with focus.

## Tiers and species (`rewards.ts`)
- `tierForMinutes(total)`: 10–24 → 1, 25–49 → 2, 50–89 → 3, 90+ → 4.
- `selectableSpecies(species, total)` → `{ species, locked, requiredMinutes, earned }[]`: every species;
  `locked` = tier above the earned one (shown with "needs N min+"); `earned` = exactly the earned tier
  (highlighted). Order: earned tier, then lower tiers (highest first), then locked (lowest first);
  by name within a tier.

## Placement (`placement.ts`)
Compatible ⇔ `species.habitats` includes `slot.habitat` **and** `sizeClass ≤ slot.maxSize`
(small < medium < large < tree). `compatibleSlots(species, slots, plants, held?)` → `{ slot, occupiedBy? }[]` (held slots of sessions in progress left out)
in slot order; an occupied slot means a swap (the occupant steps aside during the session, is
pressed on completion, returns on cancel).

## Reducer rules (`createReducer(world)`)

**Invalid actions are no-ops: the reducer returns the very same state object** (so the store
notifies nobody and nothing is saved). The reducer never mutates its input.

| Action | Valid when | Effect |
|---|---|---|
| `session/start {id, taskName, goalMinutes, plan, speciesId, sceneryId?, slotId, seed, now, weather}` | fewer than 3 in progress; non-empty ids; `sceneryId` (default `state.scenery`) a known one; finite now/seed; weather ∈ sun/rain/mist; `goalMinutes` on the grid (10–180, step 5); `planProblem(plan, goalMinutes) === null`; `id` not used by a session in progress, a finished plant or the log; `slotId` not held by a session in progress in that scenery; with a world: species exists with `tier ≤ tierForMinutes(goalMinutes)`, `getSlot(sceneryId, slotId)` exists and is compatible, and `grows(speciesId, sceneryId)` when the world has it (ADR 0250) | new active session `{ taskName: normalized, goalMs, plan (copied), speciesId, sceneryId, slotId, seed, displacedPlantId: that garden's occupant of slotId ?? null, startedAt: now, pausedAt: null, pausedTotalMs: 0, skippedMs: 0, weather, waterings: [], focusWaterings: 0, activeSince: now }`; the previous active one → `waiting`, paused at `now` (kept if already paused), its `activeSince` kept; `settings.lastGoalMinutes = goalMinutes` |
| `session/switch {id, now}` | `id` is a waiting session; finite now | it becomes active and resumes (`pausedTotalMs += now − pausedAt`, `activeSince = now`); the active one (if any) → `waiting`, paused at `now` |
| `session/focusWater {now}` | active session, more automatic waterings due than done | `focusWaterings = dueFocusWaterings(session, now)` |
| `session/pause {now}` | running session | `pausedAt = max(now, startedAt)` (idempotent) |
| `session/resume {now}` | paused session | `pausedTotalMs += max(0, now − pausedAt)`; `pausedAt = null`; `activeSince = now` (idempotent) |
| `session/water {blockIndex, now}` | not complete; current block is a break, `blockIndex` is that block, not yet watered (allowed while paused) | `waterings.push(blockIndex)` — no effect on growth or outcome |
| `session/skipBreak {now}` | not complete; current block is a break with time left | `skippedMs += blockRemainingMs` (ends that much sooner; total and tier unchanged) |
| `session/cancel {now, id?}` | the session `id` (default: the active one) is in progress | it is removed (no other becomes active), `stats.cancelled++`, a `cancelled` log entry; the displaced plant was never removed, so it stays |
| `session/complete {now, id?}` | the session `id` (default: the active one) with `isComplete(now)` | finished plant `{ id: session.id, speciesId, sceneryId, slotId, seed, plantedAt: startedAt, sessionMinutes: total, taskName, completedAt: now }`; the displaced plant (and anything else in that garden's slot) → `pressed` (`{ id: the plant's id, speciesId, sceneryId, seed, plantedAt, removedAt: now, taskName }`; an id already in `pressed` gets `-2`, `-3` …, `uniquePressedId`); `stats.totalMinutes += focus minutes`; `stats.completed++`; a `completed` log entry; the others stay as they are. An `unplaced` session makes no plant: its own flower goes to `pressed` (`id: session.id`, `plantedAt: startedAt`) and the spot's plant stays (ADR 0402) |
| `session/rename {id, taskName}` | id belongs to an in-progress session or finished garden plant; normalized name differs | update only its `taskName` and the matching log entry name; no timer, growth, statistics or species changes; unknown ids are no-ops. Exposed as `controller.rename(id, taskName): boolean`. Existing persistence saves the edit without a schema change (ADR 0219). |
| `scenery/view {id}` | a known scenery id other than `state.scenery` | `scenery = id`; sessions and plants untouched |
| `tip/retire {id, reason?}` | non-empty id not yet retired | `tips[id] = 'seen'` (`reason` `used`/`dismissed` is not stored, ADR 0211) |
| `settings/update {patch}` | at least one valid field changes | merges `muted` (boolean), `lastGoalMinutes` (clamped), `notifications` (unasked/granted/denied), `soundscape` (read by `readSoundscape`: a missing layer is 0) |
| `fauna/seen {id}` | non-empty id not yet seen | appended to `faunaSeen` (the controller passes `faunaSeenKey(scenery, id)`) |
| `state/replace {state}` | `state.version === STATE_VERSION` (5) and a different object | replaces the whole state (callers validate first) |
| `state/reset {now}` | finite now | `createDefaultState(now)` |
| `schedule/add` · `update` · `remove` · `note` · `split` | see `reduceSchedules` (`schedule-reducer.ts`) | the `schedules` list — docs/systems/calendar.md (ADR 0171) |

`reducer` (no world) accepts any species/slot ids; the app uses `createReducer({ getSpecies, getSlot: (sceneryId, slotId) => …, grows: flora.grows })`.

## Fauna (`fauna-unlocks.ts`, ADR 0248)
Generic over a scenery's unlock table: `FaunaUnlock { id, kind, variant?, rule, arrival, announce,
unlocked(counts), boost? }`, `FaunaTable`. The tables are data with the sceneries (core imports
neither `src/fauna` nor `src/scenery`): the Japanese garden's `JAPANESE_FAUNA`
(`src/scenery/japanese-garden/fauna.ts`, in order, each with an `arrival` line): `striders` always
(silent) · `dragonfly` 2 plants · `koi-1` 3 · `butterflies` 4 pollinator flowers · `bees` 6 pollinator
flowers · `koi-2` 7 · `small-birds` 8 · `frog` a water plant + 10 plants · `swallows` 14 · `heron` 20 ·
`koi-3` 25 (boosts birds) · `leaf` always (silent). The waterfall's: docs/systems/fauna.md › The
waterfall's table.
Counts use finished plants only (the growing seedling does not count). "Pollinator flower" =
species with `pollinators: true`; "water plant" = species whose habitats include `water`.
**Each garden unlocks its own wildlife from its own plants** (ADR 0240): `gardenCounts(state,
lookup, sceneryId?)` counts only that garden's plants; `unlockedFauna(state, lookup, sceneryId,
table)` returns the rows they unlock; `faunaRow(table, id)`.
`faunaSeen` holds Japanese-garden ids bare (as before v4) and others as `<scenery>:<id>`
(`faunaSeenKey(sceneryId, id)`, `faunaSeenIn(state, sceneryId, id)`); `controller.announceFauna(id,
sceneryId?)` stores the key and emits `fauna:arrived { id, sceneryId }`. `newlyArrived(state, lookup,
sceneryId, table)` = unlocked − seen there (kept and
tested, but the UI no longer uses it: arrivals come from the fauna system on first sight, ADR 0120).

## Tips (`tips.ts`)

| Tip | Copy (short) | Shown when (and not retired) | Retired by |
|---|---|---|---|
| `task` | Name what you are studying… | idle (start sheet) | naming a task (UI) or `session/start` (auto) |
| `duration` | Slide to choose how long you'll study… | idle | committing a time (UI) or `session/start` (auto) |
| `plan` | Breaks run by themselves, and your plant is watered while you rest. | idle | picking a plan (UI) or a start with a plan that has breaks (auto) |
| `placement` | Choose one of the softly glowing spots… | idle | `session/start` (auto) |
| `swap` | A glowing spot already in bloom can be replanted… | idle and `ctx.swapAvailable` (default: garden has plants) | a start into an occupied slot (auto) |
| `notifications` | We will ask once if we may tell you about breaks and the end. | idle, `notifications === 'unasked'`, and `ctx.notificationsSupported` (default true); beside the time, once one is chosen (ADR 0455) | `settings/update` answering it (auto) |
| `keep-open` | Keep this page open to see when it ends. | in its place where the browser has no notifications | UI: Begin |
| `widget` | Open the little floating window… | a session exists and `ctx.widgetSupported` | UI: `controller.retireTip('widget')` |
| `switch` | Several seedlings can grow at once. Switch to another… | a session is waiting | `session/switch` (auto) |
| `pressed` | Plants you replace are pressed… | the herbarium has something | UI: `controller.retireTip('pressed')` |
| `schedule` | Plan a study time ahead… | no schedules yet and at least one bloom in the log | `schedule/add` (auto) |
| `sound` | Tap the speaker for quiet garden sounds… | always | `settings/update` toggling `muted` (auto) |

The `water` tip went with tap-to-water (ADR 0441); a saved `tips.water` still loads and is ignored.

`activeTips(state, { swapAvailable?, widgetSupported?, notificationsSupported? })` in registry order (the UI shows
one at a time, by priority, next to its `anchor`; ADR 0124), `allTips(state)` for the ⓘ list, `tipsRetiredBy(action, prev, next)`.

Any tip can also be **dismissed** with the small × on its note (ADR 0211): the UI calls
`controller.retireTip(id, 'dismissed')`, which retires it exactly as above (persisted as `'seen'`,
listed as learned under ⓘ). A dismissal is not a use: `tipsRetiredBy` returns nothing for it.

## Controller API (`controller.ts`)

```ts
const controller = createSessionController({
  store, clock, bus,
  species: allSpecies(),     // SpeciesDef[]: every species a plant may be (lookups)
  speciesIn: flora.of,       // sceneryId => SpeciesDef[]: the garden's flora (ADR 0250; default: every species)
  slots: slots.of,           // sceneryId => Slot[], for placementOptions() (a plain list: the default scenery's)
  ticker,                    // optional; default setInterval(1 s); the widget may supply a Worker ticker
  seed,                      // optional; default clock.now(); the app passes entropySeed() outside ?dev (ADR 0417)
});
```
| Method | Returns | Emits |
|---|---|---|
| `start({ taskName, goalMinutes, planId?, speciesId, sceneryId?, slotId })` (garden default: the one on view; total clamped; plan default `unbroken`, must be one of `recommendPlans(total)`; false at 3 in progress) | `boolean` | `session:pause {…, reason: 'switch'}` for the active one if it was running, then `session:start {session, pausedId}` |
| `pause()` / `resume()` | `boolean` | `session:pause {sessionId, at, reason: 'user'}` / `session:resume {sessionId, at}` |
| `switchTo(id)` (the active one's id = `resume()`) | `boolean` | `session:pause {…, reason: 'switch'}` (if one was running), `session:resume {sessionId: id}`, `session:switch {from, to, at}` |
| `skipBreak()` | `boolean` | then `session:focus {blockIndex}` (or completion) |
| `cancel(id?)` | `boolean` | `session:cancel {sessionId, at}` |
| `check()` — announce block changes, water when focus time reaches the next automatic watering and once in each break, complete when due (every tick; once at creation) | `boolean` (completed) | `session:break` / `session:focus {blockIndex, sessionId}`; `session:water {…, auto: true}`; on completion `plant:swapped {plant, removed}` (per pressed plant) → `plant:placed {plant}` → `session:complete {sessionId, plant}`; an unplaced session emits only `session:complete {sessionId, plant: null, unplaced: true, pressed}` |
| `recommendPlans(min)` | `StudyPlan[]` | — |
| `selectableSpecies(min, sceneryId?)` (default: the garden on view; its flora only) | `{ species, locked, requiredMinutes, earned }[]` | — |
| `placementOptions(speciesId, sceneryId?)` (default: the garden on view; its plants and held slots only; `[]` for a species it does not grow) | `{ slot, occupiedBy? }[]` | — |
| `showScenery(id)` (sessions keep growing in their gardens) | `boolean` (false: unknown or already on view) | — |
| `retireTip(id, reason = 'used')` | `boolean` | `tip:retired {id, reason}` (auto-retirements emit it too, as `used`; the note's × as `dismissed`, ADR 0211) |
| `updateSettings(patch)` | `boolean` | `settings:changed {settings}` |
| `announceFauna(id, sceneryId?)` (default: the garden on view) | `boolean` (true the first time in that garden) | `fauna:arrived {id}` |
| `status()` | `{ phase: 'idle'\|'focus'\|'break'\|'paused', session, timeline: SessionTimeline \| null, pausedForMs, longPause, sessions: { session, sceneryId, timeline, active, running, pausedForMs, lastLeft }[], canStart, maxSessions }` (phase…longPause: the active session) | — |
| `nextFocusWatering()` | ms of focus until the next automatic focus watering, or null | — |
| `onTick(fn)` | unsubscribe | `fn(status)` after every tick |
| `setTicker(t)`, `setSeed(s)`, `dispose()` | — | — |

- **Ticking** only while an active session exists (focus, break or paused — so the UI can show the
  long-pause prompt; waiting sessions need no ticks); `Ticker = { start(tick): stop }`.
- **Unplaced sessions in the app** (ADR 0402, 0424): a session in progress with `unplaced: true` has
  no spot, so the garden skips it (see docs/systems/sync.md > Unplaced sessions in the app); the
  timer, the dock, the calendar, the log and the statistics treat it as any session.
- **Events for the camera** (phase 8): `session:start` (a new active plant), `session:switch` (another
  plant became active), `session:complete`, `session:cancel`, `session:water` (`auto`).
- **Block events** (active session only; switching into a session does not re-announce its block):
  each block change is announced once, from the tick, for the *current* block only
  (blocks passed while the tab was throttled or closed are not replayed). Block 0 is covered by
  `session:start`; after a reload the current block is announced once if it is not block 0. Use
  `session:break` for "Your break has started." and `session:focus` for the
  next-block notification.
- **Completion time**: every completion stamps `completedAt = min(now, completionTime)`, the real
  moment; this matters for closed-app completion, where `check()` at creation completes a session
  whose plan has ended.
- **Determinism**: session ids (`session-…`, also the finished plant's id), plant seeds and weather come
  from the controller's rng.
- Long pause: `status().longPause`; "End session" = `cancel()`, "Resume" = `resume()`.
- Notification permission is the UI's job (ask on first `start`, then `updateSettings({ notifications })`).

## Persistence (`persistence.ts`)

- Key **`studysprout:v1`** (stable forever); the document's `version` drives migrations. Schema
  `version: 5` (ADR 0402) adds what merging two devices' gardens needs: a unique `id` on every
  pressed flower, `activeSince` on every session in progress and the optional `unplaced: true`.
  v4 gave each scenery its own garden (ADR 0240): `scenery` (the garden on view) and a
  `sceneryId` on every plant, pressed flower, session in progress and log entry. v3 added optional
  sound preferences (ADR 0213; absent → the original automatic mix). The v2 fields remain:
  `waiting`, `log`, `focusWaterings` (ADR 0154) and optional `schedules` (absent → `[]`, ADR 0170).
  The document stays plain JSON (the accounts branch stores it server-side as is).
- `loadState(storage, now, { isKnownSpecies })` → `{ state, status, warnings, error?, backupKey? }`,
  status `fresh | loaded | migrated | recovered | unavailable`. Never throws.
  - `migrated`: upgraded via `MIGRATIONS[n]: (vN, { now? }) => vN+1` and re-saved (`now` is the
    load or import time when known). `MIGRATIONS = { 1:
    migrateV1toV2, 2: migrateV2toV3, 3: migrateV3toV4, 4: migrateV4toV5 }`: the v1 session stays the active one exactly as it was (`focusWaterings: 0`),
    `waiting: []`, `log` back-filled from the finished plants (`plan: null`, `focusedMinutes` = the
    total, `backfilled: true`). The v2 → v3 step changes only the version. The v3 → v4 step sets
    `scenery: 'japanese-garden'` and tags every plant, pressed flower, session and log entry with
    `sceneryId: 'japanese-garden'` (keys a document lacks stay absent; `faunaSeen` is unchanged).
    The v4 → v5 step gives each pressed flower `id = legacyPressedId(f)`
    (`pressed-<speciesId>-<seed>-<removedAt>`, then `-2`, `-3` … in list order on a collision), each
    waiting session `activeSince = startedAt`, and the active one `derivedActiveSince`:
    `startedAt + pausedTotalMs`, at most `pausedAt ?? now`, raised to the latest waiting session's
    start so the active one stays the latest. Nothing else changes.
    All are pure and never mutate input. Tested with v1 fixtures, a v2 garden containing parallel
    sessions, history and schedules, a v3 garden with sound mixes, a v4 export made by the v4
    reducer (`garden-v4-export.json`) and 1000 seeded random reducer-built gardens.
  - `recovered`: invalid JSON, invalid shape or a newer/unknown version → raw text copied to
    `studysprout:corrupt:<now>`, and only if that backup write succeeded is the main key reset to a
    default garden (and `backupKey` set); otherwise the original stays in place.
  - `unavailable`: no storage / reading throws → default state, nothing persists.
- Saving: `createSaver(storage, { delayMs: 300 })` (debounced, latest wins), `flush()`, `cancel()`.
  `main.ts` schedules on every store change and flushes on `pagehide` and when the tab is hidden.
- Validation (`validateState`, ADR 0034): absent keys → defaults (plant `taskName` → "Study session",
  `completedAt` → `plantedAt`; session `skippedMs` 0, `waterings` [], `displacedPlantId` null); present keys
  must have the right type (`invalid-state` with a `path` like `session.plan.blocks[2].kind`); unknown
  keys (e.g. an old `pendingReward`) dropped. A `sceneryId` or `scenery` must be in `SCENERY_IDS`
  (absent → the Japanese garden); a pressed flower without `id` and a session without `activeSince`
  get the values the v4 → v5 migration would give (dev `setState` and hand-written documents);
  sound levels missing a layer read as 0 (`readSoundscape`), so a
  new sound layer needs no migration. Invariants: unique plant ids, one plant per garden slot
  (`sceneryId/slotId`), session
  `goalMs` in whole minutes with a valid plan summing to it, waterings point at break blocks, the
  session id is not already a finished plant's id; waiting sessions are paused; at most nine in
  progress (`MAX_IN_PROGRESS`) with unique ids (not in the log either) and one placed seedling per
  garden slot (`unplaced` ones are not counted; `unplaced` must be `true` when present); pressed
  flower ids unique and non-empty; `activeSince` a finite number; log entries fully typed;
  present schedules must be valid (`scheduleProblem`, `noteProblem`).
  Unknown species ids (plants, pressed, sessions in progress, the log) are **kept** and listed in
  `warnings.unknownSpecies`.
- Export: `exportState(state, now)` and `exportFileName(now)` → `study-sprout-garden-YYYY-MM-DD.json`.
  Import: `importState(json, opts)` → `{ ok: true, state, warnings } | { ok: false, error: { code,
  message, path? } }` (`invalid-json | not-a-garden | unsupported-version | migration-failed |
  invalid-state`); accepts an export envelope or a bare state. Apply with `state/replace`.

Example export:
```json
{
  "format": "study-sprout-garden",
  "formatVersion": 1,
  "schemaVersion": 5,
  "exportedAt": "2026-10-22T09:05:00.000Z",
  "summary": { "plants": 1, "pressed": 0, "totalMinutes": 55, "completed": 1 },
  "state": {
    "version": 5,
    "createdAt": 1792600000000,
    "scenery": "japanese-garden",
    "plants": [
      { "id": "session-mgz1k2-0a1b2", "speciesId": "japanese-iris", "sceneryId": "japanese-garden", "slotId": "shore-1", "seed": 2849120533,
        "plantedAt": 1792600000000, "sessionMinutes": 60, "taskName": "Biology ch. 4", "completedAt": 1792603300000 }
    ],
    "pressed": [],
    "session": {
      "id": "session-mgz9q1-1c2d3", "taskName": "French verbs", "goalMs": 5400000,
      "plan": { "id": "pomodoro", "name": "Pomodoro", "blocks": [
        { "kind": "focus", "minutes": 30 }, { "kind": "break", "minutes": 5 }, { "kind": "focus", "minutes": 25 },
        { "kind": "break", "minutes": 5 }, { "kind": "focus", "minutes": 25 } ] },
      "speciesId": "anemone", "sceneryId": "japanese-garden", "slotId": "meadow-3", "seed": 99120533, "displacedPlantId": null,
      "startedAt": 1792610000000, "pausedAt": null, "pausedTotalMs": 0, "skippedMs": 120000,
      "weather": "rain", "waterings": [1], "focusWaterings": 3, "activeSince": 1792610000000
    },
    "waiting": [],
    "log": [
      { "id": "session-mgz1k2-0a1b2", "outcome": "completed", "taskName": "Biology ch. 4", "speciesId": "japanese-iris",
        "sceneryId": "japanese-garden", "slotId": "shore-1", "seed": 2849120533, "plan": { "id": "long-focus", "name": "Long focus", "blocks": [
        { "kind": "focus", "minutes": 25 }, { "kind": "break", "minutes": 5 }, { "kind": "focus", "minutes": 30 } ] },
        "goalMinutes": 60, "focusedMinutes": 55, "startedAt": 1792600000000, "endedAt": 1792603300000 }
    ],
    "schedules": [],
    "stats": { "totalMinutes": 55, "completed": 1, "cancelled": 0 },
    "faunaSeen": ["striders"],
    "tips": { "task": "seen", "duration": "seen", "plan": "seen", "placement": "seen" },
    "settings": { "muted": true, "lastGoalMinutes": 90, "notifications": "granted" }
  }
}
```
The stored `studysprout:v1` value is the bare `state` object.

## Debug API (`?dev`, `src/dev/core-debug.ts`)

| Method | Does |
|---|---|
| `reset()` | fresh default garden (saved immediately) |
| `seed(n)` | seeds the controller rng (ids, weather, plant seeds) and `addPlants` |
| `start(min?, { taskName?, planId?, speciesId?, sceneryId?, slotId? })` | start with defaults: `min` = `settings.lastGoalMinutes`, task "Test task", plan `unbroken`, the garden on view, the first selectable (unlocked) species of its flora that fits one of its slots, its first free compatible slot (else first compatible); returns the session or null |
| `pause()`, `resume()`, `skipBreak()`, `cancel(id?)`, `switchTo(id)` | controller calls |
| `startSessions(n, min?, gapMs?)` | starts `n` sessions ("Task 1" …), `gapMs` of dev time apart; returns their ids |
| `sessions()` | every session in progress: `{ id, taskName, speciesId, sceneryId, slotId, active, running, elapsedMs, totalRemainingMs, growth, pausedAt, focusWaterings }` |
| `log()` | the session log |
| `nextFocusWatering()` / `focusWater()` | focus ms to the next automatic focus watering / jump there and play it (false when paused, in a break or none left) |
| `water()` | jumps to the current break's own watering and plays it (false outside a break, while paused, or once it is done) |
| `toBreak()` | jumps the dev clock to the start of the next break; returns its block index or −1 |
| `skipToBlock(i)` | jumps the dev clock forward to block `i`'s start (resuming if paused) |
| `completeSession()` | resumes if paused, jumps the dev clock to the end, completes; returns the finished plant |
| `plans(min)`, `selectableSpecies(min, sceneryId?)`, `placementOptions(speciesId?, sceneryId?)` | start-sheet data (compact; default: the garden on view) |
| `flora(sceneryId?)` | the ids of the species a garden (default: the one on view) offers (ADR 0250) |
| `addPlants(n, tier?, sceneryId?)` | instantly adds up to `n` finished plants of a garden's flora (default: the one on view), with sample task names, in its free compatible slots (full-garden screenshots); returns how many |
| `setState(partial)` | shallow merge, validated (throws on invalid), applied with `state/replace`; plants may leave out `sceneryId` (the Japanese garden), pressed flowers their `id` |

`sprout.schedule.fillHistory(days?, seed?, sceneryId?)` (`src/dev/schedule-debug.ts`) adds history in a
garden (default: the one on view), of that garden's flora, taking its slot ids in turn (`buildHistory` in
`fill-history.ts` throws for a scenery without slots; with no slots given the Japanese garden's history
keeps `meadow-1`).
| `status()`, `flush()`, `exportState()`, `importState(json)` | as named |

The jumps use `SpeedClock.advance` (ADR 0035), so everything that reads the clock stays consistent.
E2E example (`tests/e2e/core-loop.spec.ts`):
```ts
await page.evaluate(() => sprout.start(60, { taskName: 'Biology ch. 4', planId: 'pomodoro' }));
await page.evaluate(() => { sprout.toBreak(); sprout.water(); sprout.skipBreak(); });
const plant = await page.evaluate(() => sprout.completeSession());
await page.reload(); // saved on pagehide
```

## Tests
- Unit: `src/core/*.test.ts` (clock, controller, controller-parallel, controller-sceneries, events,
  fauna-unlocks, focus-watering, migration-v2, migration-v3, migration-v4, migration-v5, parallel, persistence, placement,
  plans, reducer, rewards, rng, sceneries, schedule, schedule-controller, schedule-reducer, session,
  session-log, soundscape, state, tips, visit).
- E2E: `tests/e2e/core-loop.spec.ts` (plant → break → water → skip → complete across reloads; cancel;
  corrupt save backed up; `addPlants`/`setState`) and `tests/e2e/session-rules.spec.ts` (timer and
  plan line, unwatered breaks, "Still with us?", closed-app completion, phone ink labels),
  `tests/e2e/parallel-sessions.spec.ts` (two sessions and switching, the limit, after a bloom, reload,
  automatic watering, surfaces follow the active session).
