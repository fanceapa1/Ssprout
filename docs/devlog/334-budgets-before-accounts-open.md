# 334: Budgets before accounts open

A reviewer used up a shared address's day with sixteen saves, and could have used up the host's month with one token.

## What
- Growth: an account may always grow by 64 KB a day; beyond that comes its own budget, then its address's. Refused or lost saves cost nothing.
- Bytes read are budgeted per account and address (hour and day) and for everybody (day), before the garden leaves the database.
- The raw limit stays at 4 MiB: measured, 3 sessions a day fill it in 6.5 years. 1 MiB gzipped is new.
- The page waits 15 minutes at most after a `429`, and has words for a busy server and for a garden that is too big.
- IPv6 counts the /48 too. The last `X-Forwarded-For` entry is a setting. The preflight tries to get around its own refusal and says when accounts must stay closed.
- A locked phone sends at once; a touched page asks when its last sync is 5 minutes old. The settings check warns without a backup key.

## Checked
Each point had a failing test first. On the built server: 40 saves of 3.9 MB from one address, 33 passed, and a new person behind it could
still save; 290 plain reads of 3.9 MB, 2 served (7.6 MB instead of 1.1 GB), `304` still answered.

## Left
- The forged address on the real host: only the preflight there can tell.
- Whether Neon counts a function's own queries as traffic is not documented; we assume it does.
- A smaller document format: 588 bytes a session, much of it twice. Heavy users reach 4 MiB in about two and a half years.
- Several tabs: only the one that syncs asks when touched.
- Floods of small requests, short of putting Cloudflare in front.

ADR 0423.
