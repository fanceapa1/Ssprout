import type { UIContext } from './context';
import { fragment, h, setText } from './dom';
import type { GardenDataView } from './garden-data';
import { LINE_ICONS, type LineIconName } from './icons';
import { createNotificationsView, NOTIFICATION_LINES } from './notifications-row';
import { plantCount } from './session/timer-view';
import type { Panel, PanelDef, PanelView } from './shell/panels';

/** The rows of More, in order; all but the floating timer open a view of the same id. */
export type MoreRowId = 'gardens' | 'sound' | 'widget' | 'notifications' | 'pressed' | 'data' | 'tips';

export interface MoreParts {
  /** the cards of the Gardens panel (null with one garden) and the mixer: More borrows them on a phone */
  gardens: { el: HTMLElement; refresh(): void } | null;
  sound: { el: HTMLElement; render(): void };
  data: GardenDataView;
  tips: { el: HTMLElement; render(): void };
  /** the book of pressed flowers, filled as it is now */
  pressed(): PanelView;
}

export interface More {
  readonly panel: PanelDef;
  /** the lines under the names, with every UI refresh */
  render(): void;
  dispose(): void;
}

interface Row {
  id: MoreRowId;
  name: string;
  icon: LineIconName;
  /** the tip anchored to it */
  anchor: string;
  /** only where the bars have no button for it */
  phone?: boolean;
  line(): string;
  view?(): PanelView;
  run?(): void;
}

/** The More panel: everything that is needed rarely, each row a view inside the panel. */
export function createMore(ctx: UIContext, parts: MoreParts): More {
  const { store, controller, widget, sceneries } = ctx.deps;
  const { gardens, sound, data, tips } = parts;
  const notifications = createNotificationsView(ctx);
  let panel: Panel | null = null;

  const view = (id: MoreRowId, title: string, el: HTMLElement): PanelView => ({ id, title, body: h('div', {}, el) });
  const gardenRow: Row[] = gardens
    ? [
        {
          id: 'gardens',
          name: 'Gardens',
          icon: 'garden',
          anchor: 'gardens',
          phone: true,
          line: () => `${sceneries?.find((s) => s.id === store.get().scenery)?.name ?? 'Your garden'} is open`,
          view: () => (gardens.refresh(), view('gardens', 'Gardens', gardens.el)),
        },
      ]
    : [];
  const widgetRow: Row[] = widget?.supported
    ? [
        {
          id: 'widget',
          name: 'Floating timer',
          icon: 'floating',
          anchor: 'widget',
          line: () => (widget.isOpen() ? 'Open now' : 'A small window that stays on top of your work'),
          run() {
            void widget.open(); // inside the click: the browser asks for one
            controller.retireTip('widget');
          },
        },
      ]
    : [];
  const rows: Row[] = [
    ...gardenRow,
    {
      id: 'sound',
      name: 'Sound',
      icon: 'sound',
      anchor: 'sound',
      phone: true,
      line: () => (store.get().settings.muted ? (store.get().settings.bell ? 'Only the bell' : 'Off') : 'On'),
      view: () => (sound.render(), view('sound', 'Sound', sound.el)),
    },
    ...widgetRow,
    {
      id: 'notifications',
      name: 'Notifications',
      icon: 'bell',
      anchor: 'notifications',
      line: () => NOTIFICATION_LINES[notifications.state()],
      view: () => (notifications.render(), view('notifications', 'Notifications', notifications.el)),
    },
    {
      id: 'pressed',
      name: 'Pressed flowers',
      icon: 'book',
      anchor: 'herbarium',
      line: () => (store.get().pressed.length > 0 ? `${plantCount(store.get().pressed.length)} you replaced` : 'Plants you replace are kept here'),
      view: () => parts.pressed(),
    },
    { id: 'data', name: 'Garden data', icon: 'save', anchor: 'data', line: () => 'Save a copy, or bring one back', view: () => (data.reset(), view('data', 'Garden data', data.el)) },
    { id: 'tips', name: 'Tips', icon: 'bulb', anchor: 'hints', line: () => 'How things work here', view: () => (tips.render(), view('tips', 'Tips', tips.el)) },
  ];

  const lines = new Map<MoreRowId, HTMLElement>();
  const list = h('ul.list.ui.more-list', { role: 'list' });
  for (const row of rows) {
    const line = h('span.list-line');
    lines.set(row.id, line);
    const button = h(
      'button.list-row',
      {
        type: 'button',
        'data-more': row.id,
        'data-anchor': row.anchor,
        onclick() {
          if (row.view) panel?.push(row.view());
          else row.run?.();
          render();
        },
      },
      fragment(LINE_ICONS[row.icon]),
      h('span.list-text', {}, h('span.list-name', {}, row.name), line),
      fragment(LINE_ICONS.forward),
    );
    list.append(h(row.phone ? 'li.more-phone' : 'li', {}, button));
  }

  function render(): void {
    for (const row of rows) setText(lines.get(row.id)!, row.line());
    notifications.render();
  }
  // a permission changed in the browser's own settings shows when the person comes back
  window.addEventListener('focus', render);
  const offWidget = widget?.onChange?.(render);

  return {
    panel: {
      id: 'more',
      title: 'More',
      size: 'narrow',
      mount(body, p) {
        panel = p;
        body.append(list);
      },
      onOpen(id) {
        render();
        const view = rows.find((r) => r.id === id)?.view;
        if (view) panel?.push(view());
      },
    },
    render,
    dispose() {
      window.removeEventListener('focus', render);
      offWidget?.();
    },
  };
}
