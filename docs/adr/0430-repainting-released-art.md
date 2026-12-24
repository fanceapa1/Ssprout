# ADR 0430: Repainting released art

- Status: accepted
- Date: 2026-12-24
- Builds on: ADR 0060 (growth continuity), 0226 and 0238 (paint in parts), 0227 (paint cache and version), 0399 (the coast's shipped still)

## Context
The first gardens look simpler than the coast, and the owner asked for better artwork in them
(`docs/research/art-refresh.md`). People have plants there. Several painters will work at once, on
painters whose output is pinned by recording hashes, stored in visitors' caches and paid for at every
first visit. The speed work has just been finished and must hold.

## Decision
- **Same garden.** A repaint changes marks, not places: no change to geometry, layout numbers, slots,
  perches, the camera, sprite boxes, a species' size, anchor or stages. No saved state changes, so there
  is no migration. A plant keeps its seed and its shape; it is painted better.
- **Caches need nothing by hand.** The paint version is a hash of the painters' files (ADR 0227), so a
  repaint makes a new version and old entries are dropped. Never add a manual version or key suffix.
  Each deploy with a repaint costs every visitor one repaint, so merged repaints go out **in batches**.
- **Shared painters are frozen.** What more than one garden uses is imported, not edited. A variant is a
  new file. Another garden's pins changing in a repaint branch is a fault, not something to re-record.
- **Pins.** A task may re-record only the hashes of what it repaints, after the pictures were looked at,
  in a last commit of its own (`test(scene): pin the repainted trees`), from a fresh process. Structural
  tests (bounds, slots clear, parts, determinism) are not loosened. After each merge the pins of a file
  two branches touched are recorded again from the merged code. A conflict in a hash is never settled by
  choosing a side.
- **Budget.** Each part 20 ms or less. A step, and its garden's total, at most 25 % above the reading
  taken before the task on the same machine; the stored PNG at most 25 % larger; a species or creature at
  most 1.5× its own time and inside the 127 ms species ceiling. The 25 % is for the whole refresh of a
  garden, not for each task: a later task measures against the first reading.
- **Evidence.** The devlog names before and after pictures (overview, close, night, phone, planted) and
  the readings.
- **Stills.** A repaint of the coast's overview retakes its shipped card (ADR 0399). The other gardens'
  cards follow their paintings.

### Rejected
- **Old art for existing gardens, new art for new ones.** Two sets of painters to keep and test.
- **Leaving pins out during the refresh.** An unwanted change in another garden would go unseen.

## Consequences
- One repaint per visitor for each deploy that carries a repaint.
- Friends' gardens are painted from their state, so visits show the new art too.
- Painters that share a pin file cannot both merge without a new recording in between.
