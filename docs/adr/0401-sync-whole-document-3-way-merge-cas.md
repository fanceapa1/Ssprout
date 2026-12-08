# ADR 0401: Sync the whole document, with server revisions, a 3-way merge in the client and compare-and-swap on the server

- Status: accepted
- Date: 2026-12-08
- Plan: `docs/research/user-gardens.md` §5.3

## Context
Phase 16 puts one garden on several devices. Each device works offline, so two copies change
apart and must become one again without losing or doubling a minute of study. The garden is
already one JSON document (`GardenState`, schema v5) with a hand-written validator.

## Decision
- **The unit is the whole document**, versioned by a server revision. The server keeps one row per
  account (`revision`, `schema_version`, `doc`) and does compare-and-swap only:
  `UPDATE … WHERE revision = $n`.
- **Each device keeps a base**: the last document it agreed with the server on, and its revision.
- **Sync** is pull, merge, push. Pull: on a new revision, `next = mergeGardens(base, local,
  remote)`, apply `next`, `base = remote`. Push (if `changed.remote`) with `If-Match`; on 200
  `base = next`; on 412 the response carries the current document: merge again against it and
  retry (at most three times, then back off).
- **Every conflict is resolved once, in the client that lost the race.** The merge is a pure
  function in `src/core` (ADR 0403), so the server and tests can import it. It need not be
  symmetric, because the losing device's result is what every device then pulls.

## Consequences
- The server stays one table and one conditional update; deletions come free from the base.
- The merge is unit-testable with seeded random scenarios that model the protocol (devices with
  their own bases, lost races, merging again): `src/core/merge.property.test.ts`.
- Edits that replace the garden (`state/reset`, an import) cannot be merged: the log and pressed
  flowers are unions. The account flows treat them as a new garden or a combine (`base` null).
- The document grows with the log (about 100 KB gzipped after three years, estimated). Above
  512 KB gzipped the plan is re-opened (yearly log chunks).

### Rejected
- **Last writer wins on the whole document**: loses a device's offline study.
- **Replaying actions from both devices**: replayed actions become no-ops (a spot held on one
  device makes the other's `session/start` invalid), and that session and its minutes vanish.
- **Per-record CRDTs with tombstones**: right for real-time collaboration, but it needs tombstones
  and per-field clocks everywhere and a server that understands records; more than one person's
  garden needs.
