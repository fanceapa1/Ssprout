import { h } from '../dom';
import type { PlanSegment } from './timer-view';

/** The plan line: one part per block, wide as its minutes, filled from left to right (ui-revamp.md §8.1). */
export interface PlanBar {
  readonly el: HTMLElement;
  /** `label` says the line in words */
  set(segments: readonly PlanSegment[], label: string | null): void;
}

export function createPlanBar(): PlanBar {
  const el = h('div.plan-bar', { role: 'img' });
  let shape = '';
  return {
    el,
    set(segments, label) {
      const next = segments.map((s) => `${s.kind}${s.minutes}`).join();
      if (next !== shape) {
        shape = next;
        el.replaceChildren(...segments.map((s) => h('span.plan-part', { 'data-kind': s.kind, style: { flex: `${s.minutes} ${s.minutes} 0` } }, h('i'))));
      }
      segments.forEach((s, i) => {
        const fill = el.children[i]!.firstElementChild as HTMLElement;
        const width = `${Math.round(s.filled * 1000) / 10}%`;
        if (fill.style.width !== width) fill.style.width = width;
      });
      const words = label ?? '';
      if (el.getAttribute('aria-label') !== words) el.setAttribute('aria-label', words);
      // a finished plan has nothing left to say
      el.toggleAttribute('aria-hidden', !words);
      if (!words) el.setAttribute('aria-hidden', 'true');
    },
  };
}
