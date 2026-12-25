# U0 — User gardens: research and plan

Plan for phase 16: everyone gets an account, progress kept on a server, friends, and visits to
other people's gardens. Planning only; no code was changed. Facts marked *(verify)* came from
weak or secondary sources and must be checked when the task that needs them starts. Sources are
at the end.

**The interface and its words in §2.4–2.10, §2.12, §3 and §4.1 are replaced by `accounts-ux.md` (ADR 0425).**

The owner's request (2026-12-08): *"everyone is going to have an account, with their own progress
instead of having progress stored in local storage. i want to have features like: friends,
visiting other people's gardens. think of the most user-friendly way to integrate this."*

---

## Summary (two minutes)

**What users will experience.**
- **Nothing changes on a first visit.** The timer works at once, with no sign-up screen and no
  network needed.
- **An account appears quietly.** When the first session finishes, the garden gets an account in
  the background and is backed up from then on. It has no name, no email and no password yet.
- **The garden gets a name when it is worth keeping.** After a few sessions, one quiet line offers
  to "give your garden a name". That name and a password open the garden on any device. The user
  also gets a *garden key*, six words that open the garden if the password is forgotten.
- **Adding a phone is one code.** The new device shows a short code and a QR code, and the laptop
  that is already signed in approves it. Typing the name and password also works.
- **Every device keeps working offline.** The timer never waits for the network. When two devices
  were used apart, their gardens merge, and no study minute is lost or counted twice.
- **Friends find each other by a code or a link, never by search.** A friend code is a few garden
  words (`plum-wren-moss-73`). An invite link or QR code works once. A request must be accepted.
- **Friends see the garden, not the timetable.** They see your display name and your gardens'
  finished plants and wildlife. They never see study times, session lengths, task names, the
  calendar, statistics or pressed flowers.
- **Visiting is quiet.** From the new **Friends** section of the dock, "Visit" cross-fades the
  stage to a friend's garden, painted by the same renderer, in your own time of day. A paper label
  says whose garden it is, and "Go home" brings you back. Your own session keeps running while you
  visit. A visit is look-only in v1; watering a friend's plant and "studying now" come later.

**Decisions made for the owner (to veto).** Each has its reason in the section named.
1. **A silent device account at the first finished session, claimed later with a name and
   password** (§2.1). There is no sign-up wall. This replaces phase 11's "guest mode stays local".
2. **No email in v1.** Recovery is the garden key, or a password reset from any device still
   signed in (§2.9).
3. **Passwords now, passkeys later**, once there is a stable domain (§5.7).
4. **The local document stays the working copy**, and sync merges in the background (§5.3).
5. **Two devices merge without loss.** The garden on view and the notification permission stay
   per device (§5.3).
6. **Signing in on a device that has its own garden combines the two by default**, and a backup
   copy is always kept (§2.6).
7. **Signing out removes the garden from that device** after a last sync. Deleting the account
   erases it from the server at once (§2.8, §2.10).
8. **Friends are added by word code, a single-use invite link or QR code.** There is no search
   and no public profile, and the limit is 50 friends (§3).
9. **Visibility: friends by default, or "only me".** No public links in v1 (§3.4).
10. **No messages and no free text between users.** The display name is the only free text, and
    only friends see it (§3.5).
11. **Visits use the visitor's time of day**, so a friend's time zone is never revealed (§4.2).
12. **No leaderboards or comparisons**, so a client lying about its minutes harms nobody. The
    server checks shape, not honesty (§5.8).
13. **Stack: Node + Fastify + Postgres, as phase 11 chose.** Tests and local development run on
    PGlite, Postgres compiled to WASM and run inside Node, so no Docker is needed (§5.4).
14. **Per-device bearer tokens, not cookies**, because the site and the API are on different
    sites (§5.7).
15. **Hidden until released.** The account code is built only when an API URL is set, and runs
    only with `?accounts` until the owner releases it (§6.2).
16. **Unclaimed accounts idle for 13 months are removed from the server.** The device still holds
    the garden and uploads it again if it comes back (§2.11).

**What it needs from the owner later (none of it blocks the first tasks).**
- A host for the API and its database: about $5–10 a month (§6.1).
- Optionally, a domain (about $12 a year). It puts the app and the API on one site and makes
  passkeys possible later.
- A privacy page and an age line before friends go public. This needs a legal check, which this
  plan cannot give (§5.9).
- Someone to read the rare "report this name" items: a SQL query once a week.
- The release go-ahead.

**Size.** 23 tasks, plus one owner step (hosting):
- 12 for accounts and sync;
- 6 for friends and visits;
- a security review and a deploy job;
- 3 later ones (presence, gestures, passkeys). U1 (schema v5) and U2 (server
skeleton) can start today in parallel. U3 (merge) follows U1.

---

## 1. What exists today (verified in the repo, 2026-12-08)

- **Phase 11 left nothing behind.** `docs/ROADMAP.md` keeps the line (Fastify, Postgres in
  Docker, "guest mode stays local, and signing up offers to import the local garden"). The branch
  `feat/accounts` is gone locally and on the remote. No ADR in 0260–0279 was written. The only
  other trace is a note in devlog 63 ("must rebase onto v4"). We start from scratch.
- **State: schema v4, one JSON document under `studysprout:v1`** (`src/core/state.ts`,
  `persistence.ts`).
  - **Contents:** `plants`, `pressed`, `session` (the active one), `waiting` (≤ 2), `log` (append
    on complete and cancel), `schedules`, `stats`, `faunaSeen`, `tips`, `settings` and `scenery`
    (the garden on view).
  - **Loading:** `loadState` never throws; corrupt data is copied to `studysprout:corrupt:<ts>`.
  - **Saving:** `createSaver` debounces saves by 300 ms, and `main.ts` flushes on `pagehide` and
    on hide.
  - **Files:** the export is an envelope (`format: 'study-sprout-garden'`). The import validates
    and is confirmed in the "Garden data" sheet (`src/ui/garden-data.ts`, a Garden tools entry).
- **Everything impure travels in the action, so reducers are pure.**
  - **Ids:** the controller makes them as `session-<time36>-<rand24>` from an Rng seeded with the
    boot time. They are effectively unique across devices.
  - **Closed-app completion:** it completes at `completionTime(s)`, not at "now". So any device
    that completes a session that ran out while closed produces **identical** records. This
    matters for merging.
  - **Stats:** `stats` changes only together with a log entry. Complete adds `focusMinutes(plan)`
    and `completed + 1`; cancel adds `cancelled + 1`. The counters can therefore merge as deltas.
- **The garden is drawn from the store.** The renderer's systems read `ctx.store` (a
  `Store<GardenState>`).
  - **Plants:** the plant system follows `plants` and the in-progress sessions. Of the bus
    events it hears only `session:water`. It never reads `plantedAt`, `completedAt` or
    `sessionMinutes`; only the UI cards and labels do.
  - **Wildlife:** it is derived from a garden's plants (`unlockedFauna(state, …)`), so another
    person's plants bring their creatures with them.
  - **Daylight:** it follows the viewer's clock and time zone (`src/ambience/zones.ts`).
  - **Garden switching:** `sceneryHost` dispatches `scenery/view` and cross-fades through
    `renderer.setScenery`.
  - **Conclusion:** a friend's garden can be drawn by giving these systems a different, read-only
    store built from a snapshot (§4.3).
- **UI.** The dock (`ui.dock.addSection`, ADR 0202) has these sections: Study (10), Your plant
  (20), Gardens (25), Calendar (30) and Garden tools (90). The tools are Sound, Floating timer,
  Pressed flowers, Garden data and Hints. Sheets (`createSheet`) are the dialogs. The copy is
  quiet and short ("Save a copy of your garden, or bring one back.").
- **Known gaps that sync touches.**
  - Two tabs of the app overwrite each other's `localStorage` (there is no `storage` listener and
    no Web Lock).
  - `docs/ARCHITECTURE.md` › State still lists two scenery ids; the code has four.
  - `SPEC.md` › Non-goals lists "Accounts, sync, server push, … social features". U12 must edit
    it, and "streaks/penalties" stays a non-goal.
- **Process.** The CI runs typecheck, unit tests, build and e2e in 3 shards (about 25 minutes of
  e2e on one runner), on Node 24. Pages deploys from `main` after CI passes. The repo has two
  runtime dependencies (fonts) and `tsx` is already a dev dependency. Unreleased features run
  behind a flag (`?dev&scenery=coast`).

---

## 2. The experience, step by step

### 2.1 How an account comes to exist: three options

