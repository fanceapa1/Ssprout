# 241 · U0: User gardens, the plan

**What.** I wrote the research and plan for phase 16, user gardens, in
`docs/research/user-gardens.md`. It covers accounts with progress on a server, friends, and
visits to other people's gardens. This was planning only: no code changed, no ADR files were
written, and `docs/ROADMAP.md` was not touched (the orchestrator copies the task table from §8.1).

**Decisions.** The summary at the top of the plan lists every decision made for the owner, each
open to veto. The main ones:
- **Accounts:** a silent device account is created at the first finished session and named later
  with a sign-in name and password. There is no sign-up wall, and this replaces phase 11's
  guest-first. There is no email; a six-word garden key is the recovery.
- **Sync:**
  - The local document stays the working copy.
  - Sync is whole-document, with a 3-way merge in the client and compare-and-swap on the server.
  - Schema v5 adds pressed-flower ids and `activeSince`, so sessions from two devices merge
    without loss.
- **Friends:** found by word codes, single-use invite links or QR, never by search, with no
  messages. Friends see plants and wildlife only.
- **Visits:** they happen in the page through a view store, in the visitor's time of day.
- **Stack and release:** Fastify and Postgres as phase 11 chose, with PGlite for tests and local
  development (no Docker). The feature stays hidden behind `VITE_API_URL` plus `?accounts` until
  the owner releases it.

**Checked in the repo.**
- Phase 11 left nothing: no branch, no ADRs in 0260–0279, only the roadmap line and a note in
  devlog 63.
- Garden systems read `ctx.store`, and of the bus events they hear only `session:water`. That is
  what makes a read-only visit store possible.
- Closed-app completion is deterministic (`completionTime`).
- Stats change only together with log entries, so the counters merge as deltas.
- Two tabs overwrite each other's `localStorage` today.

**Web research (facts only).** I checked:
- OWASP's Argon2id floor;
- PGlite as in-process Postgres for Node tests;
- current free tiers for hosts (secondary sources, marked *verify*).

**Left / for others.**
- `docs/ARCHITECTURE.md` › State still lists two scenery ids, while the code has four. U1 fixes
  it.
- `SPEC.md` › Non-goals lists accounts and social features. U12 and U18 change it, and
  "streaks/penalties" stays a non-goal.
- Owner steps: choose a host, a privacy page and age wording (a legal check), and the release
  go-ahead.
- U1 and U2 can start now, in parallel.
