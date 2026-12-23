# ADR 0400: User gardens: a silent device account, named later

- Status: accepted; amended by 0425 (the tip's words and anchor; the silent account is shown as a backup)
- Date: 2026-12-08
- Replaces: phase 11's guest-first plan (local gardens, an account only after sign-up)
- Builds on: ADR 0406, ADR 0408, ADR 0409

## Context
The owner wants everyone's progress kept with an account, not only in local storage, without a form
between a student and the timer. The plan (`docs/research/user-gardens.md` §2.1) compared a sign-up
gate, guest-first and a silent device account claimed later. This ADR records the choice and how
the client carries it out (U11, `src/account/lifecycle.ts`).

## Decision
- **Every garden with a finished session gets an account in the background.** The trigger is a
  `session/complete` dispatched in this tab that raises `stats.completed`. A visit, a start, a
  cancel, a completion merged in from another device or tab (`sync/apply`), an import
  (`state/replace`) or a reset never trigger it. Nothing is sent before that moment, and nothing
  is shown at any moment: `POST /v1/accounts`, the record under `studysprout:account`, then the sync
  engine's first push (`If-Match: *`).
- **Never** on a device that chose "Keep my garden on this device only", on a signed-in device, or
  on a device whose named account signed it out (`device-removed`: the sheet asks it to sign in
  again instead).
- **A failure shows nothing and is tried again.** The wish is kept as `studysprout:account-wanted`
  (`'1'`, beside the garden, never in it or its export). It is tried again on a backoff (5 s,
  doubling to 5 min, or the server's `Retry-After`), on `online`, when the page becomes visible
  (outside a backoff), at the next start of the account layer, and at the next finished session.
  A first account is never made at boot: only a wish left by a finished session is.
- **One account across tabs.** Creating takes the Web Lock `studysprout-account-create` and reads
  the record again inside it; an account that arrives after another tab or a sign-in already set one
  is signed out at once (its only device leaving deletes an unnamed account).
- **The switch.** `SILENT_ACCOUNTS` in `src/account/lifecycle.ts` (tested to be `true`). Set to
  `false`, no account is created in the background, and naming the garden in the sheet is the only
  way one comes to exist (the sheet already creates and claims in one step). This is the one-line
  change for the plan's risk 7 (the owner vetoes the silent account). Re-registration after the
  server forgot an unnamed account (ADR 0414) is not creation by the lifecycle and stays on.
- **The naming tip** (plan §2.4) is the only thing a person sees of this before opening the sheet:
  one tip, *"Your garden is growing. Give it a name to keep it on every device."*, after the third
  finished session or 60 focused minutes, whichever comes first (`stats`, so history from before
  the log counts), only while no session is active, pointing at the Garden & sign-in tool. It is the
  core tip `name-garden`, which exists only when the account layer is on (`TipContext.accounts`)
  and is offered only while the garden is unnamed, not "this device only" and not signed out
  elsewhere (`TipContext.naming`). It is retired (`tips['name-garden'] = 'seen'`, merged across
  devices like any tip) when: the sheet is opened while it is relevant; a session starts while it
  was relevant (it had its moment: offered once, never nags); the garden is named; "this device
  only" is chosen; or its × is pressed. It ranks just after the placement, swap and water tips, so
  it is the note shown after that third session.

## Consequences
- The default build has the tip's definition (core is shared with the server, so it cannot test the
  build flag) but never shows or lists it; nothing else of this reaches it (devlog 255).
- Server rows exist only for gardens with at least one finished session.
- "Once" is approximated by "one idle stretch": a tip whose note never got on screen in that
  stretch (its control scrolled away) is still retired at the next start. The tips system does not
  report what it showed; adding that would mean another seam into `ui/tips.ts`.
