# ADR 0407: CORS, CSP and rate limits

- Status: accepted (server half; the CSP `<meta>` is U6's and will be added here)
- Date: 2026-12-08
- Builds on: ADR 0405, ADR 0406

## Context
The API is called cross-site from the Pages origin with bearer tokens (no cookies), so CORS
decides who may call it from a browser and rate limits decide how often anyone may try a
password. The plan (§5.7) gives the table; U2 built CORS. This records the server half.

## Decision

### CORS (from U2, unchanged)
Exact allow-list `ALLOWED_ORIGINS`, plus `http://127.0.0.1:<port>` and `http://localhost:<port>`
outside production; `403 origin_not_allowed` for any other `Origin`; methods GET, PUT, POST,
PATCH, DELETE; request headers `Authorization`, `Content-Type`, `Content-Encoding`, `If-Match`,
`If-None-Match`; `ETag` and `Retry-After` exposed; `Access-Control-Max-Age: 7200`.
No credentials mode: tokens travel in `Authorization`, so there is nothing ambient to forge.

### Answers of the auth routes
- `Cache-Control: no-store` on every accounts, sessions, devices and `/me` answer (tokens and keys
  must not sit in a cache).
- JSON only: `text/plain` bodies (the one type a cross-site form could send without a preflight)
  are refused with `415`; bodies over **4 KiB** with `413`; unknown fields with `400`.
- Fastify's own client errors (bad JSON, too large) answer a fixed message, never the parser's,
  which can quote the body.

### Rate limits
Fixed windows, counted **in memory per instance** behind `RateLimitStore`
(`hit(key, windowMs, now)`), so a database store can replace it when there is more than one
instance (plan §8.4 risk 8). Over a limit the answer is `429 too_many_requests`, *"Too many tries.
Try again in a few minutes."*, with `Retry-After` in seconds (the longest of the limits hit).

| What | Limit | Key |
|---|---|---|
| account creation | 60 / hour | address |
| sign-in and recovery (one shared count) | 30 / 15 min | address |
| sign-in and recovery | 10 / 15 min | the name as typed, canonicalised, whether it exists or not |
| claiming a name | 10 / hour | account; also counts against the address's sign-in limit |
| password checks on a signed-in device (change, new key, delete) | 10 / 15 min | account |
| every request with a device token | 300 / min | device |
| requests with an unknown token | 60 / min | address |

The last three rows are additions to the plan's table. Every attempt counts, not only failures,
so the count reveals nothing about success. Pairing and code lookups are U10's and U13's.
The memory store holds at most 100,000 windows: when full it drops ended windows, then the
oldest. A fixed window allows up to twice a limit across a boundary; acceptable at these sizes.

### Client addresses and proxies
`TRUST_PROXY` is **off by default**: the address is the socket's, and `X-Forwarded-For` is ignored
(a client could otherwise pick its own address and escape every per-address limit). Behind the
host's proxy set it to the number of proxies in front (`1`) or their addresses or CIDR ranges;
`true` is refused. Addresses live only in the limiter's memory; logs do not carry them (ADR 0406,
plan §5.9).

### CSP
U6 adds the `<meta>` (`default-src 'self'; connect-src 'self' <api>`) and records it here.

## Consequences
- With more than one instance the limits are per instance until the store moves to the database.
- A restart forgets every count.
- Setting `TRUST_PROXY` wrong (too many hops) lets clients choose their address; the deploy task
  (U20) sets it for the chosen host.
