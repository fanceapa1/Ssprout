/**
 * What the person sees while another garden is opened (ADR 0429, docs/systems/ui.md › Opening a
 * garden): the message on the stage and, through `onChange`, the chosen card.
 */
import type { Opening, OpeningSource } from '../scenery/opening';
import type { SceneryId } from '../scenery/ids';
import { h, setText } from './dom';
import { inSentence } from './format';

/** a garden already painted opens sooner than this and shows nothing */
export const OPENING_DELAY_MS = 150;
/** how long a failure stays on the stage (its card keeps it) */
export const FAILED_STAYS_MS = 8000;
/** how long "The Greek coast is open." stays */
export const OPENED_STAYS_MS = 6000;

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
  /** no message is up any more: what waited for its place may show */
  onGone?(): void;
  /** a switch ended with its garden on view, however short the wait: the Gardens panel closes */
  onOpened?(id: SceneryId): void;
  announce(text: string): void;
  delay(ms: number): number;
}

export function createOpeningNotice(source: OpeningSource, opts: OpeningNoticeOptions) {
  const text = h('span.opening-text');
  const ring = h('span.opening-ring', { 'aria-hidden': 'true' });
  const el = h('div.stage-opening.ui', { hidden: true }, ring, text);
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** the garden whose wait has been shown */
  let shown: SceneryId | null = null;
  /** the garden a switch is on its way to */
  let going: SceneryId | null = null;

  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const gone = () => {
    el.hidden = true;
    opts.onGone?.();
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
    const opened = pending ? null : going;
    going = pending?.phase === 'opening' ? pending.id : null;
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
      timer = setTimeout(gone, opts.delay(FAILED_STAYS_MS));
    } else {
      if (!shown) gone();
      else {
        const line = `The ${inSentence(opts.nameOf(shown))} is open.`;
        el.dataset.phase = 'open';
        ring.hidden = true;
        setText(text, line);
        el.hidden = false;
        opts.announce(line);
        timer = setTimeout(gone, opts.delay(OPENED_STAYS_MS));
      }
      opts.onChange(null, false);
      if (opened) opts.onOpened?.(opened);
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
