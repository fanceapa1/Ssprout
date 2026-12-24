# 303 · The new look's tokens, controls and icons

## What
Task R1 of the UI revamp (ADR 0440, docs/research/ui-revamp.md §9, §10, §14). Nothing on the page looks different yet.
- `src/ui/theme/`: the tokens (colours by `data-tone`, sizes by `data-layout`), base rules, the base controls, and a
  studio section `ui-theme` with every control in every state, by day and by night. docs/systems/ui.md › Theme.
- `applyUiLight` sets `data-tone` on `#ui` from the garden's light.
- 25 line icons beside the ink ones.
- `ui.css` is split by feature; `theme/index.css` lists the stylesheets in order.

## Why this way
- The moved rules are unchanged, but their order is not: shared rules now come before all features. The computed styles of
  every element of the built page were compared before and after, in 11 states at 1440 and 390 px, by day. One rule had changed
  sides: the planting sheet's width on a phone, now set in `start.css`. Hover styles and breaks were checked by reading only.
- The colours are registered custom properties, so one transition on `#ui` fades them all. Hover and press are a veil and not a
  background transition, because a transition on a colour that is itself fading restarts every frame.
- The type scale is the smaller one of §9.2.

## Where it differs from the spec
- §9.1 does not say which luminance the 0.45 and 0.55 limits are for. The luminance inside `uiLight` stays near 0.7 at night, so the limits use
  the relative luminance of white under the full wash: 0.28 to 0.30 at night, 0.78 or more in the other phases.
- `--ui-dim` and `--ui-dab` stay until the old slips go (R13), because nothing may change on the page yet.
- For the same reason a shared icon name (`close`, `pause`, `sprout`…) still draws the ink icon. R3 changes `iconSet('ink')` to `iconSet('line')`.
- Added: `--t-title-big`, `--t-field`, `--t-nav`, and names for spacing, corners and layers, which §9.3 gives as numbers only.
- The calendar used `--wash` for its blocks and would have picked up the theme's: it is `--block-wash` now.

## Left
- The garden name, navigation, panels, tips, messages and the session strip are not here: they belong to R2, R4 and R9.
- The mixer's sound icons, `info`, `swap` and `opening` have no line version. The pictures do not use them; R8 and R11 decide.
- `--leaf` and `--water` are equally light, so a plan line must tell a break by more than colour (it is short, with a gap).
- The studio draws without web fonts, so sizes are to be looked at again with the owner's typeface (R12).
