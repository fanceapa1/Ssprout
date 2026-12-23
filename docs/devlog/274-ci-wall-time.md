# 274: CI wall time

**What.** `ci.yml` runs ten jobs side by side: `check` (unchanged), eight e2e shards instead of
three, and the account specs in their own job. On `main`, a started run is no longer cancelled by
the next push.

**Why.** A run took 14–20 min and the last one was cancelled at the 20 min job limit: e2e shard 3
ran its tests (12 min) and then the account specs (7.4 min). The longest job of the five other
runs looked at was 14–19 min. Pages deploys only after CI, and a push during a run
cancelled it, so frequent pushes delayed every deploy.

**Measured** (six runs of 2026-12-23). `check` 241–368 s, of which unit 221–350 s. E2E test steps
550–960 s, account specs 265–443 s, `npm ci` about 4 s, Chromium install 15–40 s, build 3 s.
The per-test durations from the logs, replayed through Playwright's shard split (it reproduces the
observed assignment), give the longest shard's test time with 2 workers:

| Shards | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|
| Longest, mean durations (s) | 852 | 591 | 581 | 437 | 493 | 349 |

**Expected.** `check` 4–6 min, e2e shards 4–7 min, `accounts` 5–8 min: a run of about 7 min.
No run of the new layout has been seen yet. No test is left out: on the measured commit the eight
`--list` shards added up to all 364 default tests, and `accounts` runs the other 38.

**Deploy gate.** `pages.yml` is unchanged: it needs the whole CI run to conclude `success`.

**Left.** The split is by count, so new slow tests can unbalance it (`docs/TESTING.md` › CI). The
account specs are growing; shard their job in two when it becomes the longest.
