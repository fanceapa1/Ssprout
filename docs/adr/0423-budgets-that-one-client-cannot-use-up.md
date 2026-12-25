# ADR 0423: Budgets that one client cannot use up for the others

- Status: accepted
- Date: 2026-12-25
- Amends: ADR 0407 (IPv6, waits), ADR 0409 (when a page syncs, how long it waits), ADR 0410 (sizes), ADR 0420 (client address), ADR 0422 (growth)

## Context
A second review of the server, before accounts open, showed in a copy:

- Sixteen saves of 4 MB used up the 64 MB by which the gardens of one address may grow in a day. Everybody behind that
  address (a school, a mobile carrier) then got `429` for 24 hours on every save that grew, and an open page
  waited that long.
- Reads had no byte limit. 300 reads a minute of a 4 MB garden are 1.2 GB: one anonymous token could use up the
  host's 5 GB for the month in five minutes, and then everything on it stops.
- We took the host's word on client addresses for more than it says. A Neon [template](https://neon.com/functions/templates/handle-form-submissions)
  says that Neon sets the first `X-Forwarded-For` entry to the real address. The [custom domains page](https://neon.com/docs/compute/functions/custom-domains)
  says that a caller's `X-Forwarded-Host` is overwritten, and nothing about `X-Forwarded-For` (both read 2026-12-25).

What a garden needs, measured with sessions as the app writes them (log entry and pressed flower, long task names):
588 bytes a session, 100 gzipped.

| Study | Raw | Gzipped |
|---|---|---|
| 1 session a day, 1 year | 0.2 MB | 37 KB |
| 3 a day, 1 year | 0.6 MB | 108 KB |
| 3 a day, 5 years | 3.1 MB | 533 KB |
| 8 a day, 3 years | 4.9 MB | 848 KB |

## Decision

### Growth
- **Small growth never depends on others.** An account may always grow by 64 KB a day (over 100 sessions), whatever its address has used.
- **Beyond it the account pays first** (8 MB a day), then its address (128 MB a day, was 64).
- **What was refused, or lost the race, costs nothing** (`take` in `ratelimit.ts`), so asking again does not use up a budget.

### Reads
- Every answer that carries a garden or a snapshot is paid for before it leaves the database: `GET /garden`, the `412` of a lost race, the
  export, visits and the friends list. The size is known without reading the document.
- **The price** is the raw size × 1.5 for a gzipped answer and × 2.5 for a plain one. Neon counts "all outbound data through the
  Neon proxy" ([network transfer](https://neon.com/docs/introduction/network-transfer)) and does not say whether a function's own queries are free, so the way from the database counts too.
- **Budgets:** an account 20 MB an hour and 40 MB a day, an address 60 and 100, everybody together `TRAFFIC_DAY_MB` (140 on Neon:
  4.2 GB in 30 days, the rest is for backups).
- `304` and saves cost nothing.

### Size
- **The raw limit stays at 4 MiB.** A much smaller one was asked for, but the table does not allow it: 3 sessions a day fill
  4 MiB in six and a half years, 8 a day in two and a half. The byte budgets do what a smaller limit was meant to do.
- **New: 1 MiB gzipped.** A real garden of 4 MiB packs to about 700 KB. What does not pack is not a garden.
- Over either limit the answer is `413`; the app says *Your garden is too big to sync. It is still saved in this browser.* It still
  takes in other devices' changes and tries again every 30 minutes.

### Waiting
- A client waits at most 15 minutes after a `429`, whatever `Retry-After` says.
- It keeps showing when it last saved. After 30 minutes it says *Our server is busy. Your garden is safe in this browser and will sync by itself.*

### Addresses
- An IPv6 client counts as its /64 **and** as its /48, which has 16 times the budget: one customer may hold all 65,536 networks of a /48. A
  /64 over its own limit is not counted on the /48, so it cannot lock out its neighbours.
- `CLIENT_ADDRESS` may be `x-forwarded-for` (first entry), or `x-forwarded-for-last` for a host that adds the real address to
  what the caller sent. It is a GitHub variable: changing it needs no commit.
- `npm run deploy:check` first uses up this computer's own limit and then tries to get around it with made-up addresses. If one is
  believed, or nothing could be proven, it ends with `DO NOT OPEN ACCOUNTS`.

### A page that hides or sits open
- Hiding the page (a locked phone) sends a waiting change at once: with `keepalive` under 60 KB, else as a normal sync.
- A tap, a key or the window's focus asks the server when the last sync is over 5 minutes old.

## Alternatives considered
- **Cloudflare in front of the API** would hide the host and stop floods. Neon's custom domains must be "DNS only", so it would
  take a Worker that calls the function's own address and proves itself with a secret. Kept as the next step if both header settings fail.
- **Counting every small answer:** a refusal is as big as a small answer, so counting them saves nothing.
- **A smaller document** (pressed flowers repeat the log; packed bytes in the database): the real way to cheaper reads and more years. A schema change, left for later.

## Consequences
- A garden near 4 MiB can be read about 3 times an hour and 6 times a day in full. One of three years at 3 sessions a day: 14 times a day.
- One address can still take 100 of the 140 MB of a day, and two of them all of it. Then full reads wait until the next day, for everyone, but the
  month is safe and saves go on where no newer garden has to be read first.
- Floods of small requests are held only by the request limits (1,200 a minute per address); they still cost traffic and calls.
- A full read costs about five more small writes to the database.
