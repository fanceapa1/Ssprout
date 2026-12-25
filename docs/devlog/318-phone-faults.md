# 318 · Faults on the phone

**Why.** The owner on the released page: plants cut off in the plant chooser, and other visual faults on the phone. Every
screen was walked at 390 × 844, 360 × 740, 320 × 568 and 844 × 390, by day and by night, over the four gardens, with
long names, three sessions, full and empty gardens and text at 200 %, looked at and checked by a script (cut text, words
broken in the middle, parts off the screen or covered, targets under 44 px, contrast).

**What.**
- Plant pictures are framed on what is painted (ADR 0445): chooser, footer, placement, sessions, progress, calendar,
  pressed flowers and the floating timer.
- Garden cards have their picture at once, and a whole one on a phone (ADR 0446). The waterfall and the oasis were blank
  for seconds and then showed the strip a phone paints.
- *Chrysanthemu / m*: a name's type shrinks until its longest word fits; two cards a row at 320 px.
- Paused by night: a mist instead of 70 % more dark. The placement bar was dimmed twice by night; selected text and the
  pictures of sessions ended early could not be read by night.
- *Done* with one long word pushed the length off the screen. *Save* and *Cancel* were split over two rows. *2 waiting*
  took a row of its own at 320 px. The calendar's list ran into *Plan a session*. Single words alone on a last line.
- Messages: they stood under the timer's pale area and faded into it, and stayed put when the timer grew or a panel opened.
  A tip lay on the end of a long name.
- Landscape: the placement bar grew over the spot just chosen; half of the timer's buttons looked out from under a panel.
- Large text: line heights in px laid lines on each other (titles, tips, plant card, navigation), the garden's name was cut,
  the month's dots lay on its numbers, sound levels left the screen, *Keep studying* became *Keep …*.

- After the first run on GitHub: *Chrysanthemum* and *Shirotsumekusa* only just fitted and broke there. Both names now have room to
  spare, and two cards a row up to 372 px.

**Tests.** `plant-pictures.spec.ts` (every species, six sizes and growths, four windows), `phone-layout.spec.ts`, unit tests
beside the changed parts.

**Left.**
- The start page is mostly empty on a tall phone when only one plan is offered.
- At 320 px the days of the calendar are 40 px wide (7 in 280 px). Spots closer together than 44 px share their targets.
- After *Begin* the view can rest where the seedling is at the window's edge: the camera's work, in its own task.
- Under a very busy machine the Japanese garden's live card was once taken before its ground was painted; not seen again.
