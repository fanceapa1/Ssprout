# Friends (server)

The server half of garden friends (phase 16, U13; plan `docs/research/user-gardens.md` §3, §5.5 to
§5.9; ADRs 0415 to 0417). People add each other with a friend code or a single-use invite link they
share outside the app. There is no search, no public profile and no messages, and nobody becomes a
friend without accepting. The display name is the only text one person shows another, and only
accepted friends and the receiver of a request see it. The Friends dock section is U15's.

Code: `server/migrations/004-friends.sql`, `server/src/routes/{friends,visit}.ts`,
`server/src/friends/{names,codes,limits,store}.ts`, `server/src/words.ts` (the code format).

## Who takes part
- **Only named accounts.** Every route answers `409 not_named` to an unnamed account (a constraint
  also keeps `display_name` and `friend_code` null until `claimed_at` is set). Unnamed accounts can
  be deleted by the idle job, friends must not vanish that way, and a sign-in name is what lets a
  person get back to their friends on a new device. The client shows the claim form first.
- **A display name comes before anything social.** Sending, accepting, making an invite and
  redeeming one answer `409 no_display_name` until the person has chosen a name. The friend code is
  drawn when the name is first set, so an account without a name has no code and cannot be found.
- A named account opening Friends for the first time: `GET /v1/friends` (all lists empty,
  `me.displayName` and `me.friendCode` null), then `PATCH /v1/friends/me { displayName }`.

## The model
| Table | Holds | Notes |
|---|---|---|
| `accounts` (+ columns) | `display_name` (1–24), `friend_code` (unique), `visibility` (`friends` \| `private`), three counters | counters kept by triggers; limits are CHECKs on them |
| `friendships` | one row per pair, `a_id < b_id`, `created_at` | the primary key makes "friends exactly once" a constraint |
| `friend_requests` | `from_id → to_id`, `created_at`, `declined_at` | unique per direction; `declined_at` hides it from the receiver only |
| `invites` | `token_hash` (SHA-256), `account_id`, `created_at`, `expires_at` | deleted when redeemed or withdrawn |
| `blocks` | `blocker_id`, `blocked_id`, `blocked_name` (as the blocker last saw it), `created_at` | |
| `reports` | `reporter_id` (set null on delete), `reported_id`, `kind = 'name'`, `reported_name` as reported, `created_at`, `resolved_at` | one open report per pair |

**Indices and the queries they serve**
| Index | Serves |
|---|---|
| `accounts_friend_code` (unique, partial) | the code lookup of `POST /friends/requests`; uniqueness of codes |
| `friendships` primary key `(a_id, b_id)` | friends where the account is `a`; "are they friends"; cascade on `a_id` |
| `friendships_b (b_id)` | friends where the account is `b`; cascade on `b_id` |
| `friend_requests_pair (from_id, to_id)` | the outgoing list; "already asked" and the reverse check; cascade on `from_id` |
| `friend_requests_to (to_id)` | the incoming list; cascade on `to_id` |
| `invites` `token_hash` (unique) | redeeming |
| `invites_account (account_id, expires_at)` | the inviter's list, purging their expired invites, withdrawing, cascade |
| `invites_expires (expires_at)` | the nightly `deleteExpiredInvites` |
| `blocks` primary key `(blocker_id, blocked_id)` | the blocked list; "is there a block" (both directions are two key lookups) |
| `blocks_blocked (blocked_id)` | cascade on `blocked_id` |
| `reports_open (reporter_id, reported_id) WHERE resolved_at IS NULL` (unique) | hiding a reported name from its reporter; one open report per pair |
| `reports_reported`, `reports_reporter`, `reports_queue` | cascade on `reported_id`, set null on `reporter_id`, the owner's review queue |

## States between two people
From the point of view of the pair (A, B). "Visible" means the receiver sees the request.