| | Sign-up gate | Guest-first (phase 11) | **Silent device account, claimed later** (chosen) |
|---|---|---|---|
| First visit | a form before the timer | timer at once | timer at once |
| "Everyone has an account" | yes | no (guests are local only) | yes: every garden with a finished session has one |
| Progress off the device | from the start | only after sign-up | from the first finished session |
| Friction | high; loses curious visitors and children without email | none | none |
| Second device | sign in | sign up, then import | approve with a code, or sign in |
| Data kept about people who never chose an account | none | none | a pseudonymous garden (no name, no contact); removed after 13 months idle |
| Code | auth plus a wall | auth plus an import path | auth plus lazy creation; the claim is the same "set name and password" call |

**Chosen: the silent device account.** It meets the owner's wish (every garden is an account,
progress lives on the server) without the one thing that would hurt the product most, a form
between a student and the timer. Phase 11's import path is no longer needed: there is never a
"local-only garden" to import, only an unnamed account to name.

**Why at the first finished session, not the first visit:** no server rows for people who only
looked, and nothing is sent before there is something worth keeping. The user can turn the backup
off ("Keep my garden on this device only" in the sheet), and then nothing is sent at all.

### 2.2 First visit
Identical to today. No network request is made for accounts. The service worker caches the app as
before.

### 2.3 The first finished session
In the background (and only if the API is reachable), the client creates the account
(`POST /v1/accounts`), keeps the device token in `studysprout:account`, and pushes the garden. The
user sees nothing. If it fails, it is retried later; the garden is safe locally as today.

### 2.4 Naming the garden (claiming)
- **When it is offered:** after the third finished session or 60 focused minutes, whichever
  comes first. A tip (the tips system, with its ×, ADR 0211) appears once near the Study section:
  *"Your garden is growing. Give it a name to keep it on every device."*
  The same offer is always in the sheet (below).
- **Where:** the Garden tools entry "Garden data" becomes **"Garden & sign-in"**. Its note reads
  *"Only on this device — name it to keep it everywhere."* before the claim and *"Kept safe ·
  in step on 2 devices."* after it. The sheet holds today's export and import rows, plus:
  - **Name your garden:** two fields. *"A sign-in name (only you see it)"* and *"A password (eight
    letters or more; three words work well)"*. The button is *Keep my garden*.
  - **Then the garden key:** *"Your garden key: `moss wren plum stone kite river`. Write it down
    or save it. If you ever forget your password, it opens your garden."* The buttons are
    *Copy*, *Download as a file* and *I've kept it*. The key is shown once and can be made again
    from the sheet (which replaces the old one).
- The display name that friends see is asked only when the user first opens Friends (§3.1). The
  claim stays at two fields.

### 2.5 A second device
The sheet on a fresh device offers **"Open my garden here"**, in two ways:
1. **With a code (the default).** The new device shows a short code (`K7Q-4MX`) and its QR code:
   *"On a device where your garden is open, go to Garden & sign-in › Add a device, or scan this."*
   - Scanning the QR with a phone camera opens `…/Ssprout/?pair=K7Q4MX` on the phone, which asks
     *"Open your garden on the other device?"*. *Yes* lets the new device in.
   - On a laptop, the user types the code under *Add a device*.
   - The new device asks every 2 s and is in within a moment. Codes last 10 minutes and work once.
2. **With the name and password**, or with the name and the garden key.

The new device then pulls the garden and paints it (a cross-fade, as when switching gardens).

### 2.6 A device that already has its own garden
This is where minutes could be lost or doubled, so it is explicit. When the account being opened
differs from the device's own (unnamed) one and the device garden has progress, the sheet says:

> *This device has its own garden: 12 plants, 9 h 40 min studied.*
> **Bring it into my garden** (default) · *Use only my garden from the other device*

- **Bring it in** merges the two (§5.3, with an empty common base):
  - History and minutes are added together, plants go to their gardens, and nothing is counted
    twice, because the merge works on ids.
  - Where both gardens have a plant in the same spot, the newer one keeps it and the older one is
    pressed into the herbarium, exactly as when a spot is planted again today.
  - The device's unnamed account is then deleted on the server, so the garden exists once.
- **Use only my garden** first saves the device garden. It is kept as `studysprout:backup:<ts>`
  and offered as a download (*"A copy of this device's garden has been saved"*), so it can be
  imported later.

Nothing is ever replaced silently. Importing a file stays as today (confirm, then replace). With
an account, the replacement is pushed like any other change.

### 2.7 Offline
The timer, planting, calendar and every local feature work with no network, as today. Sync waits
and catches up. The sheet's status line says it plainly:

| State | Line |
|---|---|
| synced | *Kept safe · a minute ago* |
| waiting | *Waiting for a connection — your garden is safe on this device* |
| backup off | *Only on this device* |
| app too old | *A newer Study Sprout is ready — reload to keep your devices in step* |
| signed out elsewhere | *This device was signed out. Sign in to keep it in step.* |

There are no dialogs, no red badges and no banners on the stage. Friends and visits need the
network and say so in their own section (*"Friends' gardens need a connection."*).

### 2.8 Signing out
In the sheet: *Sign out on this device*. A last sync is tried first. If changes have not reached
the server, the sheet says *"Some study time hasn't reached your other devices yet. Wait / Sign
out anyway."*, and *Sign out anyway* keeps a backup copy. Signing out removes the garden from the
device and starts a fresh, unnamed garden. This is the expected behaviour on a shared or school
computer. *Signed-in devices* lists each device ("Chrome on Mac, last seen today") with *Sign out*.

### 2.9 A forgotten password
1. **Signed in on another device?** Change the password there (*Change password* needs no old
   password on a device that is already signed in for less than a day; otherwise it does).
2. **The garden key:** *"Forgot your password? Use your garden key."* The user gives the name,
   the key and a new password, then receives a new key.
3. **Neither:** the garden cannot be opened elsewhere. Its devices still have it, and an unnamed
   copy can be named again. The sheet says this honestly at claim time, which is why the key is
   offered there. Email recovery is a later option (§9).

### 2.10 Deleting the account
In the sheet, under a quiet fold: *Delete my garden from the server*. It needs the password (or
the garden key). It deletes the account, its garden, its devices and its friendships at once. The
host's backups roll off within their retention, which the privacy page states. This device then
asks *"Keep this garden here, unnamed?"* (yes by default: it is theirs). The backup also turns
off, so nothing is created again until the user turns it back on.

### 2.11 Unnamed accounts that go quiet
Unnamed accounts not seen for 13 months are deleted from the server (a nightly job). If the device
comes back, its token gets `401 unknown-device`. The client creates a new account and pushes its
local garden, so nothing is lost. A named account is never deleted for inactivity in v1.

### 2.12 Where everything lives

| Place | Before | With user gardens |
|---|---|---|
| Garden tools › Garden data | export / import | **Garden & sign-in**: status line, name your garden, garden key, add a device, signed-in devices, change password, sign out, export / import, delete, "keep on this device only" |
| Dock | Study · Your plant · Gardens · Calendar · Garden tools | adds **Friends** (order 28, after Gardens): friends, requests, add a friend, your friend code |
| Stage, during a visit | — | a paper label *"Mika's garden"* with *Go home*; the corner tools hide except Go home |
| Tips | — | one tip for naming the garden; one for the first friend's garden |

---

## 3. Friends

### 3.1 Your name and your code
- **Display name.** The first time Friends opens (named accounts only), it asks *"What should
  your friends call you?"*:
  - 1–24 characters: Unicode letters, digits, spaces and `' - .`;
  - a small blocklist of words;
  - can be changed at any time;
  - not unique.
  An unnamed garden opening Friends sees the claim form first: *"Give your garden a name first,
  so your friends can always find it."*
- **Friend code.** It is made of garden words: three from a curated list of about 1,000 nature
  words plus two digits (`plum-wren-moss-73`). It is easy to say aloud in a classroom and about
  10¹¹ combinations. *New code* replaces it, which stops requests from an old shared code. The
  sign-in name is never shown to anyone.

### 3.2 Adding someone
| Way | Flow | Consent |
|---|---|---|
| **Code** | *Add a friend* › type their code › *Send* | sends a request; they accept or ignore it |
| **Invite link** | *Invite a friend* › the system share sheet (or Copy) with `…/Ssprout/?friend=<token>` | sharing the link is the inviter's consent; opening it and tapping *Become garden friends* is the other's; friends at once |
| **QR** | *Show my code* displays the invite link as a QR code for a friend beside you; their camera opens the link | as the invite link |

- **Invite links** work once and for 7 days, so a link posted publicly cannot collect strangers.
  The inviter sees *"Waiting to be opened"* and can withdraw it.
- **Requests** appear at the top of the section: *"Mika would like to be garden friends · Accept
  · Not now"*. *Not now* declines silently. There are no push notifications in v1. The section
  title shows a small count (as the Calendar shows due sessions).
