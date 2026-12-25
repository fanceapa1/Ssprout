# Accounts, friends and visits: the UX specification

For the three UI tasks (account, friends, visit). Decision: ADR 0425. It replaces the *interface* in `user-gardens.md`
§2.4–2.10, §2.12, §3 and §4.1; the server API, the sync engine and the lifecycle stay as they are. Copy in *italics* or
in a wireframe is exact. **Contracts (§10) are binding.**

## 1. Principles
1. **Where people look, in standard words** (§2): *Log in* / *Sign up* at the top right; then an avatar menu.
2. **One dialog, one job**: one title, one primary button (the only `.seal`), a close button.
3. **Feedback in place**: field errors at the field, action errors above the button, success as a toast after the dialog
   closes. Every error says what to do next.
4. **Nothing interrupts studying.** No dialog, toast or prompt appears by itself during an active session.
5. **Honest about limits**: no email means no reset link, said at sign-up before the code is shown.
6. **The look stays paper and ink** (ART_DIRECTION › UI style); only patterns and words change.

## 2. Vocabulary
| Old | New |
|---|---|
| Garden & sign-in | gone: *Log in* / *Sign up*, the account menu, *Settings*; *Garden data* keeps its own name |
| Name your garden · Keep my garden | *Create your account* · *Sign up* |
| Open my garden here · Sign in · Open my garden | *Log in* |
| Sign out · Signed-in devices | *Log out* · *Devices* |
| A sign-in name (only you see it) | *Username* |
| Garden key · I've kept it · Use my garden key instead | *Recovery code* · *I've saved my recovery code* · gone at login: *Forgot password?* covers it |
| Kept safe, in step · Unnamed garden | *Saved* · *guest* in docs and code; the person reads *not signed up* |
| Keep my garden on this device only / Keep a safe copy again | *Automatic backup* off / on |
| Delete my garden from the server | *Delete account* |
| Bring them together | *Combine both* |
| Not now (a request) · Go home · Garden friends | *Decline* · *Back to my garden* · *friends* |

Code identifiers and API fields (`gardenKey`, `claim`, `signIn`) keep their names. Write "log in" (verb), "login"
(noun); never "sign in". Say *this browser* for storage and *device* for the list of devices.

## 3. The account button and menu (owner: account)
In the stage's top right corner, right of the garden tools (`.menu` moves left by `--account-w`).

```
≥ 1100 px, guest    [mix][sound][timer][book][data][i]   Log in  [ Sign up ]
< 1100 px, guest    [mix][sound][book][data][i] [person]   -> menu
signed in, any width            … [i] (M)²                 -> menu
```
- On the paper page (ADR 0448) the corner ends the menu's row under the painting on a wide window, and the row over it on a
  phone. The words are ink on the page. Between 1100 and 1280 px a running timer leaves room for the person icon only.
- A guest holding an opened invite (§8) gets one more button at ≥ 1100 px, over the row, left of the garden's name:
  *Friend invite* with *!* on its corner, name *Open friend invite, needs your attention*. It stands
  over the row so the menu does not move. Below 1100 px the person button has
  the *!* and the menu the row, as for everyone.
- `Log in` and `Sign up` are words like the menu's, not the seal: Study owns the page's seal.
- Person icon: name *Account*. Avatar: 40 px disc in a 48 px target; name *Account: Mika*, plus *, 2 friend requests* or
  *, needs your attention*.
- Seven 48 px targets with 2 px gaps are 348 px, so one row fits 390 px. The quiet line sits under the row (`top: 72px`)
  at every width. Rests with the tools while studying (ADR 0180); inert during placement.
- The button fades in when its chunk has loaded; `--account-w` is reserved before, so nothing moves.

**Mark on the avatar**, one at a time: *!* when a choice or a reload is needed, else the number of incoming requests
(*9+* above nine). A numeral on a small ink slip, not a red dot (ADR 0194).

