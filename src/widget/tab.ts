import { APP_NAME } from '../core/app-name';
import type { Ticker } from '../core/controller';
import type { WidgetBus, WidgetController } from './contract';
import { faviconDataUrl, faviconKey, faviconModel, type FaviconModel } from './favicon';
import { titleFor } from './title';

/**
 * The tab itself, in every browser: its title and its icon. Updated on every controller tick and
 * store change, and written only when the text or the quantised icon changes. A session that finishes
 * while the user is away leaves *Done* until they come back; a planned session whose time has come
 * shows until it is started, let go or missed. `dispose()` restores the page's own title and icon.
 */

export interface TabSurfaces {
  /** Recompute now (normally driven by ticks and store changes). */
  update(): void;
  /** The favicon href currently applied by us (null: the page's own). */
  faviconHref(): string | null;
  /** A finished session the user has not seen yet. */
  bloomed(): boolean;
  dispose(): void;
}

export interface TabSurfacesDeps {
  controller: Pick<WidgetController, 'status' | 'onTick'>;
  /** anything with a store-like `subscribe` (the app Store) */
  store: { subscribe(fn: () => void): () => void };
  bus: WidgetBus;
  /** the user is looking at the page (visible and focused) */
  attended: () => boolean;
  /** a planned session is due now; read only while nothing runs */
  due?: () => boolean;
  /** ticks while a due session shows, so that it goes when its time has passed */
  ticker?: Ticker;
  win?: Window;
  /** Plain title (default: the document title at creation). */
  baseTitle?: string;
  /** Renders a favicon model to an href (default: a PNG data URL). */
  renderIcon?: (m: FaviconModel) => string;
}

export function createTabSurfaces(deps: TabSurfacesDeps): TabSurfaces {
  const win = deps.win ?? window;
  const doc = win.document;
  const baseTitle = deps.baseTitle ?? (doc.title || APP_NAME);
  const renderIcon = deps.renderIcon ?? ((m: FaviconModel) => faviconDataUrl(doc, m));

  // remember the original icon links so dispose can put them back
  const originals = [...doc.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].map((el) => ({
    el,
    href: el.getAttribute('href'),
    type: el.getAttribute('type'),
  }));
  let created: HTMLLinkElement | null = null;
  let appliedKey = '';
  let appliedHref: string | null = null;
  const iconCache = new Map<string, string>();
  let bloomed = false;
  let stopDue: (() => void) | null = null;

  const setIcon = (href: string | null): void => {
    if (href === null) {
      for (const o of originals) {
        if (o.href === null) o.el.removeAttribute('href');
        else o.el.setAttribute('href', o.href);
        if (o.type === null) o.el.removeAttribute('type');
        else o.el.setAttribute('type', o.type);
      }
      created?.remove();
      created = null;
    } else {
      let link = originals[0]?.el ?? created;
      if (!link) {
        link = created = doc.createElement('link');
        link.rel = 'icon';
        doc.head.appendChild(link);
      }
      link.setAttribute('type', 'image/png');
      link.setAttribute('href', href);
    }
    appliedHref = href;
  };

  let disposed = false;
  const update = (): void => {
    if (disposed) return;
    const st = deps.controller.status();
    const due = st.phase === 'idle' && !bloomed && (deps.due?.() ?? false);
    if (due) stopDue ??= deps.ticker?.start(update) ?? null;
    else {
      stopDue?.();
      stopDue = null;
    }
    const input = { phase: st.phase, timeline: st.timeline, done: bloomed, due };
    const title = titleFor(input, baseTitle);
    if (doc.title !== title) doc.title = title;

    const model = faviconModel(input);
    const key = faviconKey(model);
    if (key === appliedKey) return;
    appliedKey = key;
    let href = iconCache.get(key);
    if (href === undefined) {
      href = renderIcon(model);
      if (iconCache.size > 64) iconCache.clear();
      iconCache.set(key, href);
    }
    if (href) setIcon(href);
  };

  const seen = (): void => {
    if (bloomed && deps.attended()) {
      bloomed = false;
      update();
    }
  };

  const offs = [
    deps.controller.onTick(update),
    deps.store.subscribe(() => update()),
    deps.bus.on('session:start', () => {
      bloomed = false;
      update();
    }),
    deps.bus.on('session:complete', () => {
      bloomed = !deps.attended();
      update();
    }),
    deps.bus.on('schedule:due', update),
  ];
  win.addEventListener('focus', seen);
  doc.addEventListener('visibilitychange', seen);
  update();

  return {
    update,
    faviconHref: () => appliedHref,
    bloomed: () => bloomed,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopDue?.();
      for (const off of offs) off();
      win.removeEventListener('focus', seen);
      doc.removeEventListener('visibilitychange', seen);
      doc.title = baseTitle;
      setIcon(null);
    },
  };
}
