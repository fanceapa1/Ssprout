# 304 · The shell's parts

## What
Task R2 of the UI revamp (docs/research/ui-revamp.md §14): the layout switch, the panel host, the
navigation and the garden's name, in `src/ui/shell/`. Nothing on the page uses them yet; R3 wires them.
How they work and how to wire them: docs/systems/ui.md › The shell.

## Decisions
- `PanelDef.onOpen` gets the `view` of `open(id, { view })`. The host cannot build a view from its id, and
  the contract had no way to pass it on.
- "The panel follows its opener in the tab order" is done by moving the panels' layer behind the bar that
  holds the opener. From *Progress*, Tab passes the rest of the navigation first. Jumping straight into the
  panel needs key handling that traps Tab between the bar and the panel.
- On a phone a pushed view covers the navigation, also in a page, as `phone-plan` shows. §13 only says it
  for whole panels. Pages have no *Close*: the navigation leaves them.
- The start panel lies over the navigation on desk, so the navigation is inert under it.
- Panels are as high as their content, up to the window. The pictures of Progress and Gardens run to the
  bottom because their content does in use.
- A pushed view keeps its panel's width. `desk-plan` shows 440 px for the editor in the 720 px calendar;
  §10 gives no number. `section[data-view="…"]` is there for R7 to set one.
- Class names start with `shell-`: `.panel` still belongs to the old timer and 22 specs.
- The icons are given as markup, since the new ones come from R1. The studio draws stand-ins.

## Tests
- Unit: `layout`, `panels` and `nav` (with the garden's name) in `src/ui/shell/`.
- Looked at: studio `ui-frame` at 1440×900, 820×1180, 390×844 and 844×390, against the design's pictures.
- By hand in Chromium on a bare page: the opening and closing motion, Tab order, Esc with a real dialog and
  a real popover, panel boxes in eight window sizes, no motion under reduced motion.

## Left / for others
- R3: wire it, and write `shell.spec.ts`. `createPanels` before anything else that listens for Esc.
- Remove the fallback tokens at the top of `shell.css` once `theme/tokens.css` is loaded. It assumes the
  `--t-*` tokens are sizes, `--m-*` a time with its easing, and the shadow is called `--shadow`.
- On an upright tablet the start panel covers most of the garden's name, which stays reachable by Tab.
- Not tried in Firefox or Safari. Without `@starting-style` a panel simply appears.
