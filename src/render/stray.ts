import type { Pt, Rect } from './points';

/** World units a creature may reach from its anchor. */
const REACH = 120;

const holds = (r: Rect, p: Pt, spare = 0): boolean => p.x > r.x - spare && p.x < r.x + r.w + spare && p.y > r.y - spare && p.y < r.y + r.h + spare;

/**
 * Whether one of `at` may show in `view` but stands outside `judged`, the overview's part of the world: the
 * creatures measure their pace there only, so such a view is not known to be calm (ADR 0427).
 */
export const strays = (at: readonly Pt[], view: Rect, judged: Rect): boolean => at.some((p) => holds(view, p, REACH) && !holds(judged, p));
