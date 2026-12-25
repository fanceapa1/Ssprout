# ADR 0407: CORS, CSP and rate limits

- Status: accepted; amended by ADR 0422 (limits in Postgres) (server half from U4, the CSP `<meta>` from U6)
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
`If-None-Match`; `ETag`, `Retry-After` and `Date` exposed (`Date` added 2026-12-08, task U7b: the sync engine reads it for the clock skew); `Access-Control-Max-Age: 7200`.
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

### CSP (client half, U6)
A `<meta http-equiv="Content-Security-Policy">` goes into `index.html` and `studio.html` of a build
that has `VITE_API_URL`, through a Vite `transformIndexHtml` hook (`vite.config.ts`, text in
`src/account/csp.ts`). The default build has none. The studio page gets it too: it shares the
origin and `localStorage`, so a script injected there could read the device token. A `<meta>`
cannot carry `frame-ancestors`, `report-uri` or `sandbox`; those wait for a host that sets headers.

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
font-src 'self'; connect-src 'self' <API origin>; worker-src 'self' blob:; manifest-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self'
```

What it had to allow, measured by loading an accounts build in a real browser (a session, plants,
the widget card, the calendar, the Gardens previews, the service worker, a reload, the studio page
and real calls to the API; devlog 248):
- `connect-src 'self' <API origin>`: the API calls. The origin is `new URL(VITE_API_URL).origin`;
  nothing else, no wildcard. The service worker does not touch API calls (cross-origin).
- `style-src 'unsafe-inline'`: the app builds `<style>` elements at run time (`src/ui/paper.ts`,
  `calendar-art.ts`, `widget/card.ts`); not tested without it. Inline styles cannot run script; scripts stay `'self'` only, no `unsafe-eval`.
- `img-src data: blob:`: the page icon is a `data:` SVG; page paper and stage images are blob URLs.
- `worker-src blob:`: the timer's tick worker is made from a blob (the plant sprite worker is
  `'self'`).
- `font-src 'self'`: the fonts are bundled files.

Result: no violation on the app page (also after a reload under the service worker) or on the studio
page; a `fetch` to another origin is blocked (the control); the account calls reach the API. The
one failed request was a font fetch aborted by the reload. Not covered: Document Picture-in-Picture
(headless Chrome has none; the card was mounted in its iframe harness) and the notification path.

## Consequences
- With more than one instance the limits are per instance until the store moves to the database.
- A restart forgets every count.
- Setting `TRUST_PROXY` wrong (too many hops) lets clients choose their address; the deploy task
  (U20) sets it for the chosen host.
