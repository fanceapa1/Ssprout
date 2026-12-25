import type { UIContext } from './context';
import { h, setText, show } from './dom';
import { accountTipFacts, type GardenDataView } from './garden-data';
import { createNotificationsView, NOTIFICATION_LINES } from './notifications-row';
import type { KeepAwake } from './session/keep-awake';
import { plantCount } from './session/timer-view';
import type { Panel, PanelDef, PanelView } from './shell/panels';

/** The rows of More, in order; all but the floating timer and the screen's switch open a view of the same id. */
export type MoreRowId = 'gardens' | 'sound' | 'widget' | 'notifications' | 'awake' | 'pressed' | 'data' | 'tips';

export interface MoreParts {
  /** the cards of the Gardens panel (null with one garden) and the mixer: More borrows them on a phone */
  gardens: { el: HTMLElement; refresh(): void } | null;
  sound: { el: HTMLElement; render(): void };
  data: GardenDataView;
  tips: { el: HTMLElement; render(): void };
  /** the screen stays on during a session: a switch, where the browser can */
  awake?: Pick<KeepAwake, 'supported' | 'on' | 'set'>;
  /** the book of pressed flowers, filled as it is now */
  pressed(): PanelView;
}

export interface More {
  readonly panel: PanelDef;
  /** the lines under the names, with every UI refresh */
  render(): void;
  dispose(): void;
}

/** Privacy and terms, in a tab of their own: a session may be running here. None while the pages have blanks. */
export const legalLinks = (published = __LEGAL_PAGES__): HTMLElement[] =>
  (published ? [['privacy.html', 'Privacy'], ['terms.html', 'Terms']] : []).map(([file, text]) => h('a', { href: `${import.meta.env.BASE_URL}${file}`, target: '_blank', rel: 'noopener' }, text!));

interface Row {
  id: MoreRowId;
  name: string;
  /** the tip anchored to it */
  anchor: string;
  /** only where the bars have no button for it */
  phone?: boolean;
  line(): string;
  view?(): PanelView;
  run?(): void;
  /** it is a switch: whether it is on */
  on?(): boolean;
}

/** The More panel: everything that is needed rarely, each row a view inside the panel. */
export function createMore(ctx: UIContext, parts: MoreParts): More {
  const { store, controller, widget, sceneries } = ctx.deps;
  const { gardens, sound, data, tips, awake } = parts;
  const notifications = createNotificationsView(ctx);
  let panel: Panel | null = null;

  const view = (id: MoreRowId, title: string, el: HTMLElement): PanelView => ({ id, title, body: h('div', {}, el) });
  const gardenRow: Row[] = gardens
    ? [
        {
          id: 'gardens',
          name: 'Gardens',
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
          anchor: 'widget',
          line: () => (widget.isOpen() ? 'Open now' : 'A small window that stays on top of your work'),
          run() {
            void widget.open(); // inside the click: the browser asks for one
            controller.retireTip('widget');
          },
        },
      ]
    : [];
  const awakeRow: Row[] = awake?.supported
    ? [{ id: 'awake', name: 'Keep the screen on', anchor: 'awake', line: () => 'During focus and breaks', on: awake.on, run: () => awake.set(!awake.on()) }]
    : [];
  const rows: Row[] = [
    ...gardenRow,
    {
      id: 'sound',
      name: 'Sound',
      anchor: 'sound',
      phone: true,
      line: () => (store.get().settings.muted ? (store.get().settings.bell ? 'Only the bell' : 'Off') : 'On'),
      view: () => (sound.render(), view('sound', 'Sound', sound.el)),
    },
    ...widgetRow,
    {
      id: 'notifications',
      name: 'Notifications',
      anchor: 'notifications',
      line: () => NOTIFICATION_LINES[notifications.state()],
      view: () => (notifications.render(), view('notifications', 'Notifications', notifications.el)),
    },
    ...awakeRow,
    {
      id: 'pressed',
      name: 'Pressed flowers',
      anchor: 'herbarium',
      line: () => (store.get().pressed.length > 0 ? `${plantCount(store.get().pressed.length)} you replaced` : 'Plants you replace are kept here'),
      view: () => parts.pressed(),
    },
    { id: 'data', name: 'Garden data', anchor: 'data', line: () => 'Save a copy, or bring one back', view: () => (data.reset(), view('data', 'Garden data', data.el)) },
    { id: 'tips', name: 'Tips', anchor: 'hints', line: () => 'How things work here', view: () => (tips.render(), view('tips', 'Tips', tips.el)) },
  ];

  const switches: { button: HTMLElement; on(): boolean }[] = [];
  const lines = new Map<MoreRowId, HTMLElement>();
  const list = h('ul.list.ui.more-list', { role: 'list' });
  for (const row of rows) {
    const line = h('span.list-line');
    lines.set(row.id, line);
    const button = h(
      row.on ? 'button.list-row.toggle' : 'button.list-row',
      {
        type: 'button',
        ...(row.on ? { role: 'switch', 'aria-checked': String(row.on()) } : {}),
        'data-more': row.id,
        'data-anchor': row.anchor,
        onclick() {
          if (row.view) panel?.push(row.view());
          else row.run?.();
          render();
        },
      },
      h('span.list-text', {}, h('span.list-name', {}, row.name), line),
      row.on ? h('span.toggle-track', { 'aria-hidden': 'true' }) : null,
    );
    if (row.on) switches.push({ button, on: row.on });
    list.append(h(row.phone ? 'li.more-phone' : 'li', {}, button));
  }

  const lives = h('p.ui.more-lives', {}, 'This garden lives on this device.');

  function render(): void {
    show(lives, !accountTipFacts().signedUp);
    for (const row of rows) setText(lines.get(row.id)!, row.line());
    for (const s of switches) s.button.setAttribute('aria-checked', String(s.on()));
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
        const legal = legalLinks();
        body.append(list, lives, ...(legal.length ? [h('p.more-legal', {}, ...legal)] : []));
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