```
Signed in                          Guest, < 1100 px
┌────────────────────────────┐     ┌────────────────────────────┐
│ (M) Mika                   │     │ You're not signed up       │
│     mika.study             │     │ Backed up · only in this   │
│ Saved · 2 minutes ago      │     │ browser                    │
│────────────────────────────│     │────────────────────────────│
│ [Choose which garden…]   ! │     │ Sign up                    │
│ Profile                    │     │ Log in                     │
│ Friends                  2 │     └────────────────────────────┘
│ Settings                   │
│────────────────────────────│     Status lines: §7. The bracketed row
│ Log out                    │     exists only when it is needed.
└────────────────────────────┘
```
Without a display name, the first line is the username and the second is left out. 300 px wide, right edges aligned, at
most `100vw - 16px`. *Profile* opens Settings on its Profile tab.

## 4. Sign up, log in, reset (owner: account)
All are 460 px wide dialogs. Every password field has a *Show* / *Hide* button. Submit is never disabled: pressing it
validates. While sending: the button reads the busy label, `aria-disabled`, and a second press does nothing. The fields
keep their values after any error.

```
Create your account                 ×     Log in                              ×
Save your garden, open it on any          Username  [____________________]
device and visit your friends.            Password  [________________] Show
Username  [____________________]          Forgot password?
  3–32 letters or numbers. You can        (error line)
  use . - _ between them.                 [ Log in ]
Password  [________________] Show         New here? Sign up
  At least 8 characters.
(i) We don't ask for an email, so we      Reset your password                 ×
can't send a reset link. Next you'll      Enter the recovery code you saved
get a recovery code: keep it safe.        when you signed up. Your other
(error line)                              devices will be logged out.
[ Sign up ]                               Username       [_______________]
Already have an account? Log in           Recovery code  [_______________]
                                            Six words. Capitals don't matter.
Your garden is saved to your new          New password   [___________] Show
account as it is.  (only with progress)   [ Reset password ]
                                          > I don't have my recovery code
```
Busy labels: *Creating account…*, *Logging in…*, *Resetting…*. The dialogs swap in place (*Sign up* ↔ *Log in* ↔ *Forgot
password?*), carry the username over and keep the first opener for focus return.

*I don't have my recovery code* unfolds: *We can't reset your password without it, because we have no other way to know
it's you. If you're still logged in on another device, your garden is safe there: open Settings › Data on it and export
your garden, then create a new account and import it.*

**Validation** on leaving a non-empty field, and on submit (focus goes to the first wrong field). An error clears as
soon as the field changes. The rules are today's `nameProblem` and `passwordProblem`.

| Case | Copy | At |
|---|---|---|
| empty | *Enter a username.* · *Enter a password.* · *Enter your recovery code.* | field |
| username shape | *Use 3–32 letters or numbers, with at least one letter. You can use . - _ between them.* | username |
| taken · reserved | *That username is taken. Try another.* · *That username isn't available. Try another.* | username |
| short · long | *Use at least 8 characters.* · *Use 128 characters or fewer.* | password |
| contains the name · common | *Don't use your username as your password.* · *That password is too common. Try three unrelated words.* | password |
| wrong login · reset | *Wrong username or password.* (one message for both; the password is selected, so typing replaces it) · *That username and recovery code don't match.* | form |
| wrong password when logged in | *That password isn't right.* | password |
| too many tries | *Too many attempts. Try again in 4 minutes.* (`retryAfterSeconds`, rounded up; without it *in a few minutes*) | form |
| unreachable · anything else | *Can't connect. Check your internet connection and try again.* · *Something went wrong. Please try again.* | form |
| client outdated | *Study Sprout has been updated. Reload the page to continue.* + *Reload* | form |

**After sign-up, reset or a new code: the recovery code.** Its own dialog; it cannot be dismissed by a click outside.
```
Save your recovery code
If you forget your password, this code is the only way back into your account.
[ moss wren plum stone kite river ]     [ Copy ]  [ Download ]   Copied
[ ] I've saved my recovery code         [ Continue ]
```
*Continue* without the tick: *Tick the box once you've saved your code.* `Esc` or × closes it, but the code stays in
memory and the menu's extra row reads *Save your recovery code* until it is ticked. After a reload it is gone; Settings
makes a new one. The file is `study-sprout-recovery-code.txt`, with the username.

