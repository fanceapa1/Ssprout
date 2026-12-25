# The site

Everything around the app: its addresses, builds, pages, pictures and headers (ADR 0421).

## The address

`site.config.ts` holds the domain, the old address and the switch `moved`. Nothing else names the domain:
canonical links, the social picture, the sitemap and both halves of the move come from it. The app stands at the
bare domain; send `www` there. `SITE_URL`, `SITE_OLD_URL` and `SITE_MOVED` stand in for the file in tests.

| Command | Base | Makes |
|---|---|---|
| `npm run build` | `/Ssprout/` | the app, as Pages has it (tests use this) |
| `npm run build:own` | `/` | the app for its own domain: takes gardens in, `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `_headers`, a CSP `<meta>`; warns about a placeholder domain and unfilled blanks |
| `npm run build:pages` | `/Ssprout/` | what Pages deploys: the app, or the move page once `moved` is on |

`VITE_API_URL` works with the first two as before. Any spec runs at `/` with `SITE_BUILD=own npm run e2e -- <spec>`.

## The name

`src/core/app-name.ts`. Titles, headings, notifications, the manifest, the pages (`%APP_NAME%` in the HTML) and
the tests read it. To rename:

1. Change that line, and run `npm run site:pictures` (the name is painted into `social.jpg`).
2. Add the new name to the blocked display names (`server/src/friends/names.ts`).
3. Check `src/ui/fonts.studio.ts`, `src/ui/kit/kit.studio.ts` (samples in the studio) and `README.md`.

Storage keys, cache names, file names (`study-sprout-garden-…`), the export's format and the repository keep the old
name on purpose: changing them would lose gardens or break old files.

## Pages

`privacy.html`, `terms.html` and `404.html` are plain HTML with `src/site/page.css`, day and night by the system's
setting. They are linked from the end of More and from the sign-up form. `<!-- if:accounts -->…<!-- end -->` and
`if:no-accounts` keep a part for one kind of build, `<!-- check: … -->` is a note for us and is taken out, and
`<mark>` is a blank for the owner. **While one blank is left, both pages, their links and their sitemap lines are left out
of every build** (`LEGAL_PAGES`, `__LEGAL_PAGES__`); `SITE_DRAFTS=1` builds them anyway, for the specs. `site.test.ts`
refuses `ACCOUNTS_RELEASED` with a blank left. **Change the privacy page with the code it describes** (accounts, sync, friends,
logs, hosts). Its times (13 months, about a day for the scrambled addresses, 7 days for invites) are true only while the host runs
the server's upkeep every night (ADR 0422). Open: how long the host's backups are kept.

## Pictures

`npm run site:pictures` paints `public/social.jpg` (1200 × 630, from the app's own garden) and the icons from
`public/favicon.svg`. Look at the result. The page has one icon link, because the tab's icon follows the timer by
changing it; `favicon.ico` is for browsers that ask for it.

`theme-color` follows the paper on screen (`src/ui/theme-colour.ts`); its two colours are the theme's `--surface`.

## Headers

`src/build/site-headers.ts` writes `dist/_headers` in Cloudflare's format. Cloudflare joins the values when two
matching rules set one header, so each path takes `Cache-Control` from one rule; pages keep the host's own
`max-age=0, must-revalidate`. The host also needs `not_found_handling: "404-page"` for `404.html`. Do not add
`Cross-Origin-Opener-Policy` while gardens arrive (`docs/systems/move.md`). GitHub Pages ignores the file.

## Switch day

Both workflows take the domain from the repository's `SITE_DOMAIN` variable when it is set (`docs/systems/deploy.md`),
so the site and the move page cannot name two. The move page is not built for the placeholder.

1. Set `SITE_DOMAIN`, write the same domain into `site.config.ts`, fill the blanks, run `npm run site:pictures`; merge. `moved` stays off.
2. The API allows the new origin (`ALLOWED_ORIGINS`); if it is released, deploy it first.
3. Deploy the `build:own` site to the domain. Check it: the garden starts, `/no-such-page` is a 404, the headers are there.
4. Set `moved: true`, run `npm run e2e:move`, merge. Pages now shows the move page, and the new site is built again.
   Never before step 3 works: the old address would send people to nothing.
5. On a real phone and a computer with a garden at the old address: move it, with a session running.
6. Change the links in `README.md` and the repository's page. Leave Pages on with the switch for at least a year.

Undo: `moved: false`, merge. The old gardens are as they were.
