# 258 · A0: the accounts, friends and visits UX specification

## What
`docs/research/accounts-ux.md`: what the account, friends and visit UI tasks build, with exact copy,
states, wireframes, file ownership, shared parts, selectors and the specs that change. ADR 0425 records
the decision. ADRs 0400, 0411 and 0412 and the plan point to it. Docs only.

## Why
The owner found the accounts build functional but not intuitive and asked for a conventional experience.

## Found while reading the code
- A dialog added after start misses the close handling in `ui/index.ts`; the host's `addDialog` fixes it.
- A guest's import also pauses sync as `replaced`; the spec resolves it without a question.
- Specs outside `accounts-*.spec.ts` do not run in the accounts project, so the plan's names changed.
- The visit engine (U14, U16) is not on `main`; the visit UI starts against a fake driver.

## Left
- Nothing was prototyped or tried with a person; the layout widths are arithmetic from today's CSS.
- For the owner to veto: Friends in the menu instead of the dock; login by recovery code dropped.
- `docs/systems/accounts.md` and `ui.md` still describe the sheet; the account task updates them.
