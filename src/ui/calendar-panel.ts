import type { OccurrenceView } from '../core/schedule';
import type { Scheduler } from '../core/schedule-controller';
import { createCalendar, type Calendar, type CalendarDeps, type CalendarState } from './calendar';
import type { CalendarView } from './calendar-model';
import type { UIContext } from './context';
import { createScheduleEditor, type ScheduleEditor, type ScheduleSheetState } from './schedule-editor';
import type { Layout } from './shell/layout';
import type { PanelDef } from './shell/panels';

export interface CalendarPanelDeps extends Pick<CalendarDeps, 'storage' | 'weekStartsOn'> {
  scheduler: Scheduler;
  layout: Layout;
  /** open the start flow prefilled from a planned session */
  startNow(occurrence: OccurrenceView, opener: HTMLElement | null): void;
}

/** The calendar as a panel of the shell, with the plan editor as a view inside it. */
export interface CalendarPanel {
  /** for `panels.add`; `open('calendar', { view: 'plan' })` opens the editor for a new plan */
  readonly def: PanelDef;
  /** draws what changed; nothing while the panel is closed */
  render(): void;
  /** `UI.calendar`: works before the panel is first opened, too */
  readonly api: { state(): CalendarState; setView(view: CalendarView): void; go(date: string | number): void };
  /** what the calendar shows, or null when nothing has asked for it yet */
  peek(): CalendarState | null;
  editorState(): ScheduleSheetState | null;
  dispose(): void;
}

export function createCalendarPanel(ctx: UIContext, deps: CalendarPanelDeps): CalendarPanel {
  const { scheduler } = deps;
  let made: Calendar | null = null;
  let editor: ScheduleEditor | null = null;

  const calendar = (): Calendar => {
    if (made) return made;
    made = createCalendar(ctx, {
      ...deps,
      edit(target) {
        if (!editor) return;
        made!.hide();
        if ('occurrence' in target) editor.openEdit(target.occurrence);
        else editor.openNew(target);
      },
    });
    made.hide();
    return made;
  };
  const render = (): void => made?.render();
  const offs = [ctx.deps.store.subscribe(render), scheduler.onChange(render)];

  const def: PanelDef = {
    id: 'calendar',
    title: 'Calendar',
    size: 'wide',
    phone: 'page',
    mount(body, panel) {
      editor = createScheduleEditor(ctx, { ...deps, panel, onClosed: (saved) => (made?.show(), saved && made?.reveal(saved)) });
      body.classList.add('cal-panel');
      body.append(calendar().el);
    },
    onOpen(view) {
      calendar().show(true);
      if (view === 'plan') calendar().plan();
    },
    onClose: () => made?.hide(),
  };

  return {
    def,
    render,
    api: { state: () => calendar().state(), setView: (v) => calendar().setView(v), go: (d) => calendar().go(d) },
    peek: () => made?.state() ?? null,
    editorState: () => editor?.state() ?? null,
    dispose() {
      for (const off of offs) off();
      made?.dispose();
    },
  };
}