- **Limits:**
  - 50 friends and 20 outgoing requests (a garden is a small circle, and it limits harvesting);
  - 30 code lookups an hour per account;
  - 10 invites a day.

### 3.3 Removing, blocking, reporting
On each friend's card, under a small menu:
- **Remove** is silent; the other person is not told.
- **Block** removes them and stops any future request or invite from that account. They are not
  told.
- **Report this name** is offered for the only free text, the display name. It hides the name
  from the reporter at once and puts a row in `reports`. The owner reviews reports with a SQL
  script. A name found offensive is reset to "A gardener".

### 3.4 What a friend can see

| Seen by friends | Never seen by anyone else |
|---|---|
| display name | sign-in name, garden key, devices |
| which gardens you have planted, and their finished plants (species, spot, seed, so painted exactly as yours) | task names, plant cards' minutes and dates (only the month a plant bloomed) |
| the wildlife those plants bring (derived, not stored) | study times of day, session lengths, the log, statistics, calendar and schedules |
| — | sessions in progress (until "studying now" exists and you turn it on, §4.6) |
| — | the herbarium (pressed flowers carry task names and dates) |
| — | settings, sound mixes, tips |

**Visibility setting** (in Friends and in the sheet):
- **Friends** (default): friends can visit.
- **Only me**: friends see a closed gate (*"Mika's garden is resting."*).

"Anyone with a link" is left for later. It is the one setting that exposes a child's garden to
strangers, and v1 does not need it.

### 3.5 Why no messages
Free text between users needs moderation: reports, review, response times and a duty of care
towards minors. A study app gains little from it. Gardens can say something without text (a
watered plant, §4.6). The display name is the only text, seen only by friends, and it can be
reported. Keep it that way until there is a moderation plan and someone to run it.

---

## 4. Visiting a garden

### 4.1 Getting there and back
- **Getting there:**
  - In **Friends**, each friend is a small card: name, *"4 gardens · 63 plants"*, and the cached
    thumbnail of the scenery they planted most (the Gardens section's thumbnails, no new
    painting).
  - **Visit** cross-fades the stage to their garden (the 0.9 s scenery fade; a cut under reduced
    motion) and scrolls the page to the stage.
  - An invite link opened by someone who is already a friend goes straight to the visit.
- **Clearly a guest:**
  - A paper label at the top of the stage reads *"Mika's garden"*, in the stage chip style (ADR
    0244).
  - The corner tools hide, except **Go home**.
  - The planting sheet and plant swaps are unavailable.
  - A plant card shows the species, its note and *"bloomed in March"*.
  - The dock shows a **Visiting** section at the top with their gardens (switch between them as
    in the Gardens section) and *Back to my garden*. The Study section stays if a session of
    yours is running. Calendar and the tools fold away.
- **Home:** *Go home* (label or dock), `Esc`, or *Start studying*, which goes home first, then
  opens the sheet.

### 4.2 What you see
- **Their plants:** their finished plants in each of their gardens, as theirs are, at full growth.
  The renderer is the same and the seeds are the same.
- **Their wildlife:** derived from their plants, through the same unlock tables.
- **Your time of day:** your daylight phase and your weather (sun). Their time would reveal where
  they live; yours costs nothing and feels like visiting "now".
- **No seedlings** of sessions in progress until "studying now" (§4.6).
- **Gardens your build doesn't have** (an unreleased scenery) are skipped. An unknown species is
  skipped too, with no error.

### 4.3 How it is drawn (summary; detail in §5.6)
- **The snapshot.** The server derives a **visit snapshot** from the friend's garden: the
  privacy-filtered plants per garden plus their name. The client turns it into a
  `GardenState`-shaped document with no sessions, log or settings (`snapshotToState`).
- **The view store.** The garden systems (renderer, plants, fauna, ambience, scenery host) read
  through a **view store**. It shows the home store normally and the visit store during a visit.
  Its `dispatch` is a no-op during a visit, except `scenery/view` inside the visit.
- **What stays on the home store:** the controller, timer, widget, audio, saver and sync. So the
  user's session keeps ticking, chiming and completing while they visit.
- **The fallback.** If U16's spike shows the view store reaches into too many systems, the
  fallback is a visit boot mode. `…/?visit=<friendId>` loads the app with an in-memory store and
  no saver, in a new tab, so the home tab keeps running.

### 4.4 What you can do
v1: look, switch between their gardens, open plant cards, go home. That is the "visiting" the
owner asked for, with nothing to moderate.

### 4.5 Caching
A snapshot is fetched at every visit (a 10-minute cache made *Only me* look ignored, devlog 281). The server keeps the
snapshot derived and stored on each garden write, so a visit read is one row.

### 4.6 Later (phase D, not in the first release)
- **"Studying now"** (opt-in, off by default): *"Let friends see when I'm studying"*.
  - Friends' cards get a small ink seedling and the visit shows the growing seedling.
  - Cost: friends are asked again every 60 s while the Friends section is visible (no
    websockets), and one boolean plus `activeSince` per account. It is worth it: studying
    alongside friends is the social core of a study app.
  - It never shows what or how long.
- **Watering a friend's plant:** once a day per friend, one plant.
  - The owner sees a quiet line on their next visit home: *"Mika watered your maple."*
  - There is no text, it is rate-limited and it has no effect on growth (nothing to cheat).
  - Table `waterings(from, to, plant_ref, day)`.
- **Studying together** (a shared session that grows one plant in each garden) is a later phase,
  if ever. It needs presence and a live channel.

---

## 5. Architecture

### 5.1 Shape
```
static site (GitHub Pages)                         API (Node, Fastify)            Postgres
 src/core  (pure; also imported by the server) ──► server/src ─────────────────►  accounts, devices,
 src/account/  api client · account store ── HTTPS + Bearer ──►  /v1/…            gardens (jsonb doc),
              sync engine (merge, CAS)                                            visit snapshots,
 src/ui/       Garden & sign-in sheet, Friends section, visit framing              friends, invites, …
 src/render …  garden systems read a view store (home or visit)
```
- The server imports `src/core` (state types, `validateState`, `mergeGardens` for tests,
  `visitSnapshot`). One validator for both sides, written once.
- **Rule:** `src/core` stays free of DOM types and browser globals. `server/tsconfig.json`
  compiles it with `lib: ["ES2022"]` only and fails if it is not.

### 5.2 Client account layer (`src/account/`, loaded only when the feature is on)
| File | Role |
|---|---|
| `flags.ts` | `accountsEnabled()`: build-time `import.meta.env.VITE_API_URL` non-empty **and** (released, or `?accounts`); `apiUrl()` (`?dev&api=` overrides) |
| `api.ts` | typed fetch client: base URL, Bearer token, 8 s timeout, JSON or gzip body, typed errors (`offline`, `unauthorized`, `conflict`, `outdated`, `rate-limited`, `invalid`, `server`) |
| `account-store.ts` | the device's account record in `studysprout:account` (`{ accountId, deviceId, token, claimed, username? }`), never in the garden document or exports; status signal |
| `sync.ts` | the sync engine (§5.3) |
| `sync-meta.ts` | the base document and revision in IndexedDB (`studysprout-sync`), not `localStorage` (the 5 MB quota) |
| `friends.ts` · `visit.ts` | friends client; visit loading and the view store switch |
| `debug.ts` | `sprout.account`: `status()`, `syncNow()`, `settled()` (readiness signal for e2e), `as(device)` helpers |

`main.ts` gains about 3 lines: `if (accountsEnabled()) void import('./account').then((m) => m.start({ store, bus, clock, ui }))`.

### 5.3 Sync model

**Unit: the whole garden document, versioned by a server revision.**
- The server keeps one row per account: `{ revision, schema_version, doc }`.
- The client keeps `base`, the last document it agreed with the server, and its revision.
- To sync:
  1. **Pull:** `GET /v1/garden` with `If-None-Match: <revision>`. A 304 means nothing changed.
     Otherwise, merge: `next = mergeGardens(base, local, remote)`, apply `next` locally, and
     `base = remote`.
  2. **Push** if `next ≠ base`: `PUT /v1/garden` with `If-Match: <revision>`. On 200, `base =
     next`. On 412 (someone pushed first), the response carries the current document. Merge again
     and retry (at most 3 times, then back off).
- The server does compare-and-swap only, so every conflict is resolved once, in the client that
  lost the race, and all devices converge. The merge need not be symmetric.

| Option | Why not chosen |
|---|---|
| Last writer wins on the whole document | loses a device's offline study, which is exactly what must never happen |
| Replaying actions from both devices | replayed actions turn into no-ops: a slot held on one device makes the other's `session/start` invalid, and that session and its minutes vanish |
| Per-record CRDT with tombstones | right for real-time collaboration, but it needs tombstones and per-field clocks everywhere, plus a server that understands records. More than one person's garden needs |
| **3-way merge with compare-and-swap** | the server is one row and one `UPDATE … WHERE revision = $n`; deletions come free from the base; the merge is a pure function over `GardenState`, unit-testable with seeded random scenarios |

