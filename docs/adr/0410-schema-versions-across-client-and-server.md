# ADR 0410: Schema versions across client and server

- Status: accepted (server half; U12 adds the release-order rule to ARCHITECTURE and U6/U7 the client half)
- Date: 2026-12-08
- Builds on: ADR 0401, ADR 0402, ADR 0405

## Context
The garden document has a schema version (`STATE_VERSION`, 5). The server keeps one document per
account and the browser app is cached by a service worker, so for a while a device can run an older
app than the one that last wrote the document, and a newly released app can meet an older server.
The plan (§5.3) says the server validates with the newest core it was built with, accepts versions
up to its own, and releases go server first. It leaves open the exact answers.

## Decision
- **Release order: the server first, then the client.** A server that is older than a client is a
  fault of release order, not a state to design for; it is answered, not accommodated.
- **The client states its version beside the document**: `PUT /v1/garden` takes
  `{ schemaVersion, doc }` and `doc.version` must equal `schemaVersion` (`422`, path `version`).
  `GET` and `412` answer `{ revision, schemaVersion, doc }` with the version of the stored document.
- **Newer than the server** (`schemaVersion > STATE_VERSION`): `409 server_outdated`, nothing
  written. The client backs off and retries later; it does not drop its local document.
- **Older than the stored document** (`schemaVersion` < the stored `schema_version`): `409
  client_outdated`, nothing written, and no document in the answer (the client could not read it).
  The check is part of the swap (`... AND schema_version <= $declared`), so it holds against a
  concurrent write, and it wins over a stale revision: an outdated client is told to update, not to
  merge. The client stops syncing, keeps working locally and asks the service worker for a new
  version; after the reload it migrates its local document and merges.
- **Older than the server but not older than the stored document:** accepted. The server runs the
  core's `migrate` (any version from 1; `0` and below are `400`/`422`) and then `validateState`,
  with its clock as `now`, and stores the normalised document at its own `STATE_VERSION`. The
  answer's `schemaVersion` says so, and from then on that client is "older than the stored
  document". A document of an older version is validated as that version's shape: what its migration
  accepts is accepted.
- **A newer client over an older stored document** is normal: the answer to its `GET` has an older
  `schemaVersion`, and the client migrates it before merging.

### Garden write rules that go with it
- **The server stores what the core normalises**, not the bytes it was given: unknown keys dropped,
  defaults filled. A document the client's own reducer produced comes back unchanged (tested).
- **The first write is `If-Match: *`** and means "create": it is a `412` when a garden exists.
  Every other write names the revision it replaces. A missing `If-Match` is `428`.
- **Body limits:** 4 MiB of raw JSON (`413`), counted after gzip inflation, which is itself capped
  at 4 MiB so a small body cannot expand without limit. Species ids are not checked against a
  registry (the server has none): an unknown species is kept, as the client keeps it.
- **The visit snapshot column is nullable** (the plan's table says `not null`): U14 fills it, and
  until then every write stores `null` through one function, `deriveVisitSnapshot`.

## Consequences
- A client can tell "update me" (`client_outdated`), "retry later" (`server_outdated`), "merge and
  retry" (`412`) and "my document is broken" (`422 invalid`, with a path) apart by `error` code.
- A schema bump needs the server released and migrated before any client that writes the new
  version; the stored documents of the old version are served as they are until someone writes.
- A device that kept an old tab open is moved to the new schema by its first write and then waits
  for its reload; it loses nothing because the old document migrates up.
- A client older than the stored document can never push, even a harmless change, until it updates;
  that is the point: it cannot merge what it cannot read.
