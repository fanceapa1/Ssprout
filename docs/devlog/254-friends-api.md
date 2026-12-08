# 254 · U13: The friends API

## What
The server half of garden friends (plan §3, §5.5–5.9): display names, friend codes and *New code*,
visibility, requests by code (accept, silent decline, withdraw), single-use invites (make, withdraw,
redeem, expire), the Friends list, remove, block and unblock, reporting a name, the limits and rate
limits, the export part and the deletion cascade. Server only: nothing under `src/` changed, no UI.
Reference: `docs/systems/friends.md`; ADRs 0415 and 0416.

- `server/migrations/004-friends.sql`: account columns, `friendships`, `friend_requests`, `invites`,
  `blocks`, `reports`, trigger-kept counters with the limits as CHECKs, every lookup indexed.
- `server/src/routes/friends.ts`; `server/src/friends/{names,codes,limits,store}.ts`;
  `server/src/words.ts` gains the code format and its loose reader.
- `server/src/app.ts`: two lines (import, register). The export gains `friends`.

## Why / decisions beyond the plan (each with its reason in ADR 0415 or 0416)
- Routes under `/v1/friends` (profile at `PATCH /v1/friends/me`; invites, blocks, reports under it);
  the invite token goes in the body (`POST /friends/invites/accept`), never a URL; the server answers
  `token`, the client builds the link; no invite preview.
- A display name before any friend-making action; the code is drawn with the first name.
- Silent decline: the request stays "waiting" in the sender's view. Requests across a block are
  born hidden, and a code lookup answers alike across a block in both directions. Blocking hides
  the other's waiting requests instead of deleting them. Being blocked looks like being removed.
- Block and report need a relation (one `404` otherwise); the blocked list shows the name as seen.
- A report hides the name from the reporter until resolved; the owner's reset sets it to null.
- Limits as CHECKs on trigger-kept counters; accounts locked in id order; deadlocks retried twice.
- Added limits: 300 code lookups an hour per address, invite redemptions count as lookups, 10
  waiting invites, 10 name or code changes an hour.
- Deletion removes reports about the account and blocks against it; keeps the reports it made with
  the reporter nulled.
- Display names: NFKC, invisible characters refused, two marks at most, one script (UTS #39 highly
  restrictive), a small folded blocklist; not unique, no confusables table (ADR 0416 says why).

## The numbers
1,024³ × 100 = 1.07 × 10¹¹ codes. At 30 lookups an hour per account and 300 per address, finding
any code among 100,000 users takes about 4.1 years from one account and 149 days from one address;
a hit only lets the attacker send one request that waits for acceptance (table in
`docs/systems/friends.md`).

## Tests
`server/src/friends/{names,codes}.test.ts` (67 + 17), `server/src/routes/friends.test.ts` (37),
`friends-concurrency.test.ts` (8, six rounds each), `friends-story.test.ts` (8), one new case in
`auth/lifecycle.test.ts` (deletion with friends) and the export expectation in `accounts.test.ts`:
138 new tests, server 377 in 18 files, about 13 s with one worker (rows SV4.1 to SV4.5 in
`docs/TESTING.md`). The races run on PGlite, which runs each transaction whole: they prove the
outcomes; on Postgres the id-ordered locks and the constraints carry them.

Smoke test of the bundle (`node server/dist/server.mjs`, `pglite:memory`, port 8797, real Argon2
cost): three accounts, a request by a loosely typed code, accept, invite and redeem (`410` the
second time), remove and block (`404`: no relation after a removal, as designed), a request to an
unblocked person, an unknown code, the list and the export part.

## Left / for others
- **U14:** serve snapshots only with a friendship row and `visibility = 'friends'`, one `403
  resting` otherwise (`areFriends` in `server/src/friends/store.ts`).
- **U15:** `null` names read "A gardener"; keep the code a request was sent with locally; *Block*
  and *Report this name* on friend cards and incoming requests; build the invite link from `token`;
  branch on `error` codes.
- **U19, look first at:** the per-address lookup limit against many addresses (a global budget?);
  the in-memory limits; the plain-text friend codes in the database; the blocklist's reach; ZWNJ
  refused for Persian and Indic names; that a deletion racing a friends transaction is retried, not
  prevented.
- **U20:** schedule `deleteExpiredInvites` nightly with `deleteIdleUnnamedAccounts`.