**Then:** the dialog closes, focus goes to the avatar, toast: sign-up *Account created. Your garden is now saved to your
account.* · login *Welcome back, mika.study.* · reset *Password changed. You're logged in.* Login stays busy until
`lifecycle.signedIn` resolves, so the garden is there when it closes. Logged in but the sync could not connect: *You're
logged in. Your garden will load when you're back online.*

**Two gardens** (`unlinked`, `replaced`; ADR 0411's numbers, choices and backups are kept). Opens by itself only as the
direct result of this person's login or import (`onImport`, then `sync.sync()`). Otherwise, or after closing it, it waits as *!* and the menu row *Choose
which garden…*. Nothing changes until a choice.
```
You have two gardens                                                    ×
This browser has a garden and so does your account. Which do you want to keep?
               This browser   Your account   Combined
  Plants            12             42            54
  Time studied   9 h 40 min     31 h          40 h 40 min
(o) Combine both (recommended)    Keeps your plants and all your study time.
( ) Use my account's garden       We keep a backup of this browser's garden for you to download.
( ) Keep this browser's garden and log out     Your account doesn't change.
[ Continue ]
```
- After an import (`replaced`): title *Your garden was replaced*, text *The garden in this browser is different from the
  one in your account.*, choices *Combine both* · *Use this garden on all my devices* · *Restore my account's garden*.
  They map to `combine`, `local`, `remote`; login's to `combine`, `remote`, `leave`.
- *Keep this browser's garden and log out* ends with the toast *You're logged out. This browser's garden hasn't changed.*
- **A guest's import** opens nothing: the person already confirmed it and no other device is involved, so run
  `choose('local')` (the backup follows this garden; the old one is kept as a copy).
- Radio plus *Continue* replaces ADR 0411's second confirmation. Rows: `meetRows`; `noteLines` show under *Combine
  both*. Loading *Comparing gardens…*; no numbers: *Can't compare right now.* and the choices stay.
- `ok: false`: *That didn't work, and nothing has changed. Please try again.* (unreachable: §4's line).
- Done: toast *Gardens combined: 54 plants.* / *You're now using your account's garden.* / *All your devices will use
  this garden.* with the action *Download backup* (`lifecycle.backupFile`); it stays until closed.

## 5. Settings, log out, delete (owner: account; Profile tab: friends)
One 680 px dialog with four tabs. It hangs from the top, like Friends: the tabs do not move when a panel is taller.
```
Settings                                                       ×
 Profile   Account   Devices   Data
─────────────────────────────────────────────────────────────────
Profile   (M)  Display name [Mika__________] [ Save ]
               Friends see this name. Your username stays private.
               Who can visit my garden   (o) Friends   ( ) Only me
Account   Username        mika.study    Usernames can't be changed.
          Sync            Saved · 2 minutes ago              [Sync now]
          Password        [Change password]
          Recovery code   We can't show your code again.     [Get a new code]
                          If you've lost it, get a new one.
          ─────
          Delete account  Permanently deletes your account.  [Delete account…]
Devices   Chrome on Mac   This device
          Safari on iPhone   Last active yesterday           [Log out]
          [Log out of all other devices]
Data      [Export garden]  [Import garden…]                  (as Garden data)
          [Download my account data]  Everything we store about your account.
```
- **Change password** and **new recovery code** open as a view inside the dialog, with *Back* and focus on its heading.
  Password: *New password*, and *Current password* above it only once the server asks (`current_password_required`:
  *Enter your current password to continue.*); button *Change password*; then back on the tab, inline *Password changed. 2 other devices were
  logged out.* (a toast would wait behind the dialog) New code: *Your old code will stop working.*, *Password*, button *Get new code*, then the recovery code
  dialog; after it the tab again, inline *You have a new recovery code. The old one doesn't work any more.*
  Closed without the tick, the code waits behind the account button's *!*, as after sign-up.
