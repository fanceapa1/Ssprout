# 319: Paper, ink and a mounted painting

The owner found the clean look generic and too little of the garden visible on a phone. He picked "washi and seal"
and a garden mounted on the page (ADRs 0447, 0448).

## What
- One theme of paper and ink for every screen, the account's included; the old look's files and colour names are gone.
  Recipes in docs/systems/ui.md › Theme.
- The paper's textures and shapes are small files written by `scripts/paper.ts`; the page draws nothing for its look.
- The painting has its own size (`shell/mount.css`), the timer, the menu and the controls stand beside it. The wash behind
  the timer and everything that kept the plant out of it went.
- An upright mount rests with the world's foot at its own and at most 200 units of sky.

## Left open
- No measurement of frame time or of the first paint on the new page (`scripts/perf/ui.ts`).
- Existing e2e specs that expect a canvas as large as the window, or the old places of the timer and the menu.