| State | A sees | B sees | Transitions |
|---|---|---|---|
| nothing | — | — | A sends with B's code → *A asked*; A redeems B's invite → *friends* |
| A asked (visible) | outgoing (id, time) | incoming (A's name) | B accepts → *friends*; B sends with A's code → *friends*; B declines → *A asked (hidden)*; A withdraws → *nothing*; B blocks A → *B blocks A* (request kept, hidden) |
| A asked (hidden: declined, or sent across a block) | outgoing, unchanged | — | A withdraws → *nothing*; B sends with A's code (no block) → *friends* |
| friends | B in friends | A in friends | either removes → *nothing*; either blocks → *blocks* |
| B blocks A | (as before the block, minus B as a friend) | A in blocked (name as seen) | B unblocks → *nothing* (hidden requests stay hidden); A's sends are born hidden; A's redeems answer `410` |

Blocking wins over every other state: it removes the friendship, deletes the blocker's own requests
to the other, hides the other's requests to the blocker, refuses every invite between them in either
direction (`410`, the invite is not used up) and hides every later request. It survives new codes
and new invites because it is keyed by account. Unblocking restores nothing.

## Routes
All under `/v1`, JSON, `Cache-Control: no-store`, bodies at most 4 KiB, unknown fields `400`. Every
route needs a device (`401`) of a named account (`409 not_named`) and counts against 300 requests a
minute per device. Path ids that are not UUIDs answer the route's own `404`.

| Route | Body → answer | Errors |
|---|---|---|
| `GET /friends` | → `{ me: { displayName, friendCode, visibility }, friends: [{ id, displayName, since, garden: { gardens, plants, mostPlanted } \| null }], incoming: [{ id, accountId, displayName, sentAt }], outgoing: [{ id, sentAt }], invites: [{ id, createdAt, expiresAt }], blocked: [{ id, displayName, since }] }` | — |
| `GET /friends/:id/garden` | → `{ displayName, snapshot }` (`VisitAnswer`, `src/core/visit.ts`) | 403 `resting` (one answer for every reason) |
| `PATCH /friends/me` | `{ displayName?, visibility?: 'friends' \| 'private', newFriendCode?: true }` → `me` | 400 (nothing to change, bad shape), 409 `no_display_name` (a new code before a name), 422 `bad_display_name`, 429 (10 names or codes an hour) |
| `POST /friends/requests` | `{ code }` → `201 { status: 'requested', request: { id, sentAt } }` or `201 { status: 'friends', friend }` (they had asked you) | 404 `no_such_code`, 409 `own_code`, 409 `already_requested`, 409 `already_friends`, 409 `no_display_name`, 422 `request_limit`, 422 `friend_limit`, 429 |
| `POST /friends/requests/:id/accept` | → `{ friend }` | 404 `no_such_request`, 409 `no_display_name`, 422 `friend_limit` |
| `DELETE /friends/requests/:id` | the sender withdraws, the receiver declines (silently) → `204` | 404 `no_such_request` |
| `POST /friends/invites` | → `201 { id, token, expiresAt }` (token shown once; the client builds `…/?friend=<token>`) | 409 `no_display_name`, 422 `invite_limit`, 429 (10 a day) |
| `DELETE /friends/invites/:id` | withdraw → `204` | 404 `no_such_invite` |
| `POST /friends/invites/accept` | `{ token }` → `{ friend }` | 410 `invite_gone` (unknown, used, withdrawn, expired, or a block either way: one answer), 409 `own_invite`, 409 `already_friends`, 409 `no_display_name`, 422 `friend_limit`, 429 |
| `DELETE /friends/:id` | remove a friend, silently → `204` | 404 `no_such_friend` |
| `POST /friends/blocks` | `{ accountId }` (a friend, the sender of a waiting request, or already blocked) → `204` | 404 `no_such_person` |
| `DELETE /friends/blocks/:id` | unblock → `204` | 404 `no_such_block` |
| `POST /friends/reports` | `{ accountId }` (anyone whose name you see) → `204` | 404 `no_such_person` |

`friend` in an answer is an entry of the list: `{ id, displayName, since, garden }`.

The answers that depend on the other person (`already_friends`, `own_code`, `own_invite`) tell the
caller nothing they do not already know.

## Visits (ADR 0417)
- `GET /friends/:id/garden` → `{ displayName, snapshot }`. `snapshot` is `{ v: 1, gardens: [{ sceneryId,
  plants: [{ speciesId, slotId, seed, bloomed: 'YYYY-MM' }] }] }`, only gardens with plants; `gardens: []`
  for a friend who has not saved a garden yet. Read it with `readSnapshot`, never directly.
- **One refusal:** `403 resting` for a private garden, a stranger, a block either way, a removed friend,
  a waiting request, oneself, and an unknown or malformed id, with the same body and headers.
- **On the card:** `garden` is `{ gardens, plants, mostPlanted }` (`mostPlanted` is null without plants, and may
  be a garden an older build lacks), or `null` while the garden rests. It comes from the same snapshot.
- Neither says when the garden was saved.
- **Seeds:** a plant started before 2027 gets another seed in the snapshot, mixed with the garden's secret
  `visit_salt` (`gardenSnapshot`, ADR 0422), because the old ones tell when the page was opened.

## Privacy properties (each has a test, `docs/TESTING.md` SV4)
- **A request shows the receiver only the sender's display name** (and an opaque account id to
  block or report with). The sender's outgoing entry is an id and a time: never the receiver's
  name, id or code.
