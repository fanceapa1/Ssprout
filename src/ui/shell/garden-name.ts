import { fragment, h, setText } from '../dom';
import type { PanelHost } from './panels';

export interface GardenName {
  readonly el: HTMLButtonElement;
  setName(name: string): void;
  /** the panel it opens; null leaves plain words (a visit to someone with one garden) */
  setPanel(id: string | null): void;
  dispose(): void;
}

/** The garden's name, top left: it says where you are, and pressing it is how you go elsewhere. */
export function createGardenName(opts: { name: string; panels: PanelHost; panel: string | null; chevron: string }): GardenName {
  const { panels } = opts;
  let panel = opts.panel;
  const words = h('span.shell-name-text', {}, opts.name);
  const chevron = h('span.shell-name-chevron', {}, fragment(opts.chevron));
  const el = h('button.shell-bar.shell-name', { type: 'button', 'data-ui': 'garden-name', onclick: () => panel && panels.toggle(panel, el) }, words, chevron);

  function sync(): void {
    el.disabled = panel === null;
    chevron.hidden = panel === null;
    if (panel === null) {
      el.removeAttribute('aria-haspopup');
      el.removeAttribute('aria-expanded');
      return;
    }
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', String(panels.current()?.id === panel));
  }
  const off = panels.onChange(sync);
  sync();

  return {
    el,
    setName: (name) => setText(words, name),
    setPanel(id) {
      panel = id;
      sync();
    },
    dispose() {
      off();
      el.remove();
    },
  };
}
