/**
 * What the person sees while another garden is opened (ADR 0429, docs/systems/ui.md › Opening a
 * garden): the label on the stage and, through `onChange`, the chosen card.
 */
import type { Opening, OpeningSource } from '../scenery/opening';
import type { SceneryId } from '../scenery/ids';
import { h, setText } from './dom';
import { inSentence } from './format';
import { ICONS } from './icons';

/** a garden already painted opens sooner than this and shows nothing */
export const OPENING_DELAY_MS = 150;
/** how long a failure stays on the stage (its card keeps it) */
export const FAILED_STAYS_MS = 8000;

export function openingLine(phase: Opening['phase'], name: string): string {
  const place = `the ${inSentence(name)}`;
  if (phase === 'opening') return `Opening ${place}…`;
  if (phase === 'offline') return `You’re offline, so ${place} couldn’t be opened.`;
  return `We couldn’t open ${place}. Please try again.`;
}

export interface OpeningNoticeOptions {
  nameOf(id: SceneryId): string;
  /** `shown`: the pending switch has lasted long enough to be worth showing */
  onChange(pending: Opening | null, shown: boolean): void;
  announce(text: string): void;
  delay(ms: number): number;
}

export function createOpeningNotice(source: OpeningSource, opts: OpeningNoticeOptions) {
  const text = h('span.opening-text');
  const ring = h('span.opening-ring', { 'aria-hidden': 'true' });
  ring.innerHTML = ICONS.opening;
  const el = h('div.stage-opening', { hidden: true }, ring, text);
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** the garden whose wait has been shown */
  let shown: SceneryId | null = null;

  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const show = (pending: Opening) => {
    if (shown) shown = pending.id;
    const line = openingLine(pending.phase, opts.nameOf(pending.id));
    el.dataset.phase = pending.phase;
    ring.hidden = pending.phase !== 'opening';
    setText(text, line);
    el.hidden = false;
    opts.announce(line);
    opts.onChange(pending, true);
  };

  const update = () => {
    const pending = source.get();
    if (pending?.phase === 'opening') {
      if (shown) return show(pending); // a second choice while the first is still opening
      stop();
      el.hidden = true;
      opts.onChange(pending, false);
      timer = setTimeout(() => {
        timer = null;
        shown = pending.id;
        show(pending);
      }, opts.delay(OPENING_DELAY_MS));
      return;
    }
    stop();
    if (pending) {
      show(pending);
      timer = setTimeout(() => (el.hidden = true), opts.delay(FAILED_STAYS_MS));
    } else {
      el.hidden = true;
      if (shown) opts.announce(`The ${inSentence(opts.nameOf(shown))} is open.`);
      opts.onChange(null, false);
    }
    shown = null;
  };
  const off = source.subscribe(update);
  update();

  return {
    el,
    dispose() {
      stop();
      off();
      el.remove();
    },
  };
}
