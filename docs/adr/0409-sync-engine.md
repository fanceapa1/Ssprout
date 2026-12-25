# ADR 0409: The sync engine: triggers, one syncing tab, the base in IndexedDB, backups before risky merges, the crash-safe order

- Status: accepted; amended by ADR 0420
- Date: 2026-12-08
- Builds on: ADR 0401, ADR 0403, ADR 0404, ADR 0408, ADR 0410

## Context
ADR 0401 chose whole-document sync: a 3-way merge in the client, compare-and-swap on the server.
The merge (ADR 0403) and the garden routes (ADR 0410) exist. Something must run the loop on each
device: decide when, keep the base, apply merges to the running app, survive a tab being killed at
any moment, cope with several tabs of one browser, and stop where a person has to decide. The
promise is that no study minute is ever lost or counted twice (plan §8.4, risk 1).

## Decision
**The loop** (`src/account/sync.ts`, one run at a time): load the record for this account → if the
local garden was replaced since the base, pause → `GET` with `If-None-Match` (`304`: the base is the
remote) → `mergeGardens(base, local, remote, world)` with `local` read *after* the answer, in the
same task as the dispatch, so nothing the gardener does meanwhile is overwritten → apply → save the
record → `PUT` with `If-Match` when `changed.remote` → save the record. A `412` merges again with
the returned document over the same base, up to 3 more pushes, then backs off. No garden on the
server (`404 no_garden`) is the first write, with `If-Match: *`.

**The crash-safe order.** Within one sync:
1. `pulled`: nothing written yet.
2. **Save local:** `sync/apply` and, in the same task, `saveState` (not the 300 ms saver).
3. **Save the base:** the record becomes `{ base: remote, revision, pushed: outgoing }`.
4. **Push.**
5. **Save the base:** `{ base: outgoing, revision: answer, pushed: null }`.

Local is always saved before the base moves, so the base is always an ancestor of the local
garden. A crash after 1 repeats the pull; after 2 the next run merges again from the older base
(still a common ancestor: unions and ids keep every record, stats come from the log); after 3 the
next pull is `304` and the push is repeated; after the server took the push but before 5, the next
pull finds a document equal to `pushed` and takes it as the base, so nothing is pushed twice. The
reverse order (base before local) is wrong: the base would hold records the local garden lacks,
and the merge would read them as deletions.

**The base lives in IndexedDB** (`studysprout-sync`, one record per account id: `base`,
`revision`, `pushed`, `lastSyncedAt`; `src/account/sync-meta.ts`), never in the garden's
`localStorage` document and never in the account record. A record from an older app is migrated
on read; one that does not read is dropped (no base is the safe side). Without IndexedDB the
record lives in memory for the page: after a reload the engine has no base, and with the same
garden on both sides (same `createdAt`) it merges with `base` null, which keeps every record
(only a schedule removed elsewhere can come back); a different garden pauses as `unlinked`.

**When:** at `start()` (which `main.ts` calls once the garden has painted); 5 s after a store
change (the first change sets the time; later ones do not push it back, so a busy garden still
syncs); when the tab becomes visible; on `online` (which also clears the backoff); every 30 minutes (2 until ADR 0420)
while visible. Failures back off 5 s, 10 s … 5 min, or the server's `Retry-After`; changes during a
backoff do not shorten it. Time comes from the app's `Clock` and timers are injected.

**The `pagehide` push**: `fetch(…, { keepalive: true })` of the local garden over the base's
revision (it descends from the base), only if the JSON body is under 60 KB, uncompressed (the
compression stream is asynchronous and the page is going away). Otherwise the next open pushes.

**Backups before risky merges:** before applying a server merge that changes the sessions in
progress or removes a plant, and before any `link`, the previous local garden is kept as
`studysprout:backup:<ts>`; the last 3 are kept (the oldest is dropped first to make room).

**One syncing tab:** the tab holding the Web Lock `studysprout-sync` syncs; the others wait for
it. Without Web Locks every tab syncs, which compare-and-swap keeps correct. **Every tab adopts**
another tab's saved garden from the `storage` event with the same merge. Its base is the document
it last adopted, *not* its own last save: another tab may have saved without having seen that
save yet, and the merge would then read the missing records as removals. As a second guard the
base loses the plants and sessions that the incoming document neither holds nor ended (absence is
never a removal; a real removal leaves a pressed flower or a log entry). A tab adopts with
`sync/apply`, keeps its own device-local fields, and the leader pushes what it adopted.
*(Amended 2026-12-08, task U7b: the base is the document this tab last wrote or took in, and every
tab writes through at each change of its own after merging the newest document; see the note at the
end.)* A document with another `createdAt` (a reset or an import of another
garden in the other tab) is taken whole, with a backup.

