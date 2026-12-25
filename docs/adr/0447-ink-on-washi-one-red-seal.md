# ADR 0447: Ink on washi, one red seal

- Status: accepted
- Date: 2026-12-25
- Replaces: the clean look of ADR 0440 (surfaces, corners, shadows, green buttons), ADR 0052 (paper slips made in
  the page), ADR 0132 (the page's paper tile), ADR 0194's marks and ADR 0204 (the hover language)

## Context
The owner found the clean look generic and asked for "the former paper style, but slightly more refined". From
three drafts he picked "washi and seal": warm fibrous paper, sumi ink, a square vermilion seal as the one main
action, a brush ring and ink rules, no containers; by night, paper dyed indigo.

## Decision
- One theme, in `tokens.css`, `base.css` and `controls.css`. The old look's `--ui-*` names, `hover.css`, slips and
  the second set of button classes are gone; the account UI uses the same controls as the rest.
- Red means the main action, on or off, and where you are. *(Amended 2026-12-25: what is chosen of a few is ringed in ink, everywhere; it was a ring,
  a line or a red square.)* Growth is ink, breaks are blue-green, paused is grey.
- Things are parted by room, fine rules and brushed lines. Only what lies *over* something is a sheet with a
  shadow, and only the edge of it that lies on the page is torn.
- The textures and shapes are files written by a script from seeded shapes, not drawn in the page. The paper is a
  plain colour with two repeating tiles on it (18 KB). Shapes used as masks are under 4 KB, so the build puts them
  into the stylesheet and no control waits for its shape.
- Text contrast (AA) is tested on both papers, also over the strongest fibre and grain.

## Consequences
- The page no longer makes canvases or data URLs for its look at the start (ADR 0428).
- A changed shape needs `npx tsx scripts/paper.ts`; a test fails until it has run.
- Masks and `mask-composite` need Safari 15.4, Chrome 120, Firefox 53. Older browsers show plain squares.
