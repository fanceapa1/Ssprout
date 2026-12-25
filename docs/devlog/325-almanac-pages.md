# 325 · Progress and the calendar as almanac pages

**Why.** The owner found the clean look generic and chose ink on washi (ADR 0447). These pages were still app screens with
new colours: filled blocks, dots, tracks, a chart in a narrow column.

**What.** Function, wording and flows are the same.
- **Progress** is a page of a record book: ink bars on one ground line, each day's plants on ruled lines below it, *What you studied*
  as names with dotted leaders and an ink stroke for the share. On desk the panel is wide and the page opens like a book, the days on the
  left and the tasks on the right (a container query, so it follows the panel and not the window).
- **Pressed flowers** are specimens held with a strip of paper, a label under each.
- **Calendar**: ruled columns and dates in the display face. A session is a stroke as long as the time it took, a plan an empty one. In a phone's
  week the dates stand in the margin. The month shows the plants themselves instead of dots, and an empty square beside a date with a plan.
- **Plan a session** and its pickers: the brush ring goes round what is chosen, with room for whole words. *Done* in the time picker is a plain
  action, so only *Save plan* is red.
- Red is for today and now only: the small seal over the day, the now line, what grows now.
- `.leader` is a shared form in `controls.css`.
- On a phone *Plan a session* is the page's foot, at the same place in all three views.
- A plant that is still being painted has a small mark in its place at once: on a busy machine a month stood empty for seconds.
- At large text or 320 px a name takes a line of its own instead of breaking inside words.

**Seen.** Every page at 390 × 844, 360 × 740, 320 × 568, 844 × 390, 1440 × 900 and 1280 × 720, by day and by night, empty and full, with
long names and at 200 % text, on a page with the real panels and styles but without the garden. Then in the app with the mounted
painting and a session running, in four windows; a plan was made and saved there by touch and by mouse.

**Tests.** Unit tests of the calendar, the pickers and Progress; `marks.spec.ts` reads the brushed line of the chosen repeat instead of a fill.

**Left.** The end-to-end suites run on the merged branch. On a phone the page covers the garden, so when the light turns to night while
Progress or the calendar is open the paper stays as it was until the garden is seen again.