**What it does not guess** (the status, for U9 and U11):
- an import or reset that replaced the garden: the base's `createdAt` is earlier than the local
  one, or a log entry or pressed flower of the base is missing locally (both only grow on every
  device) → `paused: replaced`; an import of a newer copy of the same garden is not detected and
  merges as an edit;
- no base and a different garden on the server → `paused: unlinked`;
- `link('combine' | 'remote')` is the way out for U11: merge with no base, or keep a backup and
  take the account's garden;
- over nine sessions in progress (`MergeOverflowError`) → `error: overflow`, local kept, nothing
  pushed, retried with the backoff;
- an older app (`409 client_outdated`, a pulled `schemaVersion` above this app's, or a `PUT`
  answered with a higher one after the base was saved) → `paused: client-outdated` until a reload;
- `401 unknown_device` (or `unauthorized` with a token) → the account record is cleared, the
  garden stays, `paused: device-removed`;
- `409 server_outdated`, `429`, `422`, `413` → `error` with a reason and the backoff.

**Device-local fields** (ADR 0404) leave the device as neutral values (the default garden on view,
`notifications: 'unasked'`); the merge keeps this device's own.

## Consequences
- `sync/apply` is a new core action: it replaces the state like `state/replace` and is dispatched
  only by the engine, so the default build is unchanged apart from the reducer's case label.
- Tabs converge on every record and on every field, and no tab's change is undone by another's
  (the amendment at the end replaced the first rule, under which a field changed in two tabs at
  the same moment could stay apart: 8 of 28 two-tab runs).
- A crash in the milliseconds between saving local and saving the base means the next sync merges
  from the older base. Every record survives; a session both devices changed without a new
  activation (a watering, a skipped break) is then settled by the merge's fixed tie order, not by
  which change came last.
- The engine is only built with the account layer (ADR 0408). Tab adoption runs only there; the
  report in devlog 249 says what turning it on for everyone would take.

## Amendment 2026-12-08 (U7b): tabs write through

The 120-run test found two flaws in the rule above. A field changed in two tabs at nearly the
same moment stayed different (8 of 28 two-tab runs): each tab merged the other's document with
"local wins" and, finding nothing to change, wrote nothing, so the tabs never met. And with three
tabs the base (the last document adopted) could hold a third tab's change that the saving tab had
not seen, so that tab's document looked like an undo of it.

**Rule now.** Every tab (with the account layer on) merges the newest document in `studysprout:v1`
into its own before it writes, and writes at each change of its own (a microtask after it). The
documents in storage are then one line, each a merge of the one before it. The base of a merge,
the document the tab last wrote or took in, is an ancestor of both sides, a tab without an edit
of its own just takes the newest document, and a conflict is settled once, in the tab that makes
the second change (last writer wins), then taken by all. The event only triggers a read: the
newest document is what is merged, and one the tab wrote or took in is skipped. The engine also
merges the newest document in before it reads the local garden for a server merge. The two guards
(base from the last document taken in; absent plants and sessions never a removal) stay.

**Assumption.** A `storage` event reaches a tab before its saver's 300 ms write. If not, an older
document can overwrite a newer one; the tabs keep their copies and the next write puts it back.

**Results.** In the same 120 seeded scenarios, all 28 runs with a second tab (14 with a third) end
with every tab holding the server's garden (before: 8 of 28 apart); 100 further runs of two to four
tabs, each tab changing its own fields, lose no edit (before: the first failure at run 12). In 600
scenarios (164 with tabs, 85 with three) and 400 tab runs, none failed. Cost: with the account layer
on, one `getItem` and a microtask per change, and a parse of the document only when another tab
wrote.

## Amendment 2026-12-08 (U11): `link('local')` and a garden replaced on another device

*(Two small additions to the engine's surface for the first-run flows, ADR 0411.)*

- **`link('local')`**, the third way out of `replaced` and `unlinked`: the pulled garden is kept as a
  backup (with this device's device-local fields), no merge runs, and this garden is pushed over the
  pulled revision (`If-Match`; a lost race pushes it again over the newer one, up to the usual three
  times). This is *Keep this one, on every device* after an import or a reset.
- **A pulled garden that replaced the base** (`replacedSince(base, remote)`: a later `createdAt`, or a
  log entry or pressed flower of the base missing; neither happens through merges) is what another
  device's `link('local')` leaves. With no choice pending: if this device has nothing unsent
  (`sameShared(local, base)`), it takes the pulled garden whole with a backup and is in step;
  otherwise it pauses `replaced` and the person chooses there. Before this, such a garden was merged
  with the base, which put the replaced history back on every device.
- Both are tested in `src/account/lifecycle.test.ts` (a replaced garden); the engine's own tests and
  its 120 seeded scenarios pass unchanged (no scenario replaces a garden).
