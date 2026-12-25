# 333: The app in Safari

Until now everything was looked at in Chromium only, and the owner has an iPhone. The main path, the pages and the four
gardens were captured in Playwright's WebKit and in Chromium, and compared side by side.

## Looked at
- A phone, 390 × 844 at DPR 3 with touch: first visit, start, plants, spots, focus, faded, break, pause, end, *Done*, progress,
  calendar, More, sound, sign-up. By day and night in the gardens and the session; most pages by day only.
- Pinch, drag with a flick and double tap end where they do in Chromium. The two fingers were synthetic pointer events.
- The service worker installs and fills its cache, the screen lock is granted, fields are 16 px, so nothing zooms on focus.
- No wash or sky is missing. More says so where notifications or the floating timer do not exist.

## Fixed
- *Your Azalea / has bloomed.*: `text-wrap: pretty` in a box exactly as wide as its words breaks them in Safari. The box now has
  the block's width.
- *Maidenhair Fern* and *Wild Strawberry* broke in two: the letters are a hair wider there. Names have 8.75 em instead of 8.5. In
  Chromium one name changes: *White Water Lily* now stands on one line.
- Plant reflections were not blurred. Safari has no canvas filters but reads back whatever is assigned to `filter`, so the
  test for them passed. It now asks whether the property exists.
- For an iPhone, not provable here: no grey box on a tap, controls look pressed, two quick taps on plus do not zoom, no text
  enlarged by itself on its side, no selection from a finger held on the painting.

## Left
- `feathered` in `src/scene/sky-light.ts` has the same wrong test for filters: the sky mirrored in the pond ends harder in Safari.
  Not seen in the pictures.
- **Paint workers stay off in Safari.** With them on (only `?dev`), thin dashed lines crossed the pond. The same painting on the
  page's own thread is clean, so visitors do not see them. The cause is not known.
- **Not solved: the page's paper without fibres and grain**, in two pictures taken soon after opening, both just after the page went
  from night to day. The colour was right. Ten other loads did not show it.
- Close views take longer to get their detail than in Chromium.

## What this WebKit cannot show
It is the engine on a Mac, not Safari on a phone: no notch or home bar (safe areas are 0), no address bar that comes and goes, no
keyboard, no phone GPU or memory limit, no real fingers, silent switch, call or locked screen, no sound anyone heard.
