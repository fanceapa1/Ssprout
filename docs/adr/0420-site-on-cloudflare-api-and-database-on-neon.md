# 0420: The site on Cloudflare, the API and the database on Neon

**Status:** accepted, built, off until the owner's accounts exist; amends 0014 (where a deploy goes), 0405 (a second entry), 0409 (the sync period); builds on 0407, 0421, 0422

## Context

The app gets its own domain, and accounts need a server that people can reach. The owner wants it free, in the
EU, and wants to do no more than make accounts, buy the domain, paste secrets and press a button. GitHub Pages cannot
run the API, cannot send headers, and its rules advise against login forms.

The server is one Fastify process with Postgres. Free hosts that run such a process sleep after 15 minutes and take a
minute to wake (Render), want a card (Fly, Northflank, Cloud Run), or allow no domain (Railway).

## Decision

- **Site: Cloudflare Workers static assets.** Files only, unlimited traffic, real response headers.
- **API and database: one Neon project in Frankfurt.** Neon Functions calls `fetch(request)`; `server/src/function.ts` puts
  that in front of Fastify's `inject()`. No route knows the difference, and the whole route suite runs through it too.
- **Render is the fallback**, with `main.ts` unchanged on the same database.
- **The host's word on addresses is a setting** (`CLIENT_ADDRESS`), off by default: trusting `X-Forwarded-For` on a host that
  does not overwrite it would undo every limit per address.
- **Migrations are a step of the deploy**, over the direct connection, tried in a rolled-back transaction first. The function never
  migrates: several copies start at once, on a pooled connection.
- **`503` with `Retry-After` when the database is away.** On this plan that is a normal state, not a fault.
- **An open page syncs every 30 minutes instead of 2.** The free plan counts the hours the database is awake, and it sleeps after
  5 quiet minutes, so 2 meant that one open page used up the month. Saving, opening and coming back still sync at once.
- **The deploy asks for as little as it can.** One domain variable, from which every address follows. The database password is
  never pasted: the jobs ask Neon for it. Tools for deploying are installed apart from the app's.
- **Backups are encrypted for a key only the owner has**, since artifacts of a public repository are public, and each one is
  restored into an empty Postgres before it is kept. `pg_dump --inserts` lets Node alone restore it.

## Consequences

- The free hours are the limit that binds: enough for a few dozen people, not for hundreds. Then sync stops until next month, or
  Neon Launch costs about $19 a month at this size, or the data moves to another Postgres.
- News from a second open device can take 30 minutes when neither page is touched.
- Neon Functions left beta in September 2026. What only a real deploy can show is in the preflight, and the fallback needs no code.
- Migrations must suit the version before them, for the minute in which both run and for going back.
- One DNS record for `api.<domain>` is made by hand, once: the workflow has no right to change the domain's DNS, on purpose.

## Alternatives considered

- **Render first:** no change to the server, but the first sign-in after a quiet quarter of an hour fails.
- **The API on Cloudflare Workers:** no Argon2 there and 10 ms of CPU a call.
- **A pinger that keeps the server awake:** uses up the hours, and against the spirit of a free plan.
- **Encrypting backups with a password in a secret:** whoever gets the repository's secrets would get every backup.
