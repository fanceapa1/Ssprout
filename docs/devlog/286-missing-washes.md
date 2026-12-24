# 286: The missing washes on a phone (F1)

On the owner's Android phone the waterfall had no sky and a flat cliff. ADR 0426, amended.

## What it was
- Missing: exactly what is multiplied under a clip. Dropping those `drawImage` calls at the phone's size gives
  the photo down to its faint strokes. Dropping every clipped draw, or the big layers, does not.
- So neither the workers nor memory explain it. The phone's GPU is the likely cause; nobody has seen it fail
  outside the photo yet. The page's own thread painted on the same kind of canvas.

## What was done
- Pictures are painted in main memory (`PAINTED_ON`). Time to painted against the build before, three alternating
  runs, installed Chrome: waterfall 2.42 → 2.39 s, Japanese garden 1.93 → 2.01, oasis 3.51 → 3.53, coast 3.83 → 4.01.
- They are checked before they are stored (`src/paint/sound.ts`): a clipped wash tried on the very canvas, a lost canvas,
  a bare picture. A first rule judged each wash by its trace and accused a sound oasis; it never shipped.
- `?dev&paintinfo` reads out the device.

## A slip on the way
The first commit also moved the wet layers' work canvases off main memory: a search and replace for a negative
control hit two lines and one was put back. Zooming got choppy until the next commit. `work-pool.test.ts` now
holds the work canvases to main memory.

## Left
- The owner's look at the phone.
- The coast's moving swell is still multiplied under a clip on the stage (ADR 0426: 0.03 % of the pixels).
- The boulders, the paper and pictures read back from the cache are not checked.
- The workers are off for visitors. Back on in steps, each after a look at the last:
  1. the owner's phone, with `?dev&paintinfo` (workers on there already): no failed job, no bad picture;
  2. visitors on a desktop;
  3. phones with one worker and no draft beside it, as they have the least memory;
  4. phones as desktops.
