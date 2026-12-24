# 305 · The typeface

## What
The owner's pick: Zen Antique for digits, titles and state words, Zen Kaku Gothic New for small text (ADR 0442).

**Part 1, the files**
- `src/ui/fonts/`: three woff2 files, 33.9 kB together (the first view was 75.9 kB), and both licences.
- `scripts/fonts/build.py` makes them from the google/fonts TTFs. The upstream files have no macron letters and no
  tabular figures; ours have both, from the fonts' own parts.
- `fonts.css` declares the faces and three stand-ins with matched metrics. Studio section `ui-type`.

**Part 2, the switch**
- `--font-text`, `--font-display` and `--font-digits` name the new faces; `--ui-body` and `--ui-display` follow them.
- Zen Antique at 400, small text at 500, what was 600 at 700. No letter-spacing on the digits; tabular figures on the timer.
- The state word is in the display face, the task beside it in the text face.
- Old italic text stands upright (`font-synthesis: none`). Greek goes to Avenir Next, then the system's sans-serif.
- The three files are the preloads. The old rules and both font packages are gone.

## Checked
- Part 1: `ui-type` looked at 1× and 2×, day and night; typecheck, unit tests and the specs fonts, font-preload,
  sw-manifest and studio.
- Part 2, before the last merges: typecheck and the unit tests of build, ui, widget and studio (600 pass).
- Not run on part 2: the fonts specs, and a look at the app on desktop and phone. The last fixes (the task's
  face, two italics) are not checked at all.

## Left
- `visit.css` still says `italic` once (task R11 has the file open); it shows upright.
- Not seen on Windows, Android or in Safari.
