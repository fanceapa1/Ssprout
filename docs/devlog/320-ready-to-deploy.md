# 320 · Ready to deploy

**What.** Everything between the code and the owner's accounts, so that he makes accounts, buys the domain, pastes three
secrets and three variables, and presses one button. Decisions are in ADR 0420, use in `docs/systems/deploy.md`.

- **The API as a function** (`server/src/function.ts`, `neon.ts`): `fetch(request)` around Fastify's `inject()`. `main.ts` is
  unchanged and serves the fallback.
- **`calmDb`:** a database that sleeps, is full or is out of its hours answers `503` with `Retry-After`; the client says *Offline*.
- **`deploy.yml`:** settings, migrations tried and applied, API, health with the version, site. By hand or after green CI. It
  can go back to any commit since this one, for the site, the API or both.
- **`backup.yml`:** a nightly copy, restored into an empty Postgres before it is kept, encrypted for a key only the owner has.
- **`npm run deploy:check`:** fourteen checks from the outside, with one throwaway account.
- **`render.yaml`** and the steps to switch.
- **The sync period** is 30 minutes instead of 2. Friends and visits never used it.
- `/v1/health` names the commit: `0.1.0+abc1234`.

**Off.** Without the settings both workflows say so and do nothing. `ACCOUNTS_RELEASED` and `moved` are untouched.

**Tests.** Rows SV5.1 to SV5.7. The server's route, account and app tests run a second time over HTTP through the function, in CI
too. CI's Postgres job migrates, dumps and restores with the scripts of the nightly job.

**Found on the way.**
- Neon's pages disagree on whether a project-only key may register a custom domain. So it is not in `deploy/neon.ts`, where a
  refusal would fail every deploy: the workflow tries, and otherwise says how to do it by hand.
- The first deploy cannot reach `api.<domain>`: its DNS record needs a target that Neon names only then. The workflow
  checks Neon's own address, writes the record into its summary and only warns about the other.

**Left, for the first real deploy** (the preflight looks at each): the address Neon passes on, headers and gzip through
its proxy, the Node version there, the time a first call takes after half an hour's quiet.
