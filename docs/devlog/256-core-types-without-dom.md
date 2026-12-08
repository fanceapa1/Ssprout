# 256 · U2b: core's types without the DOM

## What
`server/src/dom-shim.d.ts` is gone. `src/core` and everything the server imports from the app now
type-check under `server/tsconfig.json` (ES2022 lib, no DOM) with no declarations of browser names.
`npm run typecheck` (root and `-p server`) passes. No behaviour changed.

## The import graph
The server imports app code from two places: `src/core/**` (all non-test files) and one test,
`server/src/routes/garden.test.ts` → `src/dev/fill-history.ts`. The edges that led to browser code:

| From | To | Names | Kind | Browser code reached |
|---|---|---|---|---|
| `core/{controller,fauna-unlocks,placement,rewards,state}` | `plants/types` | `SpeciesDef`, `Tier`, `fitsSite`, `fitsSize` | types; two values (placement) | `plants/types` imports `Painter` from `paint` (all of `src/paint`, then `ambience` and `scene` painters through it) |
| `core/{controller,placement}` | `scene/geometry` | `Slot` | type | `geometry` imports `Pt` from `render/viewport`, which imports `GARDEN_VIEW` (value) from `scenery/japanese-garden/view` → `scenery/types` → painters, ambience, fauna |
| `scene/geometry`, `scene/slots` | `plants/types` | `Habitat`, `Site`, `SizeClass` | types | as the first row |
| `dev/fill-garden`, `dev/fill-history` | `plants/types` | `SpeciesDef`, `Tier` | types | as the first row |
| `core/*` to `core/*`, `plants/biomes`, `core/rng`, `core/sceneries` | | | | none (pure) |

Only two names were really browser-shaped: `Painter` (in `SpeciesDef.draw`) and the `GARDEN_VIEW`
import next to `Pt` in `viewport`.

## The cut
- New `src/plants/species-data.ts`: `Tier`, `Habitat`, `SizeClass`, `Site`, their lists,
  `SpeciesData` (a species without `draw`), `SpeciesWords`, `speciesWords`, `fitsSize`, `fitsSite`,
  `nativeLang`, `reflects`. Moved as is.
- `src/plants/types.ts` now re-exports `species-data` and defines `SpeciesDrawOptions` and
  `SpeciesDef extends SpeciesData` (adds `draw`). Every import of `plants/types` is unchanged.
- New `src/render/points.ts`: `Pt`, `Rect`. `render/viewport.ts` re-exports them.
- `scene/geometry.ts` and `scene/slots.ts` import from those two modules (two import lines).
- Core (`controller`, `fauna-unlocks`, `placement`, `rewards`, `state`) and `dev/fill-*` import
  `SpeciesData` and `Tier` from `species-data`. Core only reads species fields, so nothing else
  changed; the controller's lists of species are typed `SpeciesData[]` and callers still pass
  `SpeciesDef[]`.
- `server/tsconfig.json` gets a two-line comment pointing at `docs/systems/server.md`.

## The guard
- The server type check without a shim (part of `npm run typecheck` and CI).
- `src/core/dom-free.test.ts` (matrix row SV1.7): walks the relative imports from the server's files
  and `src/core`, and fails with the list of stray files unless each one is in `src/core` or in
  its short list of pure files. Checked by appending `import type { Painter } from '../paint'` to a
  core file: it failed naming 45 files.

## Paint version and the build
The paint version is a hash of the bytes of the sources under `src/plants`, `src/scene`,
`src/render` and `src/core`, and I edited files there, so it **changes** (`95c07e7657cb` →
`7dfa20ad9335`): every visitor repaints their landscape once after the deploy. It cannot be avoided:
any edit to a hashed file changes it, and these files are the ones that had to change. The built site
is otherwise the same: both default builds hold the same 149 files, the same names (hashes aside) and
byte sizes for every `.js`, `.css` and `.html`; only the three chunks that carry the paint version
(`main`, `sky-light`, `studio`) have new hashed names.

## Left
- Nothing under core's reach is browser-shaped any more, but `scene/geometry.ts` and `scene/slots.ts`
  are painter-adjacent data in a scene folder; a later task may give them a `types` home too.
- ADR 0405 still mentions the shim as history.
