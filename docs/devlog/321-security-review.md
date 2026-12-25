# 321 · Security review before accounts go public

**Why.** Accounts, sync, friends and visits are about to leave `?accounts`. Task U19: read them as an attacker would, prove
what is wrong, fix it. Decisions are in ADR 0422.

**Found and fixed.**
- A sign-in with the old password that met a password change stayed signed in; a hash upgrade could even bring the old
  password back; one recovery key could be used twice at once.
- A signed-in device could set a new password without the old one for 24 hours.
- Limits were lost at a restart and counted per copy. An IPv6 client had a fresh allowance per address.
- Ten bad guesses locked a name for everybody, the garden key included.
- Hashing had no cap: a burst of sign-ins could take all the memory. The first unknown name on a fresh copy took two hashes.
- One address could fill a 500 MB database in a few hours. Nothing deleted what the privacy text says is deleted.
- A database URL without `sslmode` went over the internet in the clear.
- Logs held friends' ids and any query. A database error could bring a piece of a document (`where`).
- `?dev&api=` in a link could send the token to another server where the page's policy did not stop it.
- Seeds of older plants told a visitor when the page was opened.
- Vite and parse5 had advisories (development only): 8.3.7 and 8.1.1. The packages the server ships had none.

**Looked at and sound.** Every route checks the owner in the statement that reads or writes. All SQL takes parameters
(column names come from two fixed words). Names and task names reach the page as text nodes only. Task names are not in a
visit or a friends list. Imports go through the same validation as storage. The service worker leaves API answers alone.
Deletion leaves no row in any table that names the account; the export has everything but hashes, the visit salt, and
what others did (blocks and reports against the person).

**Tests.** Rows SV2.8 to SV2.12, SV3.8 and SV4.7 in `docs/TESTING.md`. The server tests run on a real Postgres in CI. The
production bundle was started by hand: 60 accounts then `429` under changing `X-Forwarded-For`, 60 sign-ins at once
answered within a second, no id or query in the log.

**Left.**
- The host's forwarded address must be checked on the first deploy: a forged `X-Forwarded-For` must not change it.
- The site's headers (`frame-ancestors`, HSTS) are the host's.
- A longer list of common passwords is the owner's call.
- Vite 8.4 is out; only the patch was taken.
