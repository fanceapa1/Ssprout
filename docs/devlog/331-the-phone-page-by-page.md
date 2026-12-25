# 331 · The phone, page by page

**Why.** The paper look was about to be seen on a phone for the first time. A reviewer had met a seal that read *Start s…*.

**What.** Every page and session state was walked at 390 × 844, 390 × 664 (Safari with its bars), 360 × 740, 320 × 568, 430 × 932 and
844 × 390, by day, dusk, night and rain, in the four gardens, with a notch and with text at 200 %. One script takes the pictures and measures in the
same pass: words cut or off the page, words over each other, targets under 44 px, contrast under 4.5. Found and put right, worst first:

- **A cut seal.** *Start s…* was *Start* and the name of a plan that is due behind *Done*. No button ends in an ellipsis any more: a long name breaks
  inside the seal, and the square seal is as wide as its longest word.
- **The timer over the painting and the menu** with a long name, a plan that is due or a two-line note. It has more room, its longest words fit, a
  name over 16 letters has its own line, and asking to end no longer moves the digits.
- **Text at 200 %**: the seal broke inside its words, *Statisti-cs*, the column of a phone on its side ran through the menu. The words and the seal now
  stand under each other on an upright phone. On its side the timer's text stops at about 1.2 times its size: the page is 390 px high.
- **Words cut through by the head or foot** of a scrolling page: both ends thin out over 10 px (`--thin-ends`).
- **One margin**: garden name, fields, inline tips and last names stood 2 to 14 px off the 20 px line.
- **Holes in the plant shelves**: a row takes the height of its own tallest plant, so the water lily has no empty shelf above it.
- The calendar's week view no longer jumps 4 px, a chosen spot's two sentences keep their height, the pressed flowers' dates break in one way,
  the session strip shows a long name whole, a tip in a list no longer doubles its rule.

**Tests.** `session-words.spec.ts` › the longest words stay whole…; `ink.test.ts` › never ends a word on a button in an ellipsis.

**Left.** A real iPhone. In the Japanese garden at dusk the sky meets the ridge in a hard slanted line when the view is close to the big tree.