- **Devices:** loading *Loading devices…*; error with *Try again*. *Log out* on a row acts at once and the row leaves
  (*Safari on iPhone was logged out.*, inline status). All others asks inline: *Log out of 3 other devices?* · *Log out*
  · *Cancel*. The seam for pairing (stopped, ROADMAP U10) is a row here.
- **Export and import** use the rows of `garden-data.ts` (one factory, two places). `exportAccount` downloads
  `study-sprout-account-YYYY-MM-DD.json`.

**Log out** (menu) asks once, because the garden leaves the screen: *Log out?* — *Your garden is saved to your account.
It will be removed from this browser until you log in again.* — *Log out* · *Cancel*. It first syncs (*Saving your
garden…*). If study time has not reached the server: *Some changes aren't saved to your account yet. If you log out now,
they'll be missing from your other devices.* — *Cancel* (focused) · *Download a copy* · *Log out anyway*. Then the ADR
0412 steps; toast *You're logged out.*; focus on *Log in*.

**Delete account:** *Delete your account?* — *This deletes your account, your saved garden and your friends list for
good. You can't undo it.* — *Password* (link *Use my recovery code instead*) — checkbox *Also remove the garden from
this browser* (off) — *Delete account* (danger) · *Cancel*, which goes back to Settings. Toast *Your account was deleted.*, plus *Your garden is
still in this browser.* when kept. Backup is then off, as today.

## 6. Someone who never signed up (owner: account)
- They are a guest. The silent account (ADR 0400) is never called an account: the person sees **a backup**. Nothing is
  shown when it is made.
- **Garden data** (the corner and dock tool) is the default build's dialog again, plus, for a guest, one row at the end:
  *Automatic backup* `[on]` — *Your garden is backed up online. Only this browser can open the backup. Sign up to use
  your garden on other devices.* Before the first session: *Starts after your first finished session.* Off: *Your garden
  is only in this browser.* It is a `role=switch` over `localOnly`. Turning it off asks inline: *This deletes the online
  backup. Your garden stays in this browser.* — *Turn off* · *Cancel*.
- **The prompt** is the existing tip `name-garden` (3 finished sessions or 60 minutes, no active session, once, with its
  ×). New copy: *Sign up to save your garden and open it on any device.* New anchor: `account` (the *Sign up* button, or
  the person icon). Opening the sign-up or login dialog or the guest menu calls `lifecycle.tipFollowed()`. No other
  prompt, banner or counter.
- **Logged out from another device** (`device-removed`, named): the button is the guest one; the garden stays. When no
  session is active, a toast that stays: *You were logged out on this device. Log in to keep your garden in sync.* with
  *Log in* (username filled in while the page lives).

## 7. Sync status (owner: account)
Shown in the menu's header and Settings › Account; `statusLine()` keeps its logic and gets these words.

| State | Line |
|---|---|
| in sync · first sync | *Saved · 2 minutes ago* · *Saving your garden…* |
| offline | *Offline. Changes are saved in this browser and will sync later.* |
| error, overflow | *Couldn't sync. Trying again soon.* (*Sync now* tries at once) |
| server busy | the line stays as it was; after 30 minutes *Our server is busy. Your garden is safe in this browser and will sync by itself.* |
| garden too large | *Your garden is too big to sync. It is still saved in this browser.* |
| `client-outdated` | *Update available. Reload to keep syncing.* + *Reload*; mark *!* |
| `unlinked`, `replaced` | *Sync is paused until you choose a garden.*; mark *!* |
| clock skew | *Saved, but this device's clock is 12 minutes slow. Correct it to keep your times right.* |
| guest, backed up · off · not yet | *Backed up · only in this browser* · *Not backed up* · *Not backed up yet* |

A sync under way keeps the last line. Being offline never puts a mark on the avatar.