- **A silent decline and a block change nothing the sender can see.** The request stays in the
  sender's outgoing list as if waiting; asking again answers `already_requested` as it would.
- **A code of someone who blocked you answers exactly like any other code** (`201 requested`, a
  waiting entry you can withdraw); so does a blocker typing the code of someone they blocked.
- **Being blocked looks like being removed:** the friend leaves your list and nothing else moves.
- **Unknown, impossible and retired codes give one answer** (`404 no_such_code`); a new code stops
  the old one at once.
- **Every invite failure that is not your own doing gives one answer** (`410 invite_gone`), and a
  failed redemption never uses the invite up.
- **Blocking and reporting need a relation:** a stranger's id and an id that exists nowhere give the
  same `404`, so account ids cannot be probed.
- **No invite preview:** the redeemer learns who invited them only by becoming their friend.
- **Reporting hides the name from the reporter at once** (shown as `null`, "A gardener"), until the
  owner resolves the report; others still see it.
- **Visibility `private` ("Only me")** keeps friendships and names; it is stored and served to its
  owner here, and visits enforce it. Friends see that the garden rests, never the setting's name. There is no public option.
- **Logs never carry display names, codes or tokens** (they travel in bodies, never URLs, and
  bodies are not logged; checked at `trace`).

## The numbers
- **Codes:** three words from the 1,024-word list and two digits: 1,024³ × 100 = **1.07 × 10¹¹**
  (36.6 bits).
- **Lookup limits:** 30 an hour per account (plan) and **300 an hour per address** (added). Every
  send counts, found or not; invite redemptions count too.
- **An attacker guessing codes** finds *some* code among N users after S / N guesses on average:

  | Users N | Guesses needed | One account (720 a day) | One address, any number of accounts (7,200 a day) |
  |---|---|---|---|
  | 10,000 | 1.07 × 10⁷ | 41 years | 4.1 years |
  | 100,000 | 1.07 × 10⁶ | 4.1 years | 149 days |
  | 1,000,000 | 1.07 × 10⁵ | 149 days | 15 days |

  A hit is worth little: it lets the attacker send one request, which shows the victim the name the
  attacker chose and waits for acceptance. The attacker learns nothing about the victim. *New code*,
  declining and blocking end it. Many addresses (a botnet) divide the times; accepted in ADR 0422.
- **Invite tokens:** 128 random bits, kept as SHA-256, 7 days, single use: not guessable.
- **Limits:** 50 friends (both sides; also when accepting), 20 outgoing requests (hidden ones
  included), 10 waiting invites and 10 new invites a day, 10 name or code changes an hour.

## Display names (ADR 0416)
NFKC; `’` `ʼ` → `'`, Unicode hyphens → `-`; any white space run → one space; trimmed. Then:
1–24 code points; only letters, combining marks, decimal digits, space and `' - .`; no invisible or
format characters (zero-width, joiners, bidi controls, soft hyphen), controls, private use, emoji or
other punctuation; no mark at the start or on punctuation; at least one letter; at most two
combining marks in a row; one script, or Latin with Han/Hiragana/Katakana, Han/Bopomofo or
Han/Hangul (UTS #39 "highly restrictive"); and a small blocklist (whole words, plus a few strings
never inside a kind name; matched after removing accents, reading digits as letters, dropping
separators and collapsing repeated letters). Not unique; changeable 10 times an hour. The table of
cases is `server/src/friends/names.test.ts`.

