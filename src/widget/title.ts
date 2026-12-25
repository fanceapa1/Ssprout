import { APP_NAME } from '../core/app-name';
import { formatClock } from '../core/session';
import type { WidgetPhase, WidgetTimeline } from './contract';

/** The tab's title in every state (docs/research/ui-revamp.md §11). Pure. */

export const APP_TITLE = APP_NAME;
export const TITLE_SEPARATOR = ' · ';

export interface TitleInput {
  phase: WidgetPhase;
  timeline: Pick<WidgetTimeline, 'blockRemainingMs'> | null;
  /** a session finished while the user was away and they have not looked yet */
  done?: boolean;
  /** a planned session's time has come */
  due?: boolean;
}

export function titleFor(input: TitleInput, base: string = APP_TITLE): string {
  const left = formatClock(input.timeline?.blockRemainingMs ?? 0);
  const words = {
    focus: left,
    break: `Break ${left}`,
    paused: 'Paused',
    idle: input.done ? 'Done' : input.due ? 'Time to study' : '',
  }[input.phase];
  return words ? `${words}${TITLE_SEPARATOR}${base}` : base;
}
