import { MINUTE_MS } from '../../core/session';
import { crossedMilestone, spokenMinutes } from '../format';
import { timerPhase, type SessionView, type TimerPhase } from '../session-view';

/** What a screen reader hears of a session. Said once per event, never every second. */
export const SPOKEN = {
  planted: (plant: string, minutes: number) => `${plant} is planted. ${minutes} minutes.`,
  paused: 'Paused.',
  resumed: 'Resumed.',
  longPause: 'Still with us? The session is paused.',
  break: (focusInMs: number) => `Your break has started. Focus resumes in ${spokenMinutes(Math.ceil(focusInMs / MINUTE_MS))}.`,
  focus: 'Back to focus.',
  ended: 'Session ended.',
  done: (plant: string, placed = true, today: number | null = null) =>
    `Done. Your ${plant} ${placed ? 'has bloomed' : 'was pressed and kept'}.${today === null ? '' : ` ${spokenMinutes(today)} today.`}`,
} as const;

export interface SessionAnnouncer {
  /** the session as it is now, on every render: speaks when its phase changed or a milestone passed */
  follow(view: SessionView | null): void;
}

export function createSessionAnnouncer(say: (text: string) => void): SessionAnnouncer {
  let last: TimerPhase | null = null;
  let id: string | null = null;
  let remaining: number | null = null;

  function changed(from: TimerPhase, to: TimerPhase, v: SessionView | null): void {
    const wasPaused = from === 'paused' || from === 'longPause';
    if (to === 'paused') say(SPOKEN.paused);
    else if (to === 'longPause') say(SPOKEN.longPause);
    else if (wasPaused && to !== 'idle') say(SPOKEN.resumed);
    else if (from === 'focus' && to === 'break' && v) say(SPOKEN.break(v.blockRemainingMs));
    else if (from === 'break' && to === 'focus') say(SPOKEN.focus);
  }

  return {
    follow(v) {
      const phase = timerPhase(v);
      if (phase !== last) {
        if (last && last !== 'idle') changed(last, phase, v);
        last = phase;
        remaining = null;
      }
      if (!v) return;
      // another session has its own time left: nothing was crossed
      if (v.id !== id) remaining = null;
      id = v.id;
      if (phase === 'focus' && remaining !== null) {
        const milestone = crossedMilestone(remaining, v.totalRemainingMs, v.totalMinutes * MINUTE_MS);
        if (milestone) say(milestone);
      }
      remaining = v.totalRemainingMs;
    },
  };
}