## Concurrency
- Every change that touches more than one row runs in `friendTx`: a transaction that first locks
  the accounts involved **in id order** (`SELECT … ORDER BY id FOR UPDATE`), so transactions over the
  same people queue instead of deadlocking (the counter triggers update those rows).
- The outcome is decided by constraints and single statements, not by a read: the friendship's
  primary key (`ON CONFLICT DO NOTHING`), `DELETE … RETURNING` to take a request or an invite, and the
  CHECKs on the counters for the limits. A limit's CHECK violation answers its `422`.
- An account deletion (`DELETE /v1/me`) cascades in another lock order. `friendTx` runs the
  transaction again after a deadlock (`40P01`) or serialisation failure, twice at most.
- Tests on PGlite (one connection) run each transaction whole, so they prove outcomes, not
  Postgres's locking (`docs/systems/server.md` › The `Db` contract).

## Deletion and export
- **Deleting an account removes** its friendships (both sides, so its name leaves every friend's
  list), its requests both ways, its invites, the blocks it made, the blocks against it (they can
  never apply again) and the reports about it (the name is gone everywhere, nothing is left to act
  on, and the report holds the deleted person's name). All by `ON DELETE CASCADE`; the counter
  triggers keep the others' counts right.
- **It keeps** the reports it made, with `reporter_id` set to null: they are about another
  person's name and still need review, and no longer identify the reporter.
- **The export** (`GET /v1/me/export` › `friends`) holds the person's own name, code, visibility,
  friends, incoming and outgoing requests, invites (expired ones too), blocks and the reports they
  made, exactly as their Friends lists show them. Requests hidden from the person (declined by them,
  or sent to them across a block) are the sender's record and appear in the sender's export.

## For the owner: reports
```sql
-- Open reports, oldest first, with the name as reported and the name now.
SELECT r.id, r.created_at, r.reported_name, a.display_name AS name_now, r.reported_id
  FROM reports r JOIN accounts a ON a.id = r.reported_id
 WHERE r.resolved_at IS NULL ORDER BY r.created_at;
-- Reset an offensive name (shown as "A gardener"; the person must choose a new one before
-- making friends again) and close its reports.
BEGIN;
UPDATE accounts SET display_name = NULL WHERE id = '<reported_id>';
UPDATE reports SET resolved_at = now() WHERE reported_id = '<reported_id>' AND resolved_at IS NULL;
COMMIT;
-- A name judged fine: close the reports only (the reporters see it again).
UPDATE reports SET resolved_at = now() WHERE reported_id = '<reported_id>' AND resolved_at IS NULL;
```
`deleteExpiredInvites(db, now)` (`server/src/friends/store.ts`) is for the nightly job with
`deleteIdleUnnamedAccounts` (`runUpkeep`, docs/systems/accounts.md). Expired invites are also purged when
their owner makes a new one, and never answer.

## Client
`src/account/`: the friends methods of `api.ts` (readers in `wire.ts`, checked against the running
server in `wire.test.ts`), the store in `friends.ts` and the invite link in `friend-invite.ts`. No
UI yet. `start()` returns the store as `friends`; under `?dev` it is `sprout.account.friends`.

**State** (`state()`, `subscribe(fn)`): `phase`, `loaded`, `refreshing`, `me`, `friends`,
`incoming`, `outgoing` (with the `code` typed on this device, or null), `invites`, `blocked`,
`pending` (incoming requests: the badge), `error`, `invite` (true while an opened link waits).

| `phase` | Meaning |
|---|---|
| `signed-out` | no named account (nothing is sent): name the garden or sign in first |
| `idle`, `loading` | nothing loaded yet |
| `ready`, `empty` | loaded; `empty` has no friends, requests or invites (there may be blocks) |
| `offline`, `error` | the last read failed (`error` says how); the lists are the last known, if `loaded` |

`me.displayName === null` means the UI asks for a name before anything social.

**When it loads** (docs/research/accounts-ux.md §8): `refresh()` (the panel opens), at start, when
the device becomes named, and on becoming visible or `online` if the lists are over 5 minutes old or
the last read failed. Never on a timer and never while hidden.

**Changes** answer the client's `ApiResult`, so the UI words the refusal by `code`.
`accept`, `decline`, `withdraw`, `withdrawInvite`, `remove`, `block`, `unblock`, `report` and
`setVisibility` show at once and roll back if the server does not take them. Each is kept as a patch
laid over the server's last answer, so a refresh or a second change cannot undo a rollback; a read
that was answered before a change landed is read again. A refusal that means the lists are old
(`no_such_*`, `already_*`, `friend_limit`) reads them again. Names, codes, requests and invites
wait for the server.

**Invite links.** `start()` takes `?friend=<token>` out of the address bar before anything else and
keeps it in memory only, across a sign-up and a log-in (neither reloads); a reload forgets it and the
link has to be opened again. `redeemInvite()` uses it; it is dropped when redeemed, when it can never
work (`invite_gone`, `own_invite`, `already_friends`), on `dismissInvite()` and on log out.
`createInvite()` answers the link to share (`…?accounts&friend=` until release).

**Log out** (the named account leaves the device, a forced `unknown_device` too) empties the store
and removes the waiting invite and the sent codes (`studysprout:sent-codes`). An answer still on its
way for the old account is dropped.

**`getFriendGarden(friendId)`** asks the server at every visit, so *Only me* and a removal
hold at once and new plants show; it shares a fetch in flight. It gives `VisitAnswer`, the snapshot already through
`readSnapshot`; the visit reads it again with what its build can show. A refusal is `resting`. Each
entry of `friends` carries the list's `garden` summary (`null`: resting; missing just after
`accept()`, until the lists are read).