**Size.** A log entry is about 400 bytes. Two sessions a day for 3 years is about 2,200 entries,
roughly 900 KB raw and roughly 100 KB gzipped *(estimate)*. Bodies are gzipped (`CompressionStream`
in the browser, a Fastify content parser on the server).
- **Above 512 KB gzipped**, the plan is re-opened: the log would move to yearly chunks (§8.4).
- **Size cap:** the server refuses documents over 4 MB raw (413).

**Merge rules (`src/core/merge.ts`, `mergeGardens(base, local, remote, world)`)**: 3-way per
field and per id. "Changed" means different from `base`. "Both changed" means each side differs
from `base` and from the other.

| Part | Key | Rule |
|---|---|---|
| `log` | id | union. Both renamed: local's name wins. An id that is in the log on one side and in progress on the other is **ended** (terminal beats in progress) |
| in-progress sessions (`session` + `waiting`) | id | 3-way by id; dropped where the other side ended it (it is in that side's log) or where one side removed it and the other did not change it. Both changed: the copy with the later `activeSince`, then the later `pausedAt`, wins |
| the active session | — | after the merge, among those still in progress, the one with the latest `activeSince` is active. Any other that is running is paused at that `activeSince`, which is the same thing `session/start` and `session/switch` do on one device. The rest wait |
| more than 3 in progress | — | kept (never ended for being over the cap); validation accepts up to 9 after a merge; `canStartSession` is false until fewer than 3 remain |
| two seedlings in one spot | — | the later-started one moves to the first free compatible spot of that garden (in slot list order, via `world`). If there is none, it is marked `unplaced`: it keeps growing and counting, it is not drawn, and when it completes it goes straight to the herbarium. This can only happen with a habitat of very few spots, for example the lotus's two pool spots |
| `plants` | id | 3-way by id: added on either side kept, removed (pressed) on either side removed. Then spots are made unique: where two plants share `(sceneryId, slotId)`, the newer `completedAt` stays and the other is pressed with `removedAt` = the newer's `completedAt` |
| `pressed` | id (new in v5) | union; deletion never happens |
| `stats` | each counter | `base + (local − base) + (remote − base)` |
| `faunaSeen`, `tips` | value / key | union |
| `schedules` | id | 3-way by id. Both changed: local's rule wins; `notes` are merged per date, with local winning a date both changed |
| `settings` | each field | 3-way. Both changed: local wins. `notifications` is **device-local**: never taken from remote |
| `scenery` (garden on view) | — | **device-local**: always local's |
| `createdAt` | — | the earlier |
| `version` | — | all three must be the client's version, or there is no merge (see versions) |

Every invariant that `validateState` checks must hold for the merge result. A property test
checks this, along with "no log entry lost", "focused minutes of the log never shrink", "stats
equal the sum of deltas" and "merge is idempotent: `merge(b, x, x) = x`".

**Schema v5 (U1).** Three additions, all filled by migration:
- `PressedFlower.id`: the pressed plant's id. Older flowers get
  `pressed-<speciesId>-<seed>-<removedAt>`, the same on every device.
- `ActiveSession.activeSince`: set on start, switch and resume. Migrated sessions get `startedAt`
  if waiting, or `startedAt + pausedTotalMs` if running (any value ≤ now works).
- `ActiveSession.unplaced?: true`.
The storage key stays `studysprout:v1`.

**When to sync:**
- at boot, once the garden has painted;
- 5 s after any store change (debounced);
- when the tab becomes visible, and on the `online` event;
- every 2 minutes while visible (30 since ADR 0420).
Failures back off exponentially from 5 s to 5 min. A push on `pagehide` is tried with `fetch(…,
{ keepalive: true })` only if the body is under 60 KB, the keepalive limit. Otherwise the next
open pushes; the local copy is already saved.

**Applying a merge.** The merged state goes into the store with a new action `sync/apply` (like
`state/replace`, but the controller and UI treat it as an outside change). Planting animations and
the camera glide must not fire for plants that arrived from another device. The plant system already
rebuilds from state on replace, and U7 checks the rest. Before any merge that changes
in-progress sessions or removes plants, the previous local document is kept as
`studysprout:backup:<ts>` (the last 3). This is cheap insurance against a merge bug.

**Several tabs.**
- Only one tab syncs, holding the Web Lock `studysprout-sync` (`navigator.locks`).
- Every tab listens to the `storage` event and adopts the other tab's saved document with the
  same 3-way merge (base = the document it last adopted or saved).
- This also fixes today's silent overwrite between tabs.

**Clocks.** Session times are device wall-clock milliseconds, as today. Skew between devices only
matters for "which session became active last" when two activations are within the skew of each
other, and either answer is acceptable. The server's `Date` header gives the skew. Above 5 minutes,
the sheet notes *"This device's clock is 7 minutes off."*. Nothing is corrected silently.

**Versions across client and server.**
- The server validates with the newest core it was built with and accepts documents with
  `version ≤` its own.
- **Release order for a schema bump: server first, then the client.** U12 records this as a rule
  in ARCHITECTURE.
- A client whose schema is **older** than the server document's gets the document and cannot read
  it. It does not merge or push (`409 client-outdated` if it tries), keeps working locally, shows
  *"A newer Study Sprout is ready"* and asks the service worker to update. After the reload it
  migrates its local document and merges.
- A newer client pushing to a server document with an older version is normal. The client
  migrates the pulled document first (the existing `migrate()`).

**Visit snapshots (U14).**
- `visitSnapshot(state)` in `src/core/visit.ts` produces
  `{ v: 1, gardens: [{ sceneryId, plants: [{ speciesId, slotId, seed, bloomed: 'YYYY-MM' }] }] }`.
  Plant ids are replaced by their index, because ids encode creation times.
- It is an allow-list: a test fills every string field of a random garden with a marker and checks
  the marker never appears in the snapshot JSON.
- The server stores the snapshot on each garden write, adds the display name when serving it, and
  returns it only to friends of a visible garden.
- The client validates it again with its own reader (never trusting the server or another
  client's shape) and builds the visit state.

### 5.4 The server
- **Stack:** Node 24, Fastify 5, hand-written SQL, `pg` in production. No ORM. Migrations are
  numbered `.sql` files applied by a 30-line runner at start, inside a transaction, recorded in
  `schema_migrations`.
- **`Db` interface:** `query(sql, params)` and `tx(fn)`. It has two adapters:
  - `pg` (a `Pool`);
  - **PGlite** (`@electric-sql/pglite`), Postgres compiled to WASM, in-process, in memory or in a
    folder.
- **Why PGlite rather than Docker:** the owner's laptop is short on disk and CPU, and PGlite is
  real Postgres, so the SQL is the same. It handles a single connection, which is fine for tests
  and local development. Production uses real Postgres.
- **Layout:** `server/src/{main,app,config,db,migrate}.ts`, `server/src/routes/*.ts`,
  `server/migrations/NNN-*.sql`, `server/src/**/*.test.ts`, and `server/tsconfig.json` (Node
  libraries only).
- **Running:**
  - `npm run server:dev` runs `tsx watch server/src/main.ts` with `DATABASE_URL=pglite:./.data/dev`
    (gitignored) on port 8787.
  - `npm run server:build` bundles with esbuild, which Vite already ships, into
    `server/dist/server.mjs`.
  - Production: `node server/dist/server.mjs` with `DATABASE_URL=postgres://…`.
- **Tests:** Vitest's `include` gains `server/**/*.test.ts`. Each file gets a fresh in-memory
  PGlite with migrations applied *(startup time to measure in U2; budget ≤ 1.5 s a file)*. Routes
  are called with Fastify's `inject()`, so no port is opened.
- **New dependencies (server only, never in the client bundle):** `fastify`, `@fastify/cors`,
  `@fastify/rate-limit`, `pg`, an Argon2id implementation, and `@electric-sql/pglite` (dev).
  For Argon2id, pick a prebuilt native package or a WASM one in U4, with no node-gyp.
  The client gains a small QR encoder (lazy chunk, U15).

### 5.5 Data model (Postgres; `server/migrations/001-…`)
```sql
create table accounts (
  id            uuid primary key,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  claimed_at    timestamptz,
  username      text,            -- lower-cased, unique when set; never shown to others
  password_hash text,            -- Argon2id PHC string
  key_hash      text,            -- garden key, Argon2id
  display_name  text,
  friend_code   text not null unique,
  visibility    text not null default 'friends' check (visibility in ('friends','private'))
);
create unique index accounts_username on accounts (username) where username is not null;
create index accounts_unclaimed_idle on accounts (last_seen_at) where claimed_at is null;

create table devices (
  id           uuid primary key,
  account_id   uuid not null references accounts on delete cascade,
  token_hash   bytea not null unique,   -- sha-256 of the 256-bit token
  name         text not null,           -- "Chrome on Mac", from the user agent, coarse
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index devices_account on devices (account_id);

create table gardens (
  account_id     uuid primary key references accounts on delete cascade,
  revision       bigint not null,
  schema_version int not null,
  doc            jsonb not null,
  snapshot       jsonb not null,        -- visit snapshot, derived on write
  size_bytes     int not null,
  updated_at     timestamptz not null default now()
);

create table pairings (                  -- "add a device" codes, 10 min, single use
  code_hash  bytea primary key, poll_hash bytea not null unique,
  account_id uuid references accounts on delete cascade,   -- set on approval
  device_name text not null, expires_at timestamptz not null, approved_at timestamptz,
  collected_at timestamptz                                   -- the token is handed out once
);

create table friend_requests (
  id uuid primary key, from_id uuid not null references accounts on delete cascade,
  to_id uuid not null references accounts on delete cascade,
  created_at timestamptz not null default now(), unique (from_id, to_id)
);
create index friend_requests_to on friend_requests (to_id);

create table friendships (               -- one row per pair, a_id < b_id
  a_id uuid not null references accounts on delete cascade,
  b_id uuid not null references accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a_id, b_id), check (a_id < b_id)
);
create index friendships_b on friendships (b_id);

create table invites (
  token_hash bytea primary key, account_id uuid not null references accounts on delete cascade,
  expires_at timestamptz not null, used_at timestamptz
);
create table blocks (
  blocker_id uuid references accounts on delete cascade,
  blocked_id uuid references accounts on delete cascade,
  created_at timestamptz not null default now(), primary key (blocker_id, blocked_id)
);
create table reports (
  id uuid primary key, reporter_id uuid references accounts on delete set null,
  reported_id uuid references accounts on delete cascade, kind text not null check (kind = 'name'),
  created_at timestamptz not null default now(), resolved_at timestamptz
);
```
- Only hashes of secrets are stored (tokens, codes and invites as SHA-256; passwords and keys as
  Argon2id).
- No IP addresses or emails are stored. Rate limits live in memory (single instance).

### 5.6 API (`/v1`, JSON; errors are `{ error: code, message }`)

| Route | Auth | Body → result | Errors |
|---|---|---|---|
| `POST /accounts` | — | `{ deviceName }` → `{ accountId, deviceId, token }` (unnamed) | 429 |
| `POST /accounts/claim` | device | `{ username, password }` → `{ gardenKey }` | 409 `username-taken`, 409 `already-named`, 422 `weak-password` / `bad-username` |
| `POST /sessions` | — | `{ username, password \| gardenKey, deviceName }` → `{ accountId, deviceId, token }` | 401 `bad-credentials` (one message for both), 429 |
| `POST /sessions/recover` | — | `{ username, gardenKey, newPassword, deviceName }` → token + new `gardenKey` | 401, 422, 429 |
| `DELETE /sessions/current` | device | sign out this device | — |
| `GET /devices` · `DELETE /devices/:id` | device | list; sign another device out | 404 |
| `POST /pairings` | — | `{ deviceName }` → `{ code, pollToken, expiresAt }` (shown by the new device) | 429 |
| `GET /pairings/:pollToken` | — | `{ status: 'waiting' }` or `{ status: 'approved', accountId, deviceId, token }` (once) | 404 / 410 expired |
| `POST /pairings/approve` | device (named) | `{ code }` → `{ deviceName }` | 404 (one message for unknown and expired), 429 |
| `GET /me` · `PATCH /me` | device | `{ accountId, named, username, displayName, friendCode, visibility }`; patch `displayName`, `visibility`, `newFriendCode: true` | 422 `bad-name` |
| `PUT /me/password` | device | `{ current?, next }` | 401, 422 |
| `POST /me/garden-key` | device | `{ password }` → `{ gardenKey }` (replaces) | 401 |
| `DELETE /me` | device | `{ password \| gardenKey }` → 204 | 401 |
| `GET /me/export` | device | everything kept about the account (JSON) | — |
| `GET /garden` | device | `If-None-Match: <rev>` → 200 `{ revision, schemaVersion, doc }` (ETag) or 304; 404 before the first push | — |
| `PUT /garden` | device | `If-Match: <rev>` (or `*` for the first), `{ schemaVersion, doc }`, gzip allowed → `{ revision }` | 412 `{ revision, schemaVersion, doc }`, 409 `client-outdated`, 422 `invalid` (with path), 413 |
| `GET /friends` | named | `{ friends: [{ id, displayName, since, gardens, plants }], incoming: [{ id, displayName }], outgoing: [...], invites: [...] }` | — |
| `POST /friends/requests` | named | `{ code }` → 201 | 404 `no-such-code`, 409 `already`, 422 `limit`, 429. A block in either direction looks like 201 (nothing sent) |
| `POST /friends/requests/:id/accept` · `DELETE /friends/requests/:id` | named | accept, or decline/withdraw | 404 |
| `POST /invites` · `DELETE /invites/:id` | named | `→ { url, expiresAt }` | 422 `limit` |
| `POST /invites/:token/accept` | named | `→ { friend }` | 410 used/expired (one message), 409 `already` |
| `DELETE /friends/:id` · `POST /blocks` · `DELETE /blocks/:id` · `POST /reports` | named | remove, block, unblock, report a name | 404 |
| `GET /friends/:id/garden` | named | the visit snapshot with `displayName` | 403 `resting` (private, or not friends: one answer), 404 |
| `GET /health` | — | `{ ok, version }` | — |

The device is identified by `Authorization: Bearer <token>`, and every request updates the
device's `last_seen_at` (at most once an hour). "Named" means the account has been named. Phase D
adds `PUT /me/presence` and `POST /friends/:id/water`.

### 5.7 Auth and security
- **Passwords:** 8 to 128 characters, no composition rules, and a check against a list of common
  passwords (NIST SP 800-63B style). Hashed with **Argon2id at OWASP's floor or above** (19 MiB,
  2 iterations, parallelism 1) *(verify against the live cheat sheet in U4)*. The garden key is
  six words from the same 1,000-word list (about 60 bits), hashed the same way.
- **Tokens, not cookies.**
  - **The problem:** the site (`<owner>.github.io`) and the API are different sites. Cross-site
    cookies are blocked by Safari and optional in Chrome.
  - **The token:** each device gets a random 256-bit token, stored in `localStorage`. The server
    keeps only its SHA-256. It does not expire while in use and is revoked by sign-out, from
    another device, or by a password change ("sign out other devices": yes by default).
  - **No CSRF:** a bearer token is not an ambient credential, so cross-site request forgery does
    not apply.
  - **XSS:** stealing the token would take a script injection. The app loads no third-party
    scripts and puts user text in the DOM only as text (`h()` builds text nodes). U6 adds a CSP
    `<meta>` (`default-src 'self'; connect-src 'self' <api>`), measured against the build.
- **CORS:** allow exactly the Pages origin, plus `http://127.0.0.1:*` when not in production.
  Methods GET, PUT, POST, PATCH and DELETE; headers `Authorization`, `Content-Type`,
  `Content-Encoding`, `If-Match` and `If-None-Match`; `Access-Control-Max-Age: 7200` (Chrome's
  cap).
- **Rate limits** (in memory, per instance):

  | What | Limit | Note |
  |---|---|---|
  | account creation | 60/h per IP | a classroom shares one IP |
  | sign-in and recovery | 10 per 15 min per username, 30 per 15 min per IP | |
  | pairing approvals | 10/h per account | |
  | code lookups | 30/h per account | |
  | everything else | 300/min per device | |

  Over the limit, the answer is `429` with `Retry-After` and the copy *"Too many tries. Try again
  in a few minutes."*.
- **Passkeys later.** A passkey is bound to a relying-party domain, which would be
  `<owner>.github.io` today. Moving to a custom domain would orphan every passkey, so they wait
  until the owner settles the domain (phase D task).
- **Before public release:** a security review task (U19).

### 5.8 Integrity and abuse
- **Study time can be faked.** Anyone can edit their own `localStorage` today, and that will stay
  true. It harms nobody as long as nothing compares users: no leaderboards, no "most minutes", no
  rewards from others. This plan adds none.
- **What the server enforces:** the shape (core's `validateState`: species ids, slots per garden,
  one plant per spot), the size (4 MB) and the rate. A lush fake garden is a pretty garden.
- **Abuse surface:**
  - display names (blocklist, report, block);
  - friend requests from strangers who know a code (acceptance, block, *New code*);
  - account-creation floods (rate limit, plus garbage collection of idle unnamed accounts).
- **Visits** cannot be used to probe a stranger: `GET /friends/:id/garden` gives the same 403 for
  "not friends" and "resting".

### 5.9 Privacy and data rights
- **Kept:** the sign-in name, password and key hashes, the display name, the garden document
  (including task names, which only the owner's devices see), device names (coarse), timestamps
  and friend links. **Not kept:** email, real names, age, location, IP addresses (beyond the
  in-memory rate limits), analytics. Logs carry no bodies and no tokens.
- **Export:** today's *Export garden* stays. *Download everything we keep* (`GET /me/export`) adds
  the account, devices and friends.
- **Deletion:** immediate and complete (§2.10). Unnamed accounts idle for 13 months are removed.
- **Minors:** the design keeps exposure low: no search, no public profiles, no messages, no
  photos, friends-only by default, and the display name visible only to accepted friends.
  Whether a friends feature needs an age line or parental consent in the owner's markets (COPPA
  in the US, the GDPR's age of digital consent in the EU) is **a legal question for the owner
  before friends go public**. This plan is not legal advice. Until then, friends can ship behind
  the flag.
- **Region:** an EU region for the host and database (GDPR, and probably where the owner is).

### 5.10 Cost
- **Storage:** about 100 KB a garden gives about 100 MB per 1,000 users, which fits a free
  Postgres tier *(Neon's free tier is about 0.5 GB, verify)*.
- **Traffic:** with 1,000 active users, mostly cheap 304 pulls (every 2 min while visible) and a
  few pushes a day, that is roughly 70k requests a day. One small instance handles that easily.
- **Hosting:** about $5–10 a month for an always-on instance. The free tiers that spin down work
  for a beta, because the app is offline-first and only friends and visits wait for the cold
  start.
- **CI:** about 3–5 more minutes per run (§7).

---

## 6. Hosting and release

### 6.1 Where the API could run (owner step, later)
GitHub Pages serves only static files, so the API needs a host. Everything until release runs on
a developer machine and in CI.

| Option | Shape | Rough cost *(verify at the time)* | Notes |
|---|---|---|---|
| Render web service + Neon Postgres | managed container + serverless Postgres | free for a beta (spins down after ~15 min, cold start of 30 s or more); ~$7/mo always-on | simplest; the cold start only delays friends and visits |
| Fly.io machine + Neon Postgres | small VM, always on | ~$2–6/mo; new accounts get a trial, not a free tier | close to users; EU regions |
| Railway | container + Postgres | ~$5/mo plan | one bill for both |
| A small VPS (e.g. Hetzner, ~€4/mo) | Node + Postgres on one box | cheapest always-on | the owner runs updates and backups; the most work |

**Recommendation:** one always-on small container in an EU region (Fly.io or Render's paid tier)
with a managed Postgres (Neon) that has point-in-time recovery: about $7–10 a month. Optionally,
a domain with `app.` and `api.` subdomains. A Render free instance with Neon free is fine for a
closed beta. Deploys come from a GitHub Actions job (U20) that builds `server/dist`, runs the
migrations and deploys, using a host token kept as a repository secret.

### 6.2 Invisible until released
- **Build time:** `VITE_API_URL`. Pages builds have it empty until the owner sets the repository
  variable, and then `src/account/**` is not even in the bundle (a dynamic import behind
  `import.meta.env.VITE_API_URL`).
- **Run time:** until released, the account code runs only with `?accounts`. The owner can try it
  on the live site, and e2e uses `?dev&accounts&api=http://127.0.0.1:<port>`.
- **Release:** set `ACCOUNTS_RELEASED = true` in `src/account/flags.ts`, the same pattern as a
  scenery's `available()`.
- **Migration on release:** none. Existing gardens get their silent account at their next finished
  session, and the naming tip after that.

### 6.3 When the server is unreachable
Nothing in the garden, timer, calendar or local data waits on the network. Account calls time out
after 8 s and back off. The sheet shows the waiting line (§2.7), and Friends says it needs a
connection. If the API is retired, the flag goes off and every device keeps its full local garden.
This is the strongest reason for local-first.

---

## 7. Testing

| Layer | What | How |
|---|---|---|
| Vitest, core | schema v5 migration and validation; `mergeGardens` rules one by one; **property tests**: seeded random action sequences on 2–3 replicas from a shared base, merged in random orders, checked against invariants (no log entry lost, focused minutes never shrink, stats = base + deltas, one active session, one plant and one seedling per spot, validation passes, idempotent); `visitSnapshot` allow-list (marker strings never leak) | the project's `createRng`, no new library; the replicas use the real reducer with a fixture world |
| Vitest, client | API client (timeouts, error mapping, gzip); sync engine with a fake transport and a manual clock: pull/merge/push, 412 retry, backoff, outdated client, `storage`-event adoption, Web Lock fallback | `createManualClock`, fake `fetch`, fake IndexedDB (a small in-memory adapter behind `sync-meta`) |
| Vitest, server | every route through `app.inject()` against PGlite in memory with migrations applied; a table-driven test that every non-public route answers 401 without a token; rate limits; CAS under two concurrent PUTs; snapshot visibility (friend, not friend, private give the same 403); deletion cascades; unnamed-account garbage collection | fresh PGlite per file; `vi.useFakeTimers` only for rate-limit windows |
| Playwright | claim; second device by code and by password; combining a device garden; offline then online (`context.setOffline`); two devices racing a session; sign out; friend by code and by invite link; visit and go home with a session running; private garden | a `webServer` array: Vite preview plus `node server/dist/server.mjs` with `DATABASE_URL=pglite:memory` on `E2E_API_PORT`; **two devices = two browser contexts** (separate storage) in one browser; two users = two contexts with different accounts; readiness through `sprout.account.settled()` (never sleeping) |
| Shots | the sheet, the Friends section, the visit label | `npm run shots` with `?accounts` |

- **CI:** server tests join `npm test`, adding about 30–60 s *(measure)*. The accounts e2e specs,
  about 15 tests and 3–4 minutes, spread across the existing three shards. The API server builds
  once per shard (seconds). No Postgres service is needed in CI.
- **Locally:** run only the specs touched, under one headless Chrome, as now. PGlite adds a few
  MB on disk.

---

## 8. The work split: phase 16

### 8.1 Tasks
Classes: **design** means hard design or contract work (a strong model); **routine** means it
follows a written contract.

| # | Task | Owned paths | Depends on | Size | Class |
|---|---|---|---|---|---|
| U1 | Schema v5: `PressedFlower.id`, `ActiveSession.activeSince`, `unplaced?`; migration v4→v5; validation (up to 9 in progress after a merge); the controller sets `activeSince` | `src/core/{state,persistence,controller}.ts`, `src/core/migration-v5.test.ts`, related tests, ARCHITECTURE › State and Persistence | — | M | design |
| U2 | Server skeleton: Fastify app, config, `Db` with pg and PGlite adapters, migration runner, `GET /health`, CORS, Vitest include, `server/tsconfig.json` (no DOM, compiles `src/core`), npm scripts, CI | `server/**`, `package.json`, `vite.config.ts` (test include only), `.github/workflows/ci.yml`, `.gitignore`, `docs/systems/server.md` | — | M | routine |
| U3 | `mergeGardens(base, local, remote, world)` and its property tests | `src/core/merge.ts`, `src/core/merge*.test.ts`, `docs/systems/sync.md` | U1 | L | design |
| U4 | Accounts and auth API: create, claim, sessions, recovery, devices, password, garden key, delete, export; Argon2id; tokens; rate limits | `server/src/{auth,routes/accounts,routes/sessions}*`, `server/migrations/001-*` | U2 | L | design |
| U5 | Garden API: GET/PUT with CAS, gzip, validation by core, size cap, schema gating, snapshot column (filled by U14 later; empty for now) | `server/src/routes/garden*`, `server/migrations/002-*` | U2, U1 | M | routine |
| U6 | Client account layer: flags, API client, account store, `sprout.account` debug, CSP meta, `main.ts` (≤ 3 lines) | `src/account/{flags,api,account-store,debug}.ts`, `index.html` (CSP), `src/main.ts` | U4 (contract) | M | routine |
| U7 | Sync engine: triggers, IndexedDB base, CAS loop with merge, `sync/apply`, backups before risky merges, Web Lock, `storage` adoption, status signal | `src/account/{sync,sync-meta}.ts`, `src/core/state.ts` (the `sync/apply` action only) | U3, U5, U6 | L | design |
| U8 | E2E harness: API in Playwright's `webServer`, `E2E_API_PORT`, two-context helpers, `calmUiMotion` reuse; a first spec (silent account plus sync between two contexts) | `playwright.config.ts`, `tests/e2e/accounts-helpers.ts`, `tests/e2e/accounts-sync.spec.ts` | U5, U6 | M | routine |
| U9 | The "Garden & sign-in" sheet: status line, name your garden, garden key, sign in, change password, signed-in devices, sign out, delete, keep on this device only | `src/ui/garden-data.ts` → `src/ui/account-sheet*.ts`, `src/ui/tools.ts` (entry text), `tests/e2e/accounts-sheet.spec.ts` | U6, U7 | M | routine |
| U10 | Adding a device by code or QR: pairing API and both sides of the UI; the QR encoder (lazy) | `server/src/routes/pairings*`, `server/migrations/003-*`, `src/account/pairing.ts`, `src/ui/pairing*.ts`, `tests/e2e/accounts-pairing.spec.ts` | U4, U9 | M | routine |
| U11 | First-run flows: silent creation at the first finished session, the naming tip, combine or keep only (with backup), sign out with unsynced changes, `401 unknown-device` re-registration | `src/account/lifecycle.ts`, `src/core/tips.ts` (one tip), `tests/e2e/accounts-flows.spec.ts` | U7, U9 | M | design |
| U12 | Acceptance A and docs: SPEC (§9 Persistence, Non-goals, a new §14 Accounts), ARCHITECTURE (account layer, sync, schema release order), `docs/systems/{accounts,sync,server}.md`, TESTING matrix, the ADR index | `docs/**`, `tests/**` gaps | U1–U11 | M | routine |
| U13 | Friends API: display name, friend codes (word list), requests, invites, remove, block, report, limits, `GET /friends` | `server/src/routes/friends*`, `server/src/words.ts`, `server/migrations/004-*` | U4 | L | design |
| U14 | Visit snapshot: `visitSnapshot`, `readSnapshot`, `snapshotToState` in core; the server derives it on each PUT and serves `GET /friends/:id/garden` | `src/core/visit*.ts`, `server/src/routes/visit*`, the U5 route's write path (one call) | U5, U13 | M | design |
| U15 | The Friends dock section: list, requests, add by code, invite (share sheet, copy, QR), your code and *New code*, display name, visibility, remove, block, report | `src/ui/friends*.ts`, `src/account/friends.ts`, `src/ui/index.ts` (one `addSection`), `tests/e2e/friends.spec.ts` | U13, U9 | L | routine |
| U16 | View store: a spike (one day), then the build. Garden systems read a switchable store; a filtered bus during visits; the scenery host inside a visit. Decides in its devlog whether the `?visit=` boot mode fallback is needed | `src/render/view-store.ts`, `src/main.ts` (a few lines), `src/scenery/host.ts`, `src/plants/system.ts` (bus filter only) | U14 (types) | L | design |
| U17 | Visit UI: Visit from Friends, the stage label, Go home and `Esc`, the Visiting dock section, guest plant cards, Start studying goes home first | `src/ui/visit*.ts`, `src/ui/plant-card.ts` (guest mode), `src/ui/stage.ts` (label), `tests/e2e/visit.spec.ts` | U15, U16 | M | routine |
| U18 | Acceptance B and C: friends and visits in SPEC, ARCHITECTURE and systems docs, the TESTING matrix, shots of the section and a visit at four times of day | `docs/**`, `tests/**` gaps | U13–U17 | M | routine |
| U19 | Security review before release: auth, tokens, CORS, CSP, rate limits, snapshot leaks, deletion; fix or file | read-only, then small fixes in `server/**`, `src/account/**` | U12, U18 | M | design |
| U20 | Deploy job (after the owner picks a host): build the server, run migrations, deploy; `VITE_API_URL` in the Pages build | `.github/workflows/server.yml`, `pages.yml` (one variable) | owner step H1 | S | routine |
| U21 | Phase D: "studying now" (opt-in presence) | `server/src/routes/presence*`, `src/ui/friends*`, the visit seedling | U18 | M | design |
| U22 | Phase D: watering a friend's plant | `server/src/routes/water*`, `src/ui/visit*`, the quiet line | U18 | M | design |
| U23 | Phase D: passkeys (after the domain is settled) | `server/src/auth*`, `src/account/*`, sheet | U19, a domain | L | design |
| H1 | **Owner:** choose a host and a database (and a domain, optional), create the accounts, add the secrets; privacy page and age wording; release go-ahead | — | — | — | owner |

**Running two at a time:** U1 ∥ U2 → U3 ∥ U4 → U5 ∥ U6 → U7 ∥ U13 → U8 ∥ U14 → U9 ∥ U16
→ U10 ∥ U15 → U11 ∥ U17 → U12 → U18 → U19.
- No pair shares files.
- `src/main.ts` is touched by U6 and U16 only, a few lines each.
- `server/migrations/` files are numbered per task, so they never collide.

### 8.2 The first three tasks, ready to hand over

**U1 — Schema v5 for sync.**
- **Purpose:** give every record that merging needs a stable identity and an order. Nothing
  visible changes.
- **Files:**
  - `src/core/state.ts`: types, `STATE_VERSION = 5`, reducers that set `activeSince`, the
    `PressedFlower` id on press;
  - `src/core/persistence.ts`: `migrateV4toV5`, `MIGRATIONS[4]`, readers;
  - `src/core/controller.ts`, only if an action needs a new field;
  - tests `src/core/migration-v5.test.ts`, plus updates to `state.test.ts`,
    `persistence.test.ts`, `reducer.test.ts`, `parallel.test.ts` and `fixtures/`;
  - `docs/ARCHITECTURE.md` › State and Persistence (also fixes the stale two-id `SceneryId`
    line);
  - `docs/systems/core.md`;
  - ADR 0402.
- **Contract:**
  - `PressedFlower.id: string`. On press it is the pressed plant's id. On migration it is
    `pressed-${speciesId}-${seed}-${removedAt}`; if that collides, `-2`, `-3` are added in list
    order (deterministic). Unique across `pressed` (validated).
  - `ActiveSession.activeSince: number`:
    - set to `now` by `session/start` (the new one), `session/switch` (the one switched to) and
      `session/resume`;
    - unchanged by pause; the session pushed into waiting keeps its value;
    - migration: `startedAt + pausedTotalMs` when running (clamped to ≤ `pausedAt ?? now`), else
      `startedAt`.
  - `ActiveSession.unplaced?: true`:
    - read and written;
    - such a session holds no spot: `heldSlotIds` and the one-seedling-per-spot check ignore it;
    - on `session/complete` its plant goes straight to `pressed`;
    - the reducer never sets it (only the merge does).
  - The validation cap for sessions in progress rises to `MAX_SESSIONS * 3` (9). `canStartSession`
    keeps requiring fewer than `MAX_SESSIONS`. The key stays `studysprout:v1`. A v4 export
    imports. A v1–v3 document chains to v5.
- **Tests:**
  - migration of real v3 and v4 fixture documents (the existing `fixtures/`);
  - ids are deterministic and unique;
  - `activeSince` across start, switch, pause and resume;
  - an `unplaced` session completes into the herbarium and holds no spot;
  - 4–9 sessions in progress validate, and `canStartSession` is false;
  - the existing suites stay green.
- **Done when:** typecheck, `npm test` and the full e2e pass; ARCHITECTURE and core.md are
  updated in the same commit as the contract; ADR 0402 is written and indexed; devlog done.

**U2 — Server skeleton.**
- **Purpose:** a running, tested API process with a real Postgres engine and no Docker, so that
  U4 and U5 only add routes.
- **Files:**
  - `server/src/main.ts`: reads config, migrates, listens.
  - `server/src/app.ts`: `buildApp({ db, config })` returns a Fastify instance, for `inject()`.
  - `server/src/config.ts`: `PORT` (8787), `DATABASE_URL` (`pglite:memory`,
    `pglite:<dir>`, `postgres://…`) and `ALLOWED_ORIGINS`; fails fast on bad values.
  - `server/src/db.ts`: `interface Db { query<T>(sql, params?): Promise<{ rows: T[] }>;
    tx<T>(fn: (db: Db) => Promise<T>): Promise<T>; close() }`, with `pgDb(url)` and
    `pgliteDb(dir?)`.
  - `server/src/migrate.ts`: applies `server/migrations/*.sql` in order, each in a transaction,
    recorded in `schema_migrations(id, applied_at)`.
  - `server/migrations/000-init.sql`: just `schema_migrations`.
  - `server/src/routes/health.ts`: `GET /v1/health` returns `{ ok: true, version }`.
  - CORS via `@fastify/cors`, with an origin allow-list.
  - `server/tsconfig.json`: `lib: ["ES2022"]`, `types: ["node"]`; includes `server/src` and
    `src/core` (proves core is Node-safe; if it is not, list the offenders in the devlog and stop
    rather than edit core).
  - `package.json`:
    - scripts `server:dev` (`tsx watch`), `server:build` (esbuild bundle to
      `server/dist/server.mjs`) and `server:start`;
    - `typecheck` also runs `tsc -p server`;
    - dependencies `fastify`, `@fastify/cors`, `pg`, plus `@electric-sql/pglite` and `@types/pg`
      as dev.
  - `vite.config.ts`: `test.include` adds `server/**/*.test.ts`.
  - `.gitignore`: `.data/`, `server/dist/`.
  - `docs/systems/server.md`: how to run it, the environment variables, the `Db` contract.
  - ADR 0405.
- **Tests:**
  - `app.inject` health returns 200;
  - a CORS preflight from an allowed origin passes and from another origin is refused;
  - migrations apply on a fresh PGlite and are idempotent on a second run;
  - `tx` rolls back on a throw;
  - the `pg` adapter compiles (no live Postgres in CI);
  - measure and record the PGlite start time per test file.
- **Done when:**
  - `npm run server:dev` answers health locally;
  - `npm run server:build && node server/dist/server.mjs` with `pglite:memory` answers health;
  - typecheck, `npm test` and CI are green;
  - no change to `src/`;
  - devlog done.

**U3 — The merge.**
- **Purpose:** the pure heart of sync. Two copies of one garden become one, with nothing lost or
  doubled.
- **Files:** `src/core/merge.ts`, `src/core/merge.test.ts` (rule by rule),
  `src/core/merge.property.test.ts` (random scenarios), `docs/systems/sync.md` (the merge
  section), and ADR 0403.
- **Contract:**
  - `mergeGardens(base: GardenState | null, local: GardenState, remote: GardenState, world:
    MergeWorld): { state: GardenState; changed: { local: boolean; remote: boolean }; notes:
    MergeNote[] }`.
  - `base` null means two independent gardens (the combine flow), with an empty base and
    `stats` added together.
  - `MergeWorld = Pick<ReducerWorld, 'getSpecies' | 'getSlot'> & { slotsOf(sceneryId): Slot[] }`
    is needed to re-home seedlings.
  - All three inputs are already migrated to the current version. Throws only on mismatched
    versions (programming error).
  - Rules exactly as §5.3's table. `notes` lists what the UI may mention: `rehomed`,
    `unplaced`, `pressedByMerge`, `pausedByMerge`.
- **Tests:**
  - every table row as an example test;
  - `merge(b, x, x) = x`;
  - `merge(b, b, r) = r` and `merge(b, l, b) = l`, apart from device-local fields;
  - the output passes `validateState`;
  - property runs: 500 seeded scenarios. Each takes a random base built by the real reducer,
    applies 1–30 random valid actions on each of two or three replicas (start, switch, pause,
    resume, water, complete by time, cancel, rename, schedule edits, settings, tips, fauna), and
    merges pairwise in random orders.
  - Invariants: every log id of every input is in the output; focused minutes in the log never
    shrink; stats equal base plus deltas; at most one active session; one plant and one placed
    seedling per spot; the output validates; with 3 replicas merged in any order, the log ids and
    stats agree.
- **Done when:** all of the above are green in under 20 s on the laptop with 3 workers, the doc
  and ADR are written, and the devlog is done. Owned paths only.

### 8.3 ADRs reserved: 0400–0429
| # | Title |
|---|---|
| 0400 | User gardens: a silent device account, named later (replaces phase 11's guest-first) |
| 0401 | Sync: the whole document, server revisions, 3-way merge in the client, compare-and-swap on the server |
| 0402 | Schema v5: pressed flower ids, `activeSince`, `unplaced` |
| 0403 | Merge rules |
| 0404 | Device-local fields (the garden on view, the notification permission) |
| 0405 | Server stack: Fastify, Postgres, hand-written SQL, PGlite for tests and development |
| 0406 | Auth: sign-in names, Argon2id, per-device bearer tokens, the garden key, no email |
| 0407 | CORS, CSP and rate limits |
| 0408 | Feature flags: `VITE_API_URL` and `?accounts` until release |
| 0409 | The sync engine: triggers, one syncing tab, the base in IndexedDB, backups before risky merges |
| 0410 | Schema versions across client and server: server first; outdated clients stop syncing |
| 0411 | Signing in on a device with its own garden: combine by default, always a backup |
| 0412 | Sign out and account deletion |
| 0413 | Adding a device by code or QR |
| 0414 | The unnamed-account lifecycle (created at the first finished session; 13 months idle) |
| 0415 | Friends: word codes, single-use invites, requests, 50 friends, block and report; no search, no messages |
| 0416 | What friends see; visibility; display names |
| 0417 | The visit snapshot: derived on the server, an allow-list, month precision |
| 0418 | Visits in the page through a view store (or the boot-mode fallback) |
| 0419 | Visit framing: guest label, the visitor's time of day |
| 0420 | Hosting (when the owner chooses) |
| 0421–0423 | Presence; watering; passkeys (phase D) |
| 0424–0429 | spare |

Devlogs: 241 is this plan; tasks take the next free numbers.

### 8.4 Risks, and what would make me stop and re-plan
1. **A merge bug loses study time.** This is the worst outcome, because the owner promised it never
   happens. The guards are the property tests (U3), the backups before risky merges (U7), and
   e2e with two racing devices (U8). **Stop** if a case appears where minutes cannot be kept
   without a different data model. The fallback is records with tombstones (§5.3, rejected
   option 3).
2. **The view store reaches into too many systems** (U16). **Stop** if the spike touches more
   than about 10 files outside `src/render` and the host. Then use the `?visit=` boot mode (a new
   tab, in-memory store, no saver). It is less smooth but safe.
3. **The document grows too large for whole-document sync**, or `localStorage` runs short. **Stop
   and re-plan** if a realistic heavy garden goes over 512 KB gzipped. Then split the log into
   yearly chunks, each with its own revision. Measure in U5 with `fill-history`.
4. **Self-built auth** is a security risk. Scope is kept small (no email, no OAuth), standard
   primitives are used, and U19 reviews before release.
5. **Legal questions about minors** may hold friends back from going public. That is an owner
   step. Accounts and sync do not depend on it.
6. **Contention on `src/main.ts` and `src/ui/index.ts`.** Changes there are kept to a few lines
   each and rebased.
7. **The owner vetoes the silent account.** Switching to guest-first only changes U11: no silent
   creation, and naming the garden creates the account. Nothing else moves.
8. **The chosen host cannot run a long-lived Node process with Postgres** (for example, only edge
   functions). Then re-plan the server adapter (U2's `Db` and `app.ts` survive; the rate limits
   move to the database).

---

## 9. Left out (on purpose)
- **Not in v1:**
  - email (sign-up, recovery, notifications), OAuth or "Sign in with …";
  - public profiles, search by name, "anyone with a link" gardens;
  - messages, comments, chat, free text beyond the display name;
  - leaderboards, comparisons, streaks, competitive numbers;
  - push notifications for friend requests (they appear in the section);
  - real-time channels (websockets); polling is enough.
- **Phase D:** presence, watering a friend's plant, passkeys.
- **Not planned:** shared study sessions.
- **Not in visits:**
  - pressed flowers (they carry task names and dates);
  - seedlings in progress (until presence);
  - the friend's own time of day.
- **Not built:**
  - an admin UI (moderation is a SQL script);
  - multiple languages;
  - server-side analytics;
  - an end-to-end encrypted garden. Server-derived snapshots need the server to read the plants.
    A privacy-first alternative (client-published snapshots, encrypted documents) is possible
    later at the cost of trusting clients' snapshots.

---

## Sources
1. OWASP Password Storage Cheat Sheet (Argon2id minimum: 19 MiB, 2 iterations, parallelism 1):
   https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
2. PGlite in Node tests (in-process WASM Postgres, one connection; Vitest and Prisma examples):
   https://makerkit.dev/blog/md/tutorials/unit-testing-prisma-vitest ·
   https://dev.to/benjamindaniel/how-to-test-your-nodejs-postgres-app-using-drizzle-pglite-4fb3 ·
   https://cdn.jsdelivr.net/npm/pglite-test@1.13.0/README.md
3. Free tiers and hosting prices (secondary, *verify* at the time):
   https://flaviocopes.com/hosting-free-tiers/ ·
   https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026 ·
   https://costbench.com/compare/render-vs-fly-io/ · https://neon.com/pricing
4. From memory, *(verify)* in the task that relies on it:
   - NIST SP 800-63B (length over composition, blocklists);
   - Safari's blocking of cross-site cookies;
   - the 64 KB `fetch` keepalive body limit;
   - Chrome's 2 h cap on `Access-Control-Max-Age`;
   - WebAuthn relying-party ids being bound to a domain.