## 8. Friends (owner: friends)
Opened from the menu; one dialog, 620 px. No dock section (one place, one implementation).
```
Friends                                                         ×
 Friends 4    Requests 2    Add friend
─────────────────────────────────────────────────────────────────
Friends     (M) Mika      Friends since 3 December    [Visit] [⋯]
            (T) Tom       Friends since 9 December    [Visit] [⋯]
            > Blocked people (1)      Lena   [Unblock]
Requests    Received   (A) Ada wants to be friends  [Accept] [Decline]
            Sent       plum-wren-moss-73 · 2 days ago        [Cancel]
            Invite links   Expires 30 December · not used yet  [Delete]
Add friend  Friend's code  [________________]  [ Send request ]
            Your code      plum-wren-moss-73   [Copy]   Get a new code
            Or send a link anyone can use once, for 7 days.
            [Create invite link]  ->  [https://…friend=…] [Copy] [Share]
```
- **Opens on** *Requests* when there are any received, on *Add friend* with no friends, else *Friends*.
- **First time** (`displayName` null) the dialog shows only: *Choose a display name* — *Friends will see this name. Your
  username stays private.* — *Display name* (hint *Up to 24 letters, numbers and spaces.*) — *Continue*. Errors: *Enter
  a display name.* · *Use 24 characters or fewer.* · `bad_display_name`: *That name can't be used. Try letters, numbers
  and spaces.* The Profile tab uses the same field and rules.
- **Friend menu ⋯** (*More options for Mika*): *Remove friend* · *Block* · *Report name*. Each asks in the row, with
  *Cancel* focused: *Remove Mika? You won't be able to visit each other. Mika won't be told.* — *Remove* · *Block Mika?
  They'll be removed and can't send you requests. They won't be told.* — *Block* · *Report this name? You'll stop seeing
  it, and we'll review it.* — *Report*. A received request has the same menu without *Remove friend*.
- **States:** *No friends yet. Share your code or send an invite link.* + *Add friend* · *No requests.* · *Loading
  friends…* (a refresh keeps the last list) · *Can't load your friends. Check your internet connection.* + *Try again*; above lists
  that are already here *Can't update this list. Check your internet connection.* + *Try again*.
  A null name reads *A gardener*.
- **Sent requests:** the server gives only an id and a time; keep the typed code per request id in
  `studysprout:sent-codes` (this browser; cleared on log out), else *Friend request*. A decline is never shown.
- **Results** (inline status by the control): *Request sent.* · *You and Tom are now friends.* · `no_such_code` *No one
  has that code. Check it and try again.* · `own_code` *That's your own code.* · `already_friends` *You're already
  friends.* · `already_requested` *You've already sent a request.* · `friend_limit` *You or they have reached the limit
  of 50 friends.* · `request_limit` *You have 20 requests waiting. Cancel one first.* · `invite_limit` *You have 10
  unused links. Delete one first.* · rest as §4's table.
- *Get a new code* asks inline: *Your current code will stop working.* — *Get new code* · *Cancel*.
- *Share* only where `navigator.share` exists. The link keeps the page's path, and `accounts` until release.
- **Badge:** `GET /friends` when a signed-in page starts, when the dialog opens, and on becoming visible when older than
  5 minutes. Never polled.

**Opening an invite link** (`?friend=<token>`): remove the token from the address bar at once and keep it in memory.
Open when no session is active; otherwise the mark, and the menu row *Open friend invite*. While it waits, a guest on
a wide screen also has the *Friend invite* slip (§3). × and `Esc` keep the invite and put the focus on that slip; *Not
now*, accepting and an expired or used answer let it go, and the slip, mark and row leave with it. A reload forgets it.

| Who | Dialog *Friend invite* |
|---|---|
| guest | *A friend invited you. Sign up or log in to accept.* — *Sign up* · *Log in*; continues by itself after |
| signed in | *Accept this invite? You'll be friends and can visit each other's gardens. Only accept invites from people you know.* — *Accept* · *Not now*; without a display name, that step first |
| done | *You and Mika are now friends.* — *Visit Mika's garden* · *Done* |
| `invite_gone` · `own_invite` | *This link has expired or was already used. Ask your friend for a new one.* · *This is your own link. Send it to a friend.* |