## For the next tasks
- **U15 (the Friends section):** `null` display names read "A gardener". Remember the code a
  request was sent with locally (the server gives only `{ id, sentAt }`). Offer *Block* on friend
  cards and incoming requests (blocking needs a relation; after a removal there is none until they
  ask again) and *Report this name* there too. After `POST /friends/invites`, build the link from
  `token`. The invite page should not promise a name before redeeming. Branch on `error` codes.

## The dialogs (client UI)
Specified in `docs/research/accounts-ux.md` §8 (ADR 0425). `src/ui/friends/`, loaded with the account
chunk only; the controls are the account kit's (`src/ui/kit/`), the page's side is the account shell
(`src/ui/account/shell.ts`).

| File | What |
|---|---|
| `index.ts` | `attachFriends(shell, deps)`: the menu rows *Friends* and *Open friend invite*, Settings › Profile, the badge and the display name; passes every store state on |
| `model.ts` | every line of copy and every rule, pure |
| `dialog.ts` | the Friends dialog: which part shows, the tabs, a failed refresh above them |
| `gate.ts`, `name-form.ts` | loading, a failed load and the display name, shared by both dialogs (the form also by the Profile tab) |
| `lists.ts`, `rows.ts` | the Friends and Requests panels; rows kept by id |
| `add.ts` | *Add friend*: a friend's code, my code, an invite link |
| `invite.ts` | the *Friend invite* dialog |
| `profile.ts` | the profile: display name and who can visit |

- **Rows are kept by id.** The store shows a change at once and takes it back if it is refused. A row
  that left while its own change was on the way is kept and comes back with the reason in it. A refresh
  never closes a question or moves the focus; when the focused row leaves, the next row gets it, else
  the tab.
- **Tab on opening** is chosen from the lists held, and once more when the fresh ones land if the person
  has not touched the dialog. A later refresh only changes the counts.
- **Already done elsewhere** (`no_such_friend`, `no_such_block`, `no_such_invite`) counts as done.
- **A made invite link** stays in *Add friend* until the server's list no longer has it. The token is
  never shown again after a reload; *Requests* can still delete the link.
- **An opened invite link** shows its dialog by itself when no session is active and no dialog is open.
  Otherwise it is the avatar's *!* and a menu row. *Not now* lets it go; × and `Esc` keep it until the
  page is reloaded. A guest on a wide screen has no menu, so the row carries `slip`: the shell shows it
  as its own words over *Log in* and *Sign up*, left of the garden's name, and `accountButton` prefers it when focus needs a home.
- **Profile** opens from the line under every tab (*Friends see you as Mika. Edit profile*), in Settings › Profile
  (`shell.openSettings('profile')`); the menu's *Profile* leads there too.
- **Visit** shows only when `shell.visit.current()` is not null. The dialog closes itself when
  `visit()` answers `ok`; the visit must move the focus after that.
