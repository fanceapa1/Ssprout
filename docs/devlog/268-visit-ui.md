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

## Left
- **Not joined yet.** The branch imports `ui/kit`, `ui/account/shell` and
  `render/view-store`, which are still on their own branches, so it does not type-check alone.
- To join: call `attachVisit(shell, createVisitDriver(…))` in `account/index.ts` and offer the handler as
  `sprout.account.visits`; in `main.ts`, give the account layer the view store, the host's `whenReady` and
  the renderer's `drawOverview`, drop the hit test's visit guard, and read `viewedSlots` from the view
  store.
- `accounts-visit.spec.ts` has not run, and no state has been looked at yet.
