# 233: GO3, the coast's far village

**What.** The owner: "the city in the background still looks unfinished". The village was twelve
flat boxes on a grey hump. It is now a hill town (ADR 0393): about 180 cubes with a lit front, a roof
plane and a shade side under the scene's light, stacked up the slope on a row grid and overlapping,
denser at the harbour and thinning uphill, lanes between the blocks, flat roofs, barrel vaults, blue
doors and shutters, a few ochre and rose walls, small dark windows. Landmarks: the chapel moved right
(x 232 → 266) onto a stone terrace so the pine's crown clears it, two windmills on the ridge, the
campanile in its lane, more cypresses. The hill gained a shade band under its right crest, a sheen on
the left, fifteen levels of dry-stone terraces with olive dots and a zigzag road. The waterfront has
a broken reflection under the quay and a lamp post. Night: the lit windows are spread across the
town (they all sat in the top rows) and the quay lamp joins the chapel's and the mole's.

**Paint cost** (dev server, 1470 × 694, DPR 2, `sceneStats().timings`): `far-hill` 37.7 → 40.1 ms
(longest part 2.1 → 2.2), `village` 19.0 → 36.5 ms (822 → 1335 parts, longest 0.8 → 1.3). About +20 ms.

**Pins moved.** Rock overview and detail; water overview and detail (the sea reads `VILLAGE`);
daylight sunrise, sunset and night (midday unchanged).

**Shared files touched.** `light.ts` (lit-window pick, the quay lamp, the sunset and night warmth
centred on the new town): a few lines. `rock.studio.ts` gained `village-close`. Nothing in `src/scene`,
`motion.ts`, `painters.ts` or `index.ts`.

**Left open.** The hill is still a pale lilac grey at this distance (by design, aerial
perspective); at sunset it stays cool against the orange sky. The village is invisible on a phone
(the view starts right of it), as before. The pine's crown hides the left outskirts.

**Tests.** `rock.test.ts › the far village (GO3)`, pins re-set in `rock`, `water`, `daylight`; matrix row GO3.1 in `docs/TESTING.md`.
