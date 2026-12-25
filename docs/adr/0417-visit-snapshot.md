# ADR 0417: The visit snapshot: derived on the server, an allow-list, month precision

- Status: accepted; amended by ADR 0422 (seeds of older plants) (core and server, U14; the client half is U15 and U16)
- Date: 2026-12-23
- Builds on: ADR 0402, ADR 0410, ADR 0415, ADR 0416

## Context
A friend may visit a garden (plan §3.4, §4.2). The garden document holds far more than a visit may
show: task names, study times, lengths, the log, statistics, schedules, settings, sessions in progress and
the herbarium. Plant ids hold the time they were made. The plan asks for a snapshot derived on the
server; it leaves open what happens to gardens saved earlier, the exact refusals, and what the
friends list says.

## Decision

### What is in it
`{ v: 1, gardens: [{ sceneryId, plants: [{ speciesId, slotId, seed, bloomed: 'YYYY-MM' }] }] }`
(`src/core/visit.ts`). Each field is copied by name; nothing is removed from a copy of the document,
so a field added to the garden later stays private until somebody adds it here.
- **The month is UTC.** A plant that finished within hours of a month's end may show the neighbouring
  month. Using the person's own zone would tell the server, and friends, where they live.
- **Plants are sorted by spot**, because the document's order is the order they were grown in.
- **No ids, no revision, no save time.** The revision would count every save.
- **Ids must be plain** (`a-z`, `0-9`, dashes, 64 at most) and a garden holds at most 400 plants: a
  hand-made document cannot send text or bulk to a friend. The server does not know the species list,
  so the reader drops unknown species too.

### Plant seeds no longer come from the clock
Friends get the seed, so that a plant looks the same to them. Seeds came from a stream started with the
time the page was opened, and the generator can be run backwards: a script recovered that time to the
millisecond from one seed. `main.ts` now starts the stream from `entropySeed()` (`core/rng.ts`, the one
place randomness comes from; it reads `crypto.getRandomValues`). Under `?dev` it keeps the clock, as
before, so a pinned time or `sprout.seed(n)` reproduces a garden.
- **Plants grown before this change keep their old seeds**, so for them a determined friend can still work
  out when the page was opened. Changing those seeds would repaint them. The owner decides before
  visits are released: keep the look, or give old plants another seed in the snapshot only.
- Seeds from one opening of the page still belong to one stream, so they can be recognised as grown in
  the same opening. That says nothing about when.

### Where it is made
- **On every `PUT /garden`**, in the same statement as the document.
- **Gardens saved before this: derived on read, once.** The first visit or friends list that meets an
  empty (or older `v`) snapshot derives it from the stored document and stores it, only over the revision
  it read and without changing the revision. A new `v` needs no migration for the same reason.

### Who gets it
`GET /v1/friends/:id/garden` answers only with a friendship row and `visibility = 'friends'`, checked in
the statement that reads the garden. Everything else is one `403 resting` with the same body and
headers: only me, a stranger, a block either way, a removal, a waiting request, oneself, an unknown or
malformed id. The plan's `404` is dropped, since it would tell some of these apart. A friend's open
garden that was never saved is an empty snapshot.

### The friends list
Each friend has `garden: { gardens, plants, mostPlanted } | null`, computed from the same snapshot;
`null` means resting. So a friend can tell that a friend's garden is closed, which the plan allows (they see
a closed gate). `friend` in the accept and redeem answers has it too. The export leaves it out: it
is about the friend, not the person exporting.

### The reader
`readSnapshot(raw, world?)` returns null for anything that is not a snapshot and skips what this build
does not have (species, garden, spot). `snapshotToState` gives a valid garden with plants only, dated noon
on the 15th (the same month in every time zone), and ids made of the plant's own fields, so views that
keep paintings by id never show one friend's plant for another's.

## Consequences
- A visit reads one row. A write costs one pass over the plants.
- A friend who looks often can notice when a new plant appears. Showing plants at all implies it.
- `plantedAt`, `sessionMinutes` and `taskName` of a visited plant are placeholders: the visit's plant card
  must show only the species, its note and the month.

## Alternatives considered
- **Copy the document and delete private fields:** a new field would leak by default. Rejected.
- **Deriving on each visit:** reads and validates up to 4 MB per visit, and 50 of them per list. Rejected.
- **A backfill migration:** SQL would repeat the allow-list and the schema migrations, or the start
  would walk every garden. Rejected.
- **Clients publish their snapshot:** a friend would have to trust it, and older clients would not send
  one. Rejected.
- **`404` for unknown ids:** tells an existing account from none. Rejected.
