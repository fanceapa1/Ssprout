# Deployment

How the app gets to its own domain (ADR 0420). The address and the move from the old one are ADR 0421's
(`docs/systems/site.md`, `docs/systems/move.md`); the server's own limits are ADR 0422's.

## What runs where

| Part | Where | What decides it |
|---|---|---|
| Site, `https://<domain>` | Cloudflare Workers static assets: files only, none of our code runs there | `npm run build:own`, `deploy/site.ts` |
| API, `https://api.<domain>` | Neon Functions, Frankfurt, function `api` | `server/src/neon.ts`, `deploy/neon.ts` |
| Database | Neon Postgres, the same project, the default branch | `server/migrations/` |
| Nightly clean-up, 02:10 UTC | a Neon schedule trigger that calls the API | `deploy/neon.ts`, `server/src/upkeep.ts` |
| Nightly backup, 02:37 UTC | GitHub Actions | `.github/workflows/backup.yml` |
| Deploys | GitHub Actions | `.github/workflows/deploy.yml` |

`www.<domain>` leads to the bare domain by a Cloudflare redirect rule that the owner makes once ([free, 10 rules](https://developers.cloudflare.com/rules/url-forwarding/)); the
configuration cannot do it, as static files have no [redirects between hosts](https://developers.cloudflare.com/workers/static-assets/redirects/).

GitHub Pages goes on as before (`pages.yml`); neither workflow knows of the other.

`deploy/` has its own `package.json` and lock file (the Neon and Cloudflare command-line tools, the
encryption library), so working on the app never installs them: `npm ci --prefix deploy`.

## Settings

On GitHub under Settings > Secrets and variables > Actions. Until they exist, `deploy.yml` and
`backup.yml` say so and do nothing; a run started by hand fails and lists what is missing
(`deploy/inputs.ts`). Both API addresses follow from the domain.

| Name | Kind | What |
|---|---|---|
| `SITE_DOMAIN` | variable | the bare domain, `example.com` |
| `NEON_PROJECT_ID` | variable | Neon > project > Settings |
| `BACKUP_PUBLIC_KEY` | variable | the line starting with `age1` from `npm run backup:keys` |
| `CLIENT_ADDRESS` | variable, optional | how the function finds a visitor's address: `x-forwarded-for` (first entry, also when absent) or `x-forwarded-for-last`; see Client address |
| `API_HOST` | variable, optional | `render` for the fallback; absent means Neon |
| `NEON_API_KEY` | secret | a key limited to this one project |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secrets | the "Edit Cloudflare Workers" token, this account and domain only |
| `RENDER_DEPLOY_HOOK_URL` | secret, fallback only | Render > service > Settings |

There is no database password among them: the jobs ask Neon for the address each time
(`deploy/with-database.sh`), mask it in the log and keep it nowhere.

Two switches are in the code and are turned on the day of the move, not before: `ACCOUNTS_RELEASED`
(`src/account/flags.ts`) and `moved` with the real address in `site.config.ts`. Before that, accounts on
the new domain open with `?accounts`.

## A deploy

After CI passes on `main`, or by hand (Actions > Deploy > Run workflow):

1. **Settings.** Checks the inputs, and that the commit is or was on `main`. Warns if the nightly backup is off or `BACKUP_PUBLIC_KEY` is missing.
2. **Migrations, tried.** `npm run db:migrate -- --dry-run` runs the pending ones for real in one
   transaction and rolls it back. Always over the direct connection; the pooled address is refused.
3. **Migrations, applied.** Each in its own transaction, under a lock.
4. **API.** `neon deploy` uploads `server/dist/function/index.mjs` as it was built, sets its variables, the
   nightly trigger and the smallest compute size.
5. **Health.** Waits for `/v1/health` to answer with the version of this commit (`0.1.0+abc1234`), first on
   Neon's own address (must pass), then on `api.<domain>`. That one is a warning: Neon names the target of its DNS record only
   now, so on the first deploy the run's summary says which `CNAME` to add in Cloudflare (DNS only, never proxied).
6. **Site.** `npm run build:own` with `SITE_URL` and `VITE_API_URL` (it writes `_headers` too, `docs/systems/site.md`);
   `deploy/site.ts` writes the wrangler configuration; `wrangler deploy` uploads `dist/` and connects the domain.

The API goes first because a new client may need it (`docs/systems/sync.md`). One deploy runs at a time and
none is stopped halfway. **What to deploy: check** does everything except change something.

**Migrations must suit the version before them.** The old API answers for a minute or more on the new
schema, and going back deploys an older API on it. So add first; remove a column only in a later release.

## The function

`server/src/function.ts` turns `fetch(request)` into Fastify's `inject()`; `server/src/neon.ts` is the entry.
`main.ts` stays the entry for a server that listens (local use, Render).

- **Built once per copy**, on the first call. A start that failed (a bad setting) answers `503` and is tried
  again on the next call; the reason is in the log as `Configuration error: …`.
- **Bodies are bytes.** gzip passes through both ways. Reading stops at the garden's wire limit, and
  Fastify answers its usual `413`. `204`, `304` and `HEAD` have no body. Headers that describe one
  connection (`Connection`, `Transfer-Encoding`, `Content-Length`, …) are left to each side.
- **Client address.** `CLIENT_ADDRESS` says which entry of `X-Forwarded-For` is the visitor: `x-forwarded-for` the first,
  `x-forwarded-for-last` the last. Without it, or with no valid address there, everyone counts as one
  client, and the log warns once. Whether an entry can be trusted is the host's doing: see Client address below. `TRUST_PROXY` is for `main.ts`.
- **Pool:** 4 connections per copy (`DATABASE_POOL_MAX`), to Neon's pooled address.
- **The database is away** (asleep, restarting, full, out of its monthly hours): `calmDb` (`db-down.ts`)
  answers `503 unavailable` with `Retry-After: 30`. The client treats every 5xx as offline: "Offline. Changes
  are saved in this browser and will sync later." A connection that died while the copy slept is replaced
  once, for a read or a transaction that had not begun; a write is never sent twice.
- **The nightly call** is `POST /internal/upkeep`. Neon removes `X-Neon-*` headers from everyone else's requests, so
  `X-Neon-Trigger-Invocation-Id` shows who calls. Without it, and anywhere but on Neon, the path is a
  `404` like any unknown one. A failure answers `503` and Neon tries again. Running it twice is harmless.

Locally: `npm run server:build`, then `PORT=8930 npm run server:function` serves the built function behind a
small stand-in for the host (`server/src/dev/serve-function.ts`).

## Tests

- `npm run test:function` runs the server's own route, account and app tests again, each request over HTTP into
  the function and back (`server/src/test/via-function.ts`).
- `function.test.ts`, `db-down.test.ts`, `migrate-cli.test.ts`, `deploy/*.test.ts` and `scripts/preflight.test.ts` run with `npm test`.
- `E2E_API=function npm run e2e:accounts` runs the account specs against the function; CI runs them both ways.
- CI's Postgres job migrates a new database, then dumps and restores it with the nightly job's own scripts.

## Preflight

```sh
npm run deploy:check -- example.com
npm run deploy:check -- example.com --commit <commit>     # and it must be this version
```

One line per check, `PASS`, `FAIL` or `SKIP`: names and certificates, the page, its headers and caching, health
and version, CORS both ways, a made-up nightly call, one throwaway account
(create, save gzipped, read, `304`, a refused stale save, delete) and made-up client addresses. It exits 1 on a failure. The address
check uses up your own budget for unknown devices for a minute; nothing else is left behind.

### Client address

Every limit per address hangs on this, and **Neon's documentation does not settle it**. A [template](https://neon.com/functions/templates/handle-form-submissions)
says Neon sets the first `X-Forwarded-For` entry to the real address. The [custom domains page](https://neon.com/docs/compute/functions/custom-domains)
promises that a caller's `X-Forwarded-Host` is overwritten, and does not mention `X-Forwarded-For` (read 2026-12-25). So the preflight tries it: it calls until
this computer is refused, then claims other addresses in the usual headers. **If one gets in, or nothing could be proven, it
ends with `DO NOT OPEN ACCOUNTS`.** Then:

1. Set the GitHub variable `CLIENT_ADDRESS` to `x-forwarded-for-last` (right for a host that adds the real address to the
   caller's list), run Deploy with **api**, and the preflight again.
2. Still refused: accounts stay closed on Neon. Use Render (below; the same check tells whether `TRUST_PROXY` is right), or put a Cloudflare Worker in front that
   calls the function's own address, passes `CF-Connecting-IP` on and proves itself with a secret. That is not built, and Neon's own
   domains cannot be proxied by Cloudflare ("DNS only").

`none` passes the check, as everyone is then one visitor, but 60 sign-ups an hour for the whole world is no way to open.

## Limits and costs

Free plans, read on 2026-12-25 ([Neon](https://neon.com/docs/introduction/plans), [Cloudflare](https://developers.cloudflare.com/workers/platform/pricing/)). At a limit Neon stops; it does not bill.

| Limit | What uses it | At the limit |
|---|---|---|
| **100 CU-hours a month**, 400 hours awake at 0.25 CU | the database, 5 minutes after every last query | the database stops until next month: the app works, sync and sign-in do not |
| 1 GB of data | about 10,000 gardens of 100 KB; new ones are refused at 800 MB (`DATABASE_MAX_MB`) | saves fail |
| 5 GB of traffic | answers, perhaps also what the database sends to the function, and **every backup** (its size before compression). Reading gardens is held to 140 MB a day (`TRAFFIC_DAY_MB` in `deploy/neon.ts`, ADR 0423) | everything on Neon answers `402` until next month |
| 1 million calls, 10 active and 400 waiting function hours | all requests; time between requests is not counted | not stated by Neon |
| Site: requests and traffic | not limited for static files; 20,000 files of 25 MiB | the upload fails |

**Why an open page syncs every 30 minutes** (`PERIOD_MS` in `src/account/sync.ts`; it was 2). The database sleeps after
5 quiet minutes, so one page asking every 2 minutes keeps it awake all day. Changes (after 5 s), opening
the page, coming back to it and coming online still sync at once, and hiding it (a locked phone) sends what waits. What is slower: a second device that sits
open and visible hears of the first one's changes after up to 30 minutes, or when it is touched and its last sync is over 5 minutes old.
Friends' lists and visits never used this timer: lists are read when opened or on return after 5 minutes, visits each time.

**Growing past it:** Neon Launch has no monthly minimum, $0.106 per CU-hour: awake all month at 0.25 CU is
about 180 CU-hours, $19. Keep the fixed size in `deploy/neon.ts`, and set a spending limit first.

## What to watch

- **Neon > Monitoring / Usage**, weekly at first: CU-hours (over 25 a week is too fast), storage, traffic (over 1 GB a week is too fast). Neon
  leaves function hours out of the console's summary.
- **GitHub e-mails** about a failed Deploy or Backup run.
- `neon logs query --source function --service-name neon-function/api`: `database away`, `no client address`,
  `upkeep done`, `Configuration error`.

## Going back

| What broke | Do |
|---|---|
| Site | Actions > Deploy > Run workflow, **site**, an earlier commit. Faster: Cloudflare > Workers & Pages > study-sprout > Deployments > Rollback |
| API | the same with **api** and an earlier commit. Newer migrations stay; the older API must suit them (above) |
| Both | **everything** with one commit. If `STATE_VERSION` went up in between, do not go back past it: gardens saved since are refused by the older API (`server_outdated`). Fix forward |
| Data | restore a backup (below), or Neon > Restore for the last 6 hours |

A later push to `main` deploys the newest commit again, so revert the fault on `main` too.

## Backups

Every night `backup.yml` copies the database with the server's own `pg_dump` version (`deploy/dump.sh`), **restores the copy
into an empty Postgres** (`deploy/try-dump.sh`), encrypts it for the owner's public key
([age](https://age-encryption.org) format, `deploy/seal.ts`), and keeps it as a workflow artifact for 30 days. The repository is
public and so are its artifacts: only the encrypted file leaves the job, and the log names no counts.
Rate-limit counts are left out. The job fails, which e-mails the owner, when any step does.

**GitHub stops schedules** in a public repository after [60 days without activity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). From day 45 without a commit the
job stores its copy and then fails on purpose, every night. Each deploy also warns when the workflow is off.

The copy leaves Neon uncompressed and counts as traffic: at 50 MB, 30 nights are 1.5 GB of the 5. Go weekly then.

### Restore

On the computer that has the private key, in this repository after `npm ci && npm ci --prefix deploy`:

1. Actions > Backup > a run > Artifacts: download and unzip.
2. Try it, changing nothing: `npm run backup:restore -- garden-2026-01-31.sql.gz.age --key ~/study-sprout-backup-key.txt --check`.
   It lists each table and its rows.
3. On Neon, make a new, empty database: a new project in Frankfurt with the same Postgres version. Copy its **direct** address (Connect, pooling off).
4. `RESTORE_DATABASE_URL='…' npm run backup:restore -- <file> --key <key file>`. It is one transaction and refuses a database that has tables.
5. Point `NEON_PROJECT_ID` and `NEON_API_KEY` at the new project, run Deploy, and move the custom domain
   (delete it on the old project first; the `CNAME` target may change).

What was saved after the backup is not lost: each device still has its garden and sends it on its next sync.
Do step 2 once a quarter. The restore reads the whole file into memory, fine to about 400 MB of SQL.

## Keys

| Key | To change it |
|---|---|
| `NEON_API_KEY` | make a new project key, replace the secret, run Deploy with **check**, delete the old key |
| `CLOUDFLARE_API_TOKEN` | Cloudflare > the token > Roll, replace the secret, Deploy with **site** |
| Database password | Neon > Roles > `neondb_owner` > Reset password, then Deploy with **api** at once: running copies keep the old one. Open rate-limit windows start again (their keys are derived from the address) |
| Backup keys | `npm run backup:keys -- <new file>`, replace the variable. **Keep the old private key** until its last backup is 30 days old |

Device tokens and passwords are only stored as hashes; none of these changes signs anyone out.

## Fallback: Render

If something in Neon Functions does not hold, the same server runs on Render's free plan against the same database, unchanged.
`render.yaml` has the settings.

1. Render > New > Blueprint > this repository. It asks for `DATABASE_URL` (Neon > Connect, **pooled**) and `ALLOWED_ORIGINS` (`https://<domain>`).
2. Service > Settings > Custom Domains: `api.<domain>`. In Cloudflare DNS point the `api` `CNAME` at the address Render shows, still DNS only.
3. Service > Settings > Deploy Hook: store it as the secret `RENDER_DEPLOY_HOOK_URL`, and add the variable `API_HOST` = `render`.
4. Run Deploy, then the preflight. **If the made-up address check fails, `TRUST_PROXY` in `render.yaml` is too high**; if people far apart get
   "Too many tries" together, it is too low.
5. On Neon, delete the function's custom domain and turn its trigger off (`main.ts` cleans up by itself while awake).

It sleeps after 15 idle minutes and needs about a minute to wake ([Render](https://render.com/docs/free)). Sync recovers by itself; someone
signing in sees "can't connect" and has to try again. Going back is the same in reverse: `CNAME`, then delete `API_HOST`.
