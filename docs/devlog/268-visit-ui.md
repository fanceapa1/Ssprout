# 268 · A3 (U17): the visiting UI

## What
`src/ui/visit/`: *Visit* in the friends list calls `shell.visit.current().visit(friend)`. It loads,
closes the list, puts the friend's garden on the stage and a bar across the top with *Back to my
garden*; `Esc`, Back, a reload and a planned session's *Start* also go home. The dock shows their
gardens, plant cards say the species, its note and the month it bloomed, and what belongs to your own
garden is hidden. A session of yours runs on; when it completes, a toast says so. ADR 0419.

## Why
The owner asked for visits in a conventional interface; `docs/research/accounts-ux.md` §9 is the
specification.

## Found on the way
- The bar covered the corner tools: `#ui`'s own padding beats a class, so the page did not move down.
- The scenery host ends a visit it cannot paint (ADR 0429). The bar follows it through `driver.onChange`.
- `sprout.sync()` can end `unsynced`: a creature first seen meanwhile is saved a moment later.
- After a window resize the stage is empty or stretched until it has repainted. Pictures wait for it.

## Checked
Every state by eye at 1470×752 and 390×844: loading, the visit, a plant card, their gardens, a garden
with no plants, a running session, a bloom, a planned session, *Only me*, offline, removed.

## Left
- A friend's other garden has a card picture without plants until it has been on the stage.
- Sound stays your own garden's.
