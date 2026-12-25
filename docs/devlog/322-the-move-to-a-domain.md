# 322: The move to a domain of its own

**What.** The app builds for `/Ssprout/` and for `/`; the domain is one line in `site.config.ts`, the visible name one
constant. The old address can become a page that hands a browser's garden to the new one, with its running
session: from window to window, through the address's fragment, or as a file. Off by default. Privacy, terms, a 404,
the manifest, icons, a social picture from the app's painting, robots.txt, the sitemap and Cloudflare's `_headers`.

**Why.** Browsers keep storage per address: without a hand-over everybody's garden would seem gone.

**What we learned.**
- The old address must get no manifest. It would make more home-screen apps with a storage of their own.
- One icon link only: the tab's icon changes the first one, and a second would win in some browsers.
- Pages' ten minutes of browser cache kept the old app on screen after the switch, past a network-first worker. The move
  page's worker now loads old apps again by itself. Tested from the released builds.
- Cloudflare joins a header set by two rules. `no-cache` for everything plus `immutable` for assets gives both.

**Left.** See `docs/systems/site.md` › Switch day. The owner's blanks in privacy and terms. A real iPhone.
