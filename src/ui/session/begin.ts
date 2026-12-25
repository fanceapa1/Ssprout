import type { StartPrefill } from '../../core/schedule';
import { applyPrefill, clearPrefill } from '../start-panel';
import type { PlantingDraft, UIDeps } from '../types';

type StartDeps = Pick<UIDeps, 'controller' | 'store' | 'getSpecies' | 'schedules' | 'audio' | 'notifications'>;

/** Starting a session, without its views: the draft, Begin, and what Begin asks the browser for. */
export interface StartFlow {
  /** ready the draft for a new session (from a planned one with `prefill`); false: three are growing already */
  prepare(prefill?: StartPrefill): boolean;
  /** another session became the active one since `prepare` (widget, dev tools, import) */
  overtaken(): boolean;
  /** start what the draft holds; call it inside the click. Null: nothing was started. */
  begin(): { plantName: string; minutes: number } | null;
}

export function createStartFlow(deps: StartDeps, draft: PlantingDraft): StartFlow {
  const { controller, store } = deps;
  const activeId = () => controller.status().session?.id ?? null;
  let over: string | null = null;

  return {
    prepare(prefill) {
      const st = controller.status();
      if (!st.canStart) return false;
      over = st.session?.id ?? null;
      if (prefill) applyPrefill(draft, prefill, (m) => controller.recommendPlans(m));
      else clearPrefill(draft);
      return true;
    },
    overtaken: () => activeId() !== over,
    begin() {
      const { speciesId, slotId, planId, goalMinutes } = draft;
      if (!speciesId || !slotId || !planId) return null;
      // the browser lets sound out only after a tap: this one serves the garden and the bell
      if (deps.audio && (!deps.audio.isMuted() || store.get().settings.bell)) deps.audio.unlock();
      askForNotifications(deps);
      if (!controller.start({ taskName: draft.taskName.trim() || 'Study session', goalMinutes, planId, speciesId, slotId })) return null;
      // link the plan it began from, or the one it is by name, so the calendar shows it done (ADRs 0173, 0456)
      const startedId = store.get().session?.id;
      if (startedId && draft.link) deps.schedules?.link(draft.link, startedId);
      else if (startedId) deps.schedules?.linkByName(startedId);
      // a plan's breaks were for that plan
      if (draft.link) draft.chosenPlan = null;
      // next time starts fresh, but remembers the time and plan
      Object.assign(draft, { link: null, taskName: '', speciesId: null, slotId: null });
      return { plantName: deps.getSpecies(speciesId)?.name ?? 'Your seedling', minutes: goalMinutes };
    },
  };
}

/** Ask once, on the first Begin (SPEC §2). Must run inside the click. */
export function askForNotifications({ controller, store, notifications }: Pick<StartDeps, 'controller' | 'store' | 'notifications'>): void {
  // without an integration the timer surfaces ask inside `session:start` (docs/systems/widget.md)
  if (!notifications || store.get().settings.notifications !== 'unasked') return;
  const record = (answer: 'granted' | 'denied') => void controller.updateSettings({ notifications: answer });
  if (!notifications.supported) return record('denied');
  const now = notifications.permission();
  if (now !== 'default') return record(now);
  void notifications
    .request()
    .then((answer) => record(answer === 'granted' ? 'granted' : 'denied'))
    .catch(() => record('denied'));
}