## 9. Visiting a friend (owner: visit)
**Getting there.** *Visit* loads first and only then leaves the dialog: the button reads *Loading…*; an error shows in
that row: `resting` *Mika's garden is private right now.*; unreachable *Can't load Mika's garden. Check your internet
connection and try again.* Then the dialog closes, the page goes to the top, the stage cross-fades (a cut with reduced
motion) and focus moves to the bar.
```
(M) You're visiting Mika's garden                    [ Back to my garden ]     52 px; at 390 px: "Mika's garden"
```
- The bar is a paper strip across the window's top (`role=region`, name *Visiting*), above the page while scrolling,
  under dialogs. The page moves down by `--visit-bar-h`. Its button is the page's one seal.
- **Going back:** the button, `Esc` (after any open card, menu or dialog has taken it), the browser's Back (`pushState`
  on entry). A reload opens your own garden. Focus returns to the account button.

| During a visit | |
|---|---|
| Their plants, wildlife, their other gardens | shown; a plant card has the species, its note and *Bloomed in March*; no task, time or *Rename* |
| Camera, zoom, sound, account button | work |
| Timer | a running session goes on: pill with time, Pause/Resume. Idle: no pill, no *Start studying* |
| Study section | only while a session runs, without *Plant another* |
| Dock's Your plant, Gardens, Calendar, Garden tools, other corner tools, tips | hidden, not greyed out |
| New dock section *Mika's garden* (order 5) | a card per garden they have planted, as in Gardens; *No plants here yet.* when empty |
| Settings › Data › Import, *Log out*, *Delete account* | go back home first, then act |

- A session that completes: toast *Your maple has bloomed.* with *Back to my garden*. Nothing on their garden can be
  changed, and the visit store never reaches the saver or sync.
- Friendship ended or made private while visiting: the visit stays until left. Screen readers hear *You're visiting
  Mika's garden.* on arrival and *You're back in your garden.* on return.

## 10. Who builds what
**Order.** The account task lands `src/ui/kit/`, the host seam, the shell and empty `friends/index.ts` and
`visit/index.ts` as its **first commits**, and the orchestrator merges them at once. Until then the others write against
the signatures below, in their own files.

| Task | Owns |
|---|---|
| **Account** | `src/ui/kit/**`, `src/ui/account/**`, `src/ui/garden-data.ts`, `src/ui/tools.ts`, `src/ui/index.ts` and `ui.css` (few lines), `src/core/tips.ts` (one tip), `src/account/index.ts`, `src/account/lifecycle.ts`, `tests/e2e/accounts-helpers.ts`; deletes `account-sheet*` |
| **Friends** | `src/ui/friends/**`, `src/account/friends.ts`, `src/account/{api,wire}.ts`, `tests/e2e/accounts-friends*.ts` |
| **Visit** | `src/ui/visit/**`, `src/ui/plant-card.ts` (guest card), `tests/e2e/accounts-visit*.ts`; adapts the visit engine (U14, U16) to `VisitDriver` |

