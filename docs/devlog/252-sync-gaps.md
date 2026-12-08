# 252 · U7b: The four gaps the sync engine left

## What
Four small gaps found by U7 (devlog 249), one commit each.

1. **`Date` exposed.** `server/src/app.ts` CORS `exposedHeaders` is now `ETag, Retry-After, Date`
   (ADR 0407 amended with a dated note). Tests: the real server on a port answers a cross-origin
   request with `Date` listed and present; the in-process client's `fetch` (`sync-testing.ts ›
   crossOrigin`) now hides every response header a browser would hide (not safelisted, not exposed),
   so the existing clock-skew test fails without the fix.
2. **Outside settings reach their listeners.** `controller.ts` emits `settings:changed` after
   `sync/apply` when `muted`, the soundscape, `lastGoalMinutes` or `notifications` differ from before
   (`sameSoundscape` for the mix), and nothing otherwise. The branch runs only for that action, which
   only the account layer's engine dispatches.
3. **Tabs converge** (cause and fix below).
4. **`docs/systems/accounts.md`** says when the client syncs, what the statuses mean and what stays
   on the device, and lists `sync.ts`, `sync-meta.ts` and the `{ api, accounts, sync }` result.

## Gap 2: every listener of the state, and whether it needed an event
| Listener | Follows | Needed an event? |
|---|---|---|
| audio gate and mix (`garden-audio.ts`) | `settings:changed` | yes, now emitted: a mute or volume from another device takes effect |
| audio ambience: weather and activity of the active session | `session:*` events (re-read from `state.session`) | would need one; **not emitted** (they glide the camera and open cards elsewhere). Open: the ambience keeps the old session's weather until the next session event or a reload |
| audio fauna mix (`fauna:arrived` adds to its set) | `fauna:arrived` | would need one; **not emitted** (`quiet-line` would announce a creature seen elsewhere). Open: creatures seen on another device sound after a reload |
| audio chimes (`session:complete`, `plant:placed`), pour (`session:water`) | events | no: an outside change stays silent |
| mixer UI, tools mute button | `controller.updateSettings` then `settings:changed` via audio; they read the store on refresh | no (the store subscription refreshes them) |
| quiet line | `fauna:arrived` | no, on purpose (see above) |
| plant section (`session:water`, `session:cancel`), `ui/index.ts` (`session:complete`) | transient effects of this device's own actions | no |
| camera (`session:start`, `session:switch`) | glide onto a seedling | no, on purpose |
| widget: pip, tab title (`session:*`), notifications (`session:break/focus/complete`, `schedule:due`) | the controller's tick reads the store; pip and tab also subscribe to it | no: a session from another device is read from the store on the next tick |
| controller's ticker (`syncTicker`) | `store.subscribe` | no: starts and stops by itself when `state.session` appears or goes |
| scheduler (`schedule-controller.ts`) | `store.subscribe` on `schedules`, ticks | no: schedules from another device become due by the tick, no event |
| tips | nothing listens to `tip:retired`; the UI reads `state.tips` | no |
| plant, fauna and scenery systems, plant cards, garden section, dock | `store.subscribe` | no |

For the two open rows the audio would have to follow the store (`setWeather`, `setActivity`,
`setFauna` exist); `src/audio/` and `main.ts` are not in this task's paths.

## Gap 3: two tabs
**Cause.** With the first rule a tab merged another tab's document with "local wins" and, when the
result equalled its own, wrote nothing. A field changed in both tabs stayed different in each (8 of 28
runs). And the base was "the document last adopted", which with three tabs could hold a third tab's
change the saving tab had not seen, so its document read as an undo of it (the new tab test fails at
run 12 on the old code: a mute undone).

**Fix** (`sync.ts`, ADR 0409 amendment). Every tab with the account layer writes the document through
at each change of its own (a microtask after it, so a burst is one write), after merging the newest
document in `studysprout:v1` into its own; the engine does the same before it reads the local garden
for a server merge. The documents in storage are then one line, each a merge of the one before it,
and a tab's base (the document it last wrote or took in) is an ancestor of both sides. A tab without
an edit just takes the newest document; a conflict is settled once, in the tab that makes the second
change (last writer wins), then taken by all. The `storage` event only says "look": the newest
document is read, and one this tab wrote or took in is skipped. The two guards stay (absent plants
and sessions never a removal; a whole-garden replacement is taken with a backup).

**Assumption, recorded in the docs.** A `storage` event reaches a tab before its saver's 300 ms
write. Otherwise a tab can overwrite a newer document with its older state; the tabs keep their own
copies and the next write heals storage. The harness now delivers pending events before each timer
fires; without that the first new tab run fails. Tabs without the account layer do not merge
before they write.

**Cost.** With the account layer on: a `getItem` and a microtask per local change, plus a parse of the
document only when another tab wrote. Without it nothing runs.

## Tests
New or changed: `controller.test.ts` +1 (`sync/apply` emits `settings:changed` only for a change,
nothing for equal settings, no session, plant or fauna event), `app.test.ts` +1 (real HTTP: `Date`
exposed and sent), `sync.test.ts` +3 (a setting from another device reaches a controller's listeners,
a field changed in two tabs at once, three tabs), `sync.property.test.ts` +1 and the existing one
extended (up to three tabs; every tab holds the server's garden). Matrix rows AC6.6 (now ✔), AC6.7,
AC6.9–AC6.11.

| Run | Before | Now |
|---|---|---|
| 120 seeded scenarios (28 with a second tab, 14 with a third) | 8 of 28 tab runs ended apart | 120 of 120 hold; every tab equals the server's garden |
| 100 seeded runs of 2–4 tabs, each tab changing its own fields (299 tabs, 1,786 edits) | failed at run 12 (a mute undone) | 100 of 100: every tab and the server hold every tab's last value |
| the same at 600 scenarios (164 with tabs, 85 with three) and 400 tab runs (7,280 edits) | — | all hold |

## Left
- Audio follows `sync/apply` for the active session's weather and for creatures seen (above).
- Tabs of one origin where only some run the account layer (`?accounts` in one, not in another) do
  not merge before they write.
- Moving `randomAction` to `src/core/testing.ts` (devlog 249) is still open.
