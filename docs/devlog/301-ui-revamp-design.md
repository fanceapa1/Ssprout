# 301 · The UI revamp: design

## What
- `docs/research/ui-revamp.md`: the design specification for the full-window garden. Where everything moves, every state in
  three layouts (`desk`, `phone`, `rail`), the fade rules, progress, title, favicon, floating timer and notifications, tokens,
  components, exact copy, contracts and a build plan of 15 tasks (R0–R14).
- ADR 0440 for the structure. No product code.

## Why this way
- A static mock over real garden screenshots, looked at in five window sizes, day and night, and changed until it held up. The
  owner's notes on it are in: smaller type everywhere, the growing plant as the subject, a main button that is always in view, and
  a timer block that settles down on phones when the controls fade.
- Two facts from the pictures shaped the design: the night light leaves a ragged paper margin inside the canvas (ADR 0184), and an
  upright phone has bare paper only *below* the painting, because the sky already runs on above it.
- `framePose` already takes an inset and anchors, so the new framing needs no change in `src/render`.

## Left
- The typeface: the owner picks it from a type study (task R12). Tokens keep it out of the components.
- An `edge: 'none'` option for the night edge, from the painting session.
- Nothing here has run in the app: frame cost of paling the other plants and of two camera moves per break is to be measured (R9).
