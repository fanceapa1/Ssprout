# ADR 0414: The unnamed-account lifecycle

- Status: accepted
- Date: 2026-12-08
- Builds on: ADR 0400, ADR 0406, ADR 0409

## Context
An unnamed account is created at the first finished session (ADR 0400) and has exactly one device.
The server deletes it after 13 calendar months unseen, or at once when its only device signs out
(docs/systems/accounts.md). Its device can come back to `401 unknown_device` (plan §2.11). A named
device gets the same answer when it was signed out from another device. The two need opposite
handling, and the engine (ADR 0409) treats both as `paused: device-removed` and clears the record.

## Decision
- **The lifecycle remembers the last signed-in record's kind** (from the account store's
  notifications). When the engine pauses `device-removed` and that record was **unnamed**, the
  lifecycle forgets the old account's base, sets the creation wish and creates a new unnamed account
  at once, in silence (with the same retries as ADR 0400). The engine resumes on the new record and
  pushes the whole garden with `If-Match: *`: nothing is lost, nothing is asked. Not on a device
  that chose "this device only".
- **A named one is left signed out.** The garden stays; the sheet says *This device was signed out.
  Sign in to keep it in step.*; no account is made in its place, the naming tip is not offered, and
  finished sessions do not make one either. Signing in again goes through `lifecycle.signedIn`: the
  same garden (same `createdAt`, the base kept per account) merges by itself and is in step at once;
  another garden meets it (ADR 0411).
- **Retiring the naming tip** belongs to the lifecycle, not to `tipsRetiredBy`: the core rule cannot
  know whether the account layer offered it (ADR 0400).

## Consequences
- The kind is known only while the page lives. After a reload between the engine clearing the record
  and the new account (a moment), the device looks fresh: it gets a new account at its next finished
  session, and its garden is kept meanwhile.
- `device-removed` itself does not survive a reload (the engine's status is in memory): a named
  device signed out elsewhere then shows the fresh-device sheet and would get a new unnamed account
  at its next finished session. Its garden is kept either way, and signing in again merges it. A
  persisted "signed out elsewhere" mark is a gap for the engine (devlog 255).
