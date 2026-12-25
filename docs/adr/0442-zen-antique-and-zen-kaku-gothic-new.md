# ADR 0442: Zen Antique with Zen Kaku Gothic New

- Status: accepted
- Date: 2026-12-24
- Decided by: the owner, from a study of four typefaces (docs/research/ui-revamp.md §9.2)
- Amends: ADR 0231 (what is preloaded), ADR 0239 (fontsource as the only source of files)

## Context
The full-window design needs large quiet digits and small text that stays clear at 12.5 px. The owner
picked **Zen Antique** for digits, titles and state words, and **Zen Kaku Gothic New** (500 and 700)
for everything small. What the upstream files hold:
- No macron letters at all (nothing of Latin Extended-A), though both fonts draw a macron accent (¯).
- No tabular figures. Digits differ by up to 97 units of 1000 in Zen Antique and 111 in Zen Kaku Gothic New.
- Both are under the SIL Open Font License 1.1 with no Reserved Font Name, so a modified copy may be
  shipped under the same name, with its licence.

## Decision
- **We build our own Latin files** from the google/fonts TTFs with `scripts/fonts/build.py` and keep
  the woff2 and the licence texts in `src/ui/fonts/`. One file per face, no latin-ext file.
- **Macrons**: ā ē ī ō ū and their capitals are the font's own letter under the font's own macron. The bar
  is widened (234 units is short over a round letter), centred where the font centres its circumflex, and
  raised over capitals as far as the font raises its accents. The letters keep the kerning of the plain ones.
- **ḥ** is made the same way from the full stop. **ʿ ʾ** use the quotation marks. The oasis plants need them.
- **Tabular figures**: a `tnum` feature, 585 units a digit in Zen Antique and 500 in Zen Kaku Gothic New.
  Each digit is centred by its ink. The colon is raised by 60 units, as in the study.
- **The middle dot** of Zen Kaku Gothic New is lowered to the middle of the small letters. Upstream it sits level
  with their tops, and the app separates names and times with it.
- **Stand-ins while loading**: `'… Fallback'` faces over Times New Roman and Arial with `size-adjust` and
  the ascent and descent of the real ones, so the line box is the same and widths are close.
- **Preload** the first screen's files (`FIRST_VIEW_FONTS`): the digits or a title, and small text. The bold file was
  a third one until ADR 0447: the main button's words are Zen Antique since, so bold is fetched when a panel needs it.
- **No italics and no false bold**: `font-synthesis: none` on the root, since the faces have neither.
- **Greek** (a few words in the coast's notes) goes to Avenir Next, on Apple devices the closest in shape and weight,
  then to the system's sans-serif. The small stand-in leaves Greek out for that.
- The old faces and their two font packages are gone.

## Consequences
- Three files, 33.9 kB, instead of 75.9 kB for the first view (budget 76 kB).
- Zen Antique has one weight. Text set in it must ask for 400, which is all there is.
- A new accented letter means a line in `build.py` and a rebuild with Python, fonttools and brotli. The build of
  the app does not need them.

## Rejected
- Borrowing the macron letters from M PLUS 1, as the study did: another design's letters inside a word, a
  fourth file and no kerning.
- A combining macron placed by CSS or in the text: the fonts have no combining macron.
- Fixed slots per digit in the page: a `span` for each digit in every place that counts, for what the font can do.
- Google's own Latin files: no macrons, no tabular figures.
