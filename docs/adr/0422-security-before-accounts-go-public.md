# ADR 0422: Security before accounts go public

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0406 (password change, name limit), ADR 0407 (where limits are counted, client addresses), ADR 0417 (seeds in a visit)
- Builds on: ADR 0405, ADR 0415

## Context
The review before release (task U19) read the server, the account client and the visit snapshot as an
attacker would. The server will run on a small free host: possibly several short-lived copies, little
memory, a small Postgres. Earlier ADRs had left points open for this review.

## Decision

### Limits
- **Counts that guard a secret or an account live in Postgres** (`rate_windows`, one upsert a hit):
  sign-in, recovery, claim, account creation, password checks, code lookups, invites, name changes, garden
  growth. A restart or a second copy no longer gives a fresh allowance. Counts that only shed load stay in memory,
  per copy: requests per device, per address, with unknown tokens, garden writes.
- **Keys are HMAC-SHA-256** under the database URL, which the database itself does not hold: a copy of the
  table or a backup names no address. Ended windows go with the upkeep.
- **An IPv6 client counts as its /64.** One home or server gets at least that many addresses.
- **1,200 requests a minute per address** come before everything else, the health check aside.
- **The garden key has no limit per name**, only per address. It has 60 random bits. Passwords have 10 tries
  per 15 minutes for one name from one address and 50 for one name from anywhere. So guessing at a name
  no longer locks out its owner at another address, and even 50 bad guesses leave the key.

### Passwords
- **Changing the password always takes the current one.** The 24 hours after a sign-in (ADR 0406) let
  whoever held an unlocked or stolen device take the account over, and the owner had nothing to gain: they
  had just typed it.
- **A change made while a hash was being computed wins.** Sign-in, recovery, a new key and a password change
  write only if the hash they checked is still the stored one.
- **At most two hashes at once in a process** and 32 waiting (`ARGON2_CONCURRENCY`), then `503 busy`. Each
  takes 19 MiB; without a cap a few dozen requests would end a 256 MB host.
- **The dummy hash is random bytes**, not a real hash made at the first unknown name, which took
  twice as long and told on every fresh copy.
- The list of common passwords is still short, but is read with digits as letters and without digits in front.

### A small database
- An address may make gardens **grow by 64 MiB a day**. Saving the same garden again costs nothing.
- Above `DATABASE_MAX_MB` new accounts, new gardens and growth over 256 KiB answer `503 storage_full`; the
  gardens already there keep syncing.
- **TLS to the database is always verified**, and production refuses a public host without it.

### Seeds in a visit
Plants started before 2027 may carry a seed made from the time the page was opened (ADR 0417). A visitor gets
`SHA-256(salt, plant id, seed)` instead, cut to 32 bits. The salt is random per garden and never leaves the server, so
trying every possible time leads nowhere. The gardener's own garden does not change. To a friend an older plant is the
same species in the same spot, with other leaves. Later plants look the same to both. Old snapshots are derived again.

### Upkeep
`runUpkeep` deletes unnamed accounts and devices of named accounts not seen for 13 months, expired invites and
ended windows. `main.ts` runs it at the start and every 12 hours; a host without a long-lived process calls it nightly.

## Accepted as it is
- **Friend codes in plain text.** The owner sees the code again, so it cannot be a hash. A stolen table
  allows requests, which wait for acceptance.
- **Code lookups from many addresses.** 1.07 × 10¹¹ codes, 30 tries an hour for an account that needs a name; a hit
  yields one request that can be declined.
- **`style-src 'unsafe-inline'`.** The app makes style elements at run time. Styles run no script, and pictures and
  connections may only go to the site and the API.
- **The device token in `localStorage`.** A cookie would be sent across sites and need its own protection; script
  injection is held off by the policy. The site needs an origin of its own: on a shared one, other pages can read it.
- **`username_taken` tells that a name exists.** Sign-up cannot avoid it; 10 tries an hour per account.
- **The invite token in the query of the link.** It leaves the address bar at once, works once and for 7 days, and
  its use shows in the inviter's list.
- **Tokens do not expire while used.** Devices can be signed out from the list.

## Alternatives considered
- **A longer common-password list or a breach lookup:** the list is a file to choose and keep, the lookup a service
  to call at each sign-up. With 50 tries per name and quarter hour neither has to come first. Left to the owner.
- **A captcha at sign-up:** another service, and a wall in front of children. Rejected.
- **New seeds for every plant in a visit:** simpler, but friends would then never see the same plant. Rejected.
- **A secret of its own for the limit keys:** one more to create and keep. The database URL is already secret.

## Consequences
- A sign-in costs three small writes. A changed database password resets the counts once.
- `main.ts` stops in production without `TRUST_PROXY` (a hop count, or `false`): a wrong guess would count
  every visitor as one.
- The site's own headers (`frame-ancestors`, HSTS) come from its host; a `<meta>` policy cannot carry them.
