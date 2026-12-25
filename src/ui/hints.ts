import { allTips } from '../core/tips';
import type { UIContext } from './context';
import { accountTipFacts } from './garden-data';
import { fragment, h } from './dom';
import { LINE_ICONS } from './icons';
import { canNotify } from './notifications';

/** Every tip, the learned ones marked: More › Tips. `render` lists them as they are now. */
export function createTipsView(ctx: UIContext): { el: HTMLElement; render(): void } {
  const el = h('ul.list.ui.tip-list', { role: 'list' });
  return {
    el,
    render() {
      el.replaceChildren(
        ...allTips(ctx.deps.store.get(), { ...accountTipFacts(), notificationsSupported: canNotify(ctx.deps) }).map((t) =>
          h(
            'li.list-row.hint',
            { 'data-tip-id': t.id, 'data-retired': String(t.retired) },
            h('span.hint-copy', {}, t.copy),
            t.retired ? h('span.hint-state', {}, fragment(LINE_ICONS.check), 'learned') : null,
          ),
        ),
      );
    },
  };
}
