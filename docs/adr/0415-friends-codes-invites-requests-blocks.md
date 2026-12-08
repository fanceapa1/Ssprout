# ADR 0415: Friends: word codes, single-use invites, requests, 50 friends, block and report; no search, no messages

- Status: accepted (server half, U13; the Friends section is U15)
- Date: 2026-12-08
- Builds on: ADR 0405, ADR 0406, ADR 0407

## Context
The owner wants friends and visits. Users may be minors, so the plan (§3, §5.5–5.9) keeps it small
and private: people add each other by a code or an invite shared outside the app; no search, no
public profile, no messages; a request must be accepted. The plan's tables leave details open (the
exact answers, what a sender sees after a decline, who may be blocked, what deletion keeps) and put
some routes under `/me` and the top level. Where unsure, the more private option is chosen.

## Decision

### Who and how
- **Only named accounts** have friends (`409 not_named` otherwise; a constraint keeps the name and
  code null until claimed). **A display name comes first:** sending, accepting, inviting and
  redeeming answer `409 no_display_name` without one, and the friend code is drawn when the name is
  first set, so an account without a name cannot be found.
- **Friend codes:** three words of the 1,024-word list and two digits (`plum-wren-moss-73`,
  1.07 × 10¹¹ codes), unique by index, read back loosely (case, width, spaces, dashes), kept in plain
  text (the owner sees it again) and never logged. *New code* replaces it at once.
- **Invites:** 128-bit tokens kept as SHA-256, 7 days, single use (the row is deleted when redeemed),
  withdrawable, at most 10 waiting and 10 made a day. The server answers `token`, not `url`: the
  client builds `…/?friend=<token>`. **No preview:** the redeemer learns the inviter's name only by
  becoming friends, so a leaked link reveals nothing.
- **Requests:** sending to someone who already asked you makes you friends at once. **Declining is
  silent and invisible:** the request stays in the sender's list as waiting (hidden from the
  receiver) until the sender withdraws it; asking again answers `already_requested`. Requests do not
  expire.
- **Limits:** 50 friends (on both sides), 20 outgoing requests (hidden ones included), invites as
  above. They are CHECK constraints on counters that triggers keep, so no concurrency can pass them.

### Blocking and reporting
- **Blocking wins over every state** and is keyed by account, so it survives new codes and invites:
  it removes the friendship, deletes the blocker's own requests, **hides** (does not delete) the
  other's requests, and from then on requests across the block are born hidden and invites across it
  answer `410 invite_gone` without being used up. **In both directions a code lookup answers as if
  nothing were blocked** (`201 requested`), so the blocked person learns nothing and the blocker
  cannot use a block to recognise a new code. Being blocked looks like being removed. Unblocking
  restores nothing.
- **Block and report need a relation** (a friend, the sender of a waiting request, or already
  blocked); otherwise one `404 no_such_person`, so account ids cannot be probed. The blocked list
  keeps the name as the blocker last saw it, not the current one.
- **Report this name** stores the name as it was, hides it from the reporter at once (until the owner
  resolves the report) and keeps one open report per pair. The owner reviews with SQL
  (`docs/systems/friends.md`) and resets a name to null ("A gardener").

### Answers and limits
- One answer per kind of failure: `404 no_such_code` for unknown, impossible and retired codes;
  `410 invite_gone` for unknown, used, withdrawn, expired and blocked invites. `already_friends`,
  `own_code` and `own_invite` tell the caller only what they know.
- Code lookups: 30 an hour per account (plan) **and 300 an hour per address** (added: one address
  can otherwise multiply accounts); invite redemptions count as lookups. Name and code changes:
  10 an hour. Every attempt counts, found or not.
- snake_case codes, split where the plan had one: `friend_limit`, `request_limit`, `invite_limit`.

### Routes
Under `/v1/friends` (the plan's `PATCH /me` fields and top-level `/invites`, `/blocks`, `/reports`
moved there: the accounts routes belong to another area, and one prefix is simpler). Secrets go in
bodies, never in URLs (request logs carry URLs): `POST /friends/invites/accept { token }`, not
`/invites/:token/accept`. The list is in `docs/systems/server.md`.

### Concurrency
Each change runs in one transaction that locks the accounts involved in id order, then lets
constraints and single statements decide: the friendship's primary key, `DELETE … RETURNING` to take a
request or invite, the counters' CHECKs. A deadlock with an account deletion (which cascades in
another order) is retried twice.

### Deletion
Deleting an account removes its friendships, requests both ways, invites, the blocks it made and the
blocks against it (they can never apply again), and the reports about it (its name is gone
everywhere, nothing is left to act on, and the report holds its name). It keeps the reports it
made, with the reporter set to null (they concern another person's name and no longer identify the
reporter). The export holds the person's own friends data as their lists show it.

## Consequences
- A person can be found only by someone they gave a code or an invite to; a found code yields one
  request that shows a chosen name and waits. Probing is slow (see the numbers in
  `docs/systems/friends.md`) and worth little.
- Hidden requests accumulate in the sender's own list until withdrawn; the 20-request limit nudges.
- After a silent removal there is no relation, so the remover can block only once the other asks
  again; the UI should offer *Block* on the friend card.
- Rate limits stay in memory per instance (ADR 0407).

## Alternatives considered
- **Visible declines** or deleting a declined request: tells the sender. Rejected.
- **Answering a request to a blocker with an error, or `201` without a row:** the first tells, the
  second shows in the sender's list. Rejected for a hidden row.
- **One request row per pair** (unique on the unordered pair): resolves mutual requests by the index,
  but cannot hold a hidden request beside the other's real one. Locks in id order do the same job.
- **Counting rows under a lock** for the limits: correct, but only while every path takes the lock;
  CHECKs on counters hold for every path, including cascades.
- **Keeping reports about deleted accounts:** nothing to act on, and it would keep a deleted
  person's name. Rejected.
