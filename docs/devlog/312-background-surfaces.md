# 312 · Outside the page: tab, notifications, floating timer

## What
Task R10 of the UI revamp (ADR 0440, docs/research/ui-revamp.md §11). Someone who studies in another tab or app sees only this.
How it works: docs/systems/widget.md.
- **Tab:** a title and an icon for each of six states, *done* and *due* included. The icons differ in shape, not only in colour.
- **Notifications:** the new words. Who gets one, and when, is unchanged.
- **Floating timer:** 280 × 150, the state's colour on the left and the living plant on the right. The buttons show under the
  mouse. It takes the page's day or night and its typeface from the theme.
- Gone: the painted card and its toolkit (`brush`, `paper`, `sprout`, `card-art`), which nothing else used.

## Decisions
- **Due** is worked out from the store and the clock, because the tab is built before the scheduler and `main.ts` belongs to R3.
- **The clock's empty part is a middle green.** A pale one, tried first, vanished on a light tab strip.
- **The clock starts with a sliver**, so the first minute is not taken for a plain disc.
- **The night colours apply here too.** The spec shows only the day, and a white window at night would glare.
- **Buttons follow the pointer and `:focus-visible`**, not `:focus-within`: a click would have kept them over the plant.
- **The plant is painted in the worker** (`drawPlantView`), and repainted only once a resize rests.
- **The card watches its canvas for a lost GPU** (`watchGpu`, ADR 0431). It was left out at first, on the belief that a canvas
  painted in main memory survives. Crashing the GPU process of the installed Chrome showed that one on screen does not: a
  running card came back with its next tick, a finished one stayed without its plant.

## Where it differs from the spec
- Under 68 px of height the word goes too, and only the digits and the colour are left. *Open garden* goes under 92 px.
- A finished plant with no spot says *was pressed and kept*, in the window as in the notification. The tab says *Done* for both.
- With sessions waiting, the idle window says who waits and offers *Resume*, as before; the spec names only *No session running*.
- Plan line: breaks have at least 10 px, else a 5-minute one in 90 would be a dot.

## Left
- `index.html` still names the old round icon, which shows until the script runs (R3 owns the file). The sprout for it:
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><path d='M16 16.6C16 9.3 10.4 5.1 3.2 5.1 3.2 12.5 8 16.6 16 16.6ZM16 13.4C16 6.9 20.8 2.9 28.8 2.9 28.8 10.1 23.2 13.4 16 13.4ZM14 12.2h4v17h-4Z' fill='#2e6143' stroke='#fff' stroke-width='4' stroke-linejoin='round' paint-order='stroke'/></svg>`
- A real Picture-in-Picture window and real notifications cannot be opened headless: to be looked at by hand.
- The *Floating timer* row in More opens the window at once (R8); nothing here had to change for it.