Each folder has an entry (`friends/index.ts`, `visit/index.ts`; the account's is `attach.ts`), a pure `model.ts` (copy and rules, unit-tested) and its CSS;
`src/ui/account/model.ts` is today's `account-sheet-model.ts`, moved with its tests. Each chunk loads only with accounts
on; the default build must not grow.

**Kit** (`src/ui/kit/`, account task; each with a studio entry in `kit.studio.ts` and a unit test):
```ts
createDialog(host, { name, title, width?, dismissOutside?: boolean, onClose?() }): Dialog  // over createSheet; open(opener?), close(), body
createField({ label, name, type?, autocomplete, hint?, reveal?: boolean }): Field          // el, input, value, setError(text | null)
createForm({ name, submit, busy, fields, onSubmit(): Promise<void> }): Form                 // el, setError(text | null, action?), foot
createMenu(trigger, { label, header?: Node, items(): MenuItem[] }): Menu                    // { id, label, badge?, danger?, separated?, run(opener) }
createTabs({ label, tabs: { id, label, count?, panel }[] }): Tabs                           // el, show(id), setCount(id, n)
createAvatar({ size?: number }): Avatar                                                     // el, set({ name, seed }): seed is the person's id
createBadge(): Badge                                                                        // el, set(n | '!' | null)
createToaster(host): (t: { text, action?: { label, run }, stay?: boolean }) => void
confirmRow({ text, yes, no?, danger?, onYes(): Promise<void> | void }): HTMLElement           // put it in the row; leaves once answered
```
Field: a visible box, 48 px high, 1 px `--ui-ink-mute` border on lighter paper, label above, the hint below; an error takes the hint's place.
Menu: `popover="auto"` where supported, so it opens above dialogs and `Esc` closes only it. Toast: one at a time, bottom
centre (above the pill on phones), 6 s, held while hovered or focused; `stay` until closed; never while a dialog is
open. Avatar: initial on one of six palette washes picked by the id; no name: the sprout mark; no pictures (nothing to
moderate). Dialogs rise in 260 ms, not the planting sheet's 900.

The dependencies passed to the three `attach` calls are `AccountDeps` (`account/shell.ts`); `kit/testing.ts` has a
`fakeHost()` for unit tests.

**Host seam** (end of `garden-data.ts`, offered by `ui/index.ts` behind the literal `VITE_API_URL` test; replaces
`offerGardenData`, `offerDataEntry` and `whenHosts`, keeps `offerTipFacts`):
```ts
interface AccountHost {
  ctx: UIContext; root: HTMLElement; stageLayer: HTMLElement; dock: Dock;
  addDialog(el: HTMLDialogElement): void;   // appends it and gives it the close, focus and page-lock handling (ADR 0412's trap)
  dataBody: HTMLElement;                    // the Garden data dialog: the backup row goes at its end
  dataRows(): HTMLElement;                  // a second copy of the export and import rows, for Settings
  onImport(fn: () => void): () => void;     // after a person's import was applied
}
```
**Shell** (`src/ui/account/shell.ts`), what friends and visit receive:
```ts
interface AccountShell {
  host: AccountHost; toast: Toaster;
  user(): { signedIn: boolean; accountId: string | null; username: string | null; displayName: string | null }; // signedIn = named
  onUser(fn: () => void): () => void;
  setDisplayName(name: string | null): void; setRequests(n: number): void;   // friends -> avatar, menu, badge
  addMenuItem(item: MenuItem & { order: number; visible(): boolean; attention?(): boolean }): { render(): void };
  addSettingsTab(tab: { id: string; label: string; order: number; mount(el: HTMLElement): void }): void;
  openAuth(mode: 'sign-up' | 'log-in', o?: { opener?: HTMLElement; then?(): void }): void;  // `then`: after success and any garden choice
  openSettings(tab?: string, opener?: HTMLElement): void;
  busyStudying(): boolean;                                    // an active session: hold back unasked dialogs and toasts
  visit: { register(v: VisitHandler): void; current(): VisitHandler | null };
}
interface VisitHandler {                                      // visit() resolves once loaded, then enters
  visit(f: { id: string; displayName: string | null }): Promise<{ ok: true } | { ok: false; text: string }>;
  active(): boolean; leave(): Promise<void>;
}
interface VisitDriver {                                       // what the engine must offer the visit UI
  load(friendId: string): Promise<ApiResult<VisitSnapshot>>;
  enter(s: VisitSnapshot, label: string): Promise<void>; leave(): Promise<void>;
  gardens(): { sceneryId: string; plants: number }[]; show(sceneryId: string): Promise<void>;
  state(): GardenState; draw(target: HTMLCanvasElement): boolean;   // the garden on view, and its picture for a card
}
```
`attachAccount(deps)` resolves with the shell once the UI has offered its host; `src/account/index.ts` then calls `attachFriends(shell, deps)` and
`attachVisit(shell, driver)`. Friends shows *Visit* only when `visit.current()` is not null, so it can land first. Log
out, delete and import call `visit.current()?.leave()` first.

**API changes needed: none.** The client lacks the friends calls (friends task) and the visit call (U14). Optional,
later: friends' plant counts in `GET /friends`; changing a username; an availability check. The visit engine (U14, U16) is
not on `main` yet: until it is, the visit UI is built and tested against a fake `VisitDriver`.

## 11. Accessibility
- **Focus.** On open: the first empty field with a fine pointer, else the title (no keyboard popping up on phones). On
  close: the opener, or the account button if it is gone. After a row is removed: the next row.
- **Keyboard.** Menu: `Enter`, `Space` or `↓` opens on the first item; arrows, `Home`, `End`; `Esc` or `Tab` closes.
  Tabs: arrows move and select. Forms are real `<form>`s; `Enter` submits.
- **Screen reader.** Field errors: `aria-invalid`, `aria-describedby`; form errors `role=alert`; toasts and inline
  results `role=status`; the sync line speaks a change of kind, not the minutes. Counts are in the accessible name
  (*Requests, 2*).
- **Password managers.** `username`, `current-password`, `new-password`; paste never blocked; a hidden `username` field
  beside a lone password; the recovery code is `autocomplete="off"`.
- **Sizes.** Targets ≥ 44 px; text ≥ 4.5:1, borders and marks ≥ 3:1; colour is never the only sign. Check 390 × 844,
  1440 × 900 and 200 % zoom. Reduced motion: no rise, no fade.
- **Phone.** Dialogs are the page's width less 16 px and scroll inside; four tabs fit one row; a friend row puts the
  name over the date, *Visit* and ⋯ on the right.

## 12. Test selectors
Prefer role and name; use these where there is none. A spec must be named `accounts-*.spec.ts`, or the accounts project
does not run it (docs/TESTING.md).

| Selector | What |
|---|---|
| `[data-ui="account"]` | the corner cluster; `data-state="guest\|user"`, `data-mark="none\|attention\|<n>"` |
| `[data-slip="invite"]` | the guest's *Friend invite* slip in the cluster |
| `[data-ui="account-menu"]`, `[data-item="friends"]` | the menu and its items (`profile`, `friends`, `settings`, `log-out`, `choose-garden`, `recovery-code`, `invite`, `sign-up`, `log-in`) |
| `dialog[data-dialog="…"]` | `sign-up`, `log-in`, `reset-password`, `recovery-code`, `choose-garden`, `settings`, `log-out`, `delete-account`, `friends`, `friend-invite` |
| `form[data-form]`, `[data-field]`, `.kit-error`; `[data-tab]`, `[data-panel]` | forms, fields, errors; tabs |
| `[data-ui="toast"]`; `[data-ui="sync-status"][data-key]` | the toast; the status line (`statusLine` keys) |
| `[data-friend-id]`, `[data-request-id]`, `[data-invite-id]`, `[data-device-id]` | rows |
| `[data-ui="visit-bar"]`, `.ui-root[data-visiting]` | a visit |

**Existing specs that change** (all by the account task)
- `accounts-sheet.spec.ts` and `account-sheet.test.ts` are retired. Every case moves to `accounts-auth.spec.ts` (sign up,
  taken, log in, reset, keyboard, offline) or `accounts-settings.spec.ts` (password, devices, log out synced and not,
  delete, and Garden data unchanged without `?accounts`).
- `account-sheet-model.test.ts` moves with the model: new words, same rules against the server's validators.
- `accounts-flows.spec.ts`: the tip's copy and anchor, and the two-gardens cases in the dialog. `tips.test.ts` and
  `lifecycle.test.ts`: the tip's copy and anchor.
- `accounts-helpers.ts`: `sheet()`, `openSheet()`, `meet()`, `statusLine()` become `openMenu()`, `dialog(name)`,
  `logIn(user)`, `syncLine()`.
- `default-build-no-accounts.spec.ts`, `ui-menu.spec.ts` and `accounts-harness.spec.ts` must pass unchanged.

New: `accounts-friends.spec.ts` (code, invite, accept, decline unseen, remove, block, badge) and
`accounts-visit.spec.ts` (enter, three ways back, a session completing during a visit, private garden).
