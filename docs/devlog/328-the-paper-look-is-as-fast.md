# 328 · The paper look is as fast as the page before it

**Why.** The mounted painting and the paper (ADRs 0447, 0448) must not open or run slower than the release before them (7afe9996).

**Measured.** One job alone on the machine, installed Chrome, 390 × 844 at DPR 3, a 4× slower CPU, 15 plants, 14:00, the Japanese
garden, both builds in alternating order, two runs each. Means:

| | before | paper |
|---|---|---|
| first visit: first paint | 484 ms | 460 ms |
| first visit: *Start studying* usable | 747 ms | 709 ms |
| first visit: garden painted | 1762 ms | 1766 ms |
| first visit: longest task (each run) | 224, 187 ms | 184, 185 ms |
| first visit: loaded | 696 KB | 729 KB |
| repeat visit: first paint | 448 ms | 434 ms |
| repeat visit: usable | 724 ms | 718 ms |
| repeat visit: garden painted | 1127 ms | 1146 ms |
| repeat visit: longest task (each run) | 189, 190 ms | 187, 187 ms |
| at rest, 4 s: frames · main thread · GPU process | 241 · 20.8 % · 6.5 % | 241 · 20.5 % · 6.8 % |
| in focus, 5 s: frames · main thread · GPU process | 301 · 12.7 % · 3.7 % | 299 · 10.0 % · 3.6 % |
| in focus: frames over 33 ms (each run) | 0, 0 | 1, 3 |

The `whole` column (95 % of the contrast) is 0.7 s later on a first visit, in both runs. The screencast shows a complete painting at 90 %
in the new page: what follows is the light easing in, as before. With paper round the painting that light is a larger share of what
changes, so `visible` and `whole` do not compare across the two layouts. Read `painted`.

**Changed.**
- The painting's torn edge was one masked sheet as large as the canvas, blended over it in every frame. It is four strips of 14 px, each
  its own small layer. The veil of a pause is not drawn while nothing is paused; on desk no layer covers the canvas now.
  Compared by pixels: the edge differs by the filtering of the paper's grain only. The gain itself was not measured apart.
- `ui.ts` finds the task field again, wakes the faded controls before it pauses on a phone, uses DPR 3 there, and names what a rehearsal missed.
- `startup.ts` takes `--screen phone`, and prints the first paint and the bytes. `running.ts` takes it too, with `focus`, `break`, `drag` and `pinch`.

**Left.**
- Not compared with the release: a break, dragging and pinching, desktop, opening each panel, memory with 50 plants. The scripts do them now.
- `ui.ts` was run through on the build before the last merge; the wake step came after that run.
- A phone at rest draws every frame, in both builds, though calm frames should come at half rate (ADR 0427). Why is not known.
- Safari was not measured. The canvas has no CSS mask or filter on it.
