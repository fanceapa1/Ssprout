# 259 · U14: The visit snapshot

## What
Everything a visit needs below the UI (plan §3.4, §4.2, §4.3; ADR 0417).
- `src/core/visit.ts`: `visitSnapshot`, `readSnapshot`, `snapshotToState`, `visitSummary` and the wire
  types (`VisitAnswer`, `VisitSnapshot`, `VisitSummary`).
- The server stores the snapshot with each `PUT /v1/garden` and serves `GET /v1/friends/:id/garden`
  (`server/src/routes/visit.ts`). Gardens saved earlier: derived on the first read and stored
  (`server/src/garden-snapshot.ts`).
- `GET /v1/friends` has `garden: { gardens, plants, mostPlanted } | null` per friend (null: resting), and
  so has the `friend` of the accept and redeem answers.
- One new error code, `resting`, in `src/account/wire.ts` and the sheet's exhaustive switch.

## Found on the way
Plant seeds gave away when the page was opened: the controller's random stream started from the clock,
and one seed is enough to run it backwards. A script found the exact millisecond. `src/main.ts` (two
lines) now starts the stream from `entropySeed()` (`core/rng.ts`); `?dev` keeps the clock.

## Tests
`src/core/visit.test.ts` (the allow-list over 300 random gardens with a secret in every other field),
`server/src/routes/visit.test.ts` (one refusal for eleven reasons, compared byte for byte), and updates to
the garden and friends tests. Rows VS1.1 to VS1.5 in `docs/TESTING.md`.

## Left
- **The owner, before release:** plants grown before the seed fix still carry the old seeds (ADR 0417).
- **U15:** a card with `garden: null` is resting; `mostPlanted` may be a garden this build lacks.
- **U16:** pass `readSnapshot` a `world` from the registries; `faunaSeen` is empty in a visit state, so
  the bus filter must drop creature arrivals.
- **U17:** the plant card shows the month of `completedAt` only.
- Not proven on a live Postgres (the tests run on PGlite).
