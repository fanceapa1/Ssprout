import type { StudioEntry, StudioSection } from '../../studio/types';
import accountCss from '../account/account.css?inline';
import { h } from '../dom';
import friendsCss from '../friends/friends.css?inline';
import { createRow } from '../friends/rows';
import uiCss from '../theme/index.css?inline';
import { AVATAR_WASHES, createAvatar, createBadge } from './avatar';
import { confirmRow } from './dialog';
import { createField, createForm } from './form';
import kitCss from './kit.css?inline';
import { createMenu, createTabs } from './menu';

/**
 * The account UI's controls (docs/systems/ui.md › The account kit): the real elements with their
 * real styles, drawn through an SVG `foreignObject`. Web fonts do not load there: the shapes and
 * colours are what to judge; the page itself is in the account specs' screenshots.
 */
const PAPER = '#f1e8d4';

function draw(canvas: HTMLCanvasElement, w: number, hgt: number, ...nodes: Node[]): void {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const css = [uiCss, kitCss, accountCss, friendsCss, '*{animation:none!important}'].join('\n').replace(/@import[^;]+;/g, '');
  const root = h('div.ui.ui-root', { 'data-tone': 'day', style: { padding: '16px', boxSizing: 'border-box', width: `${w}px` } }, ...nodes);
  const style = h('style', {}, css);
  const page = h('div', {}, style, root);
  const html = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const entry = (id: string, label: string, w: number, hgt: number, nodes: () => Node[]): StudioEntry => ({ id, label, w, h: hgt, render: (canvas) => draw(canvas, w, hgt, ...nodes()) });

const row = (...nodes: Node[]): HTMLElement => h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center' } }, ...nodes);

const section: StudioSection = {
  id: 'ui-kit',
  title: 'UI · account kit',
  order: 523,
  entries: [
    entry('avatars', 'avatars: an initial on one of six washes picked by the id; the sprout without a name', 480, 90, () => [
      row(
        ...AVATAR_WASHES.map((_, i) => {
          const a = createAvatar({ size: 44 });
          a.set({ name: ['Mika', 'Ada', 'Tom', 'Élan', 'Lena', 'Yū'][i]!, seed: `studio-${i * 5}` });
          return a.el;
        }),
        createAvatar({ size: 44 }).el,
      ),
    ]),
    entry('badges', 'the mark on the avatar: a numeral on an ink slip, never a red dot', 240, 60, () => [
      row(
        ...([1, 7, 12, '!'] as const).map((n) => {
          const b = createBadge();
          b.set(n);
          return b.el;
        }),
      ),
    ]),
    entry('form', 'a form: hint, a wrong field, Show, the form error with its action, the busy-able seal', 460, 560, () => {
      const name = createField({ label: 'Username', name: 'username', autocomplete: 'username', hint: '3–32 letters or numbers. You can use . - _ between them.' });
      const password = createField({ label: 'Password', name: 'password', type: 'password', autocomplete: 'new-password', reveal: true });
      name.input.setAttribute('value', 'mika.study');
      password.setError('Use at least 8 characters.');
      const form = createForm({ name: 'studio', submit: 'Sign up', busy: 'Creating account…', fields: [name, password], onSubmit: async () => undefined });
      form.setError('Study Sprout has been updated. Reload the page to continue.', { label: 'Reload', run: () => undefined });
      return [form.el];
    }),
    entry('menu', 'the menu with a badge, an item needing attention and a separated item', 320, 300, () => {
      const items = [
        { id: 'choose', label: 'Choose which garden…', badge: '!' as const },
        { id: 'friends', label: 'Friends', badge: 2 },
        { id: 'settings', label: 'Settings' },
        { id: 'log-out', label: 'Log out', separated: true },
      ].map((i) => ({ ...i, run: () => undefined }));
      const menu = createMenu(h('button', {}), { label: 'Account', items: () => items });
      menu.render();
      menu.el.removeAttribute('popover');
      menu.el.hidden = false;
      menu.el.style.position = 'static';
      menu.el.style.width = '288px';
      menu.el.style.overflow = 'visible';
      return [menu.el];
    }),
    entry('tabs', 'tabs with a count', 460, 120, () => {
      const p = (t: string) => h('p', {}, t);
      const tabs = createTabs({ label: 'Friends', tabs: [{ id: 'a', label: 'Friends', count: 4, panel: p('The first panel.') }, { id: 'b', label: 'Requests', count: 2, panel: p('') }, { id: 'c', label: 'Add friend', panel: p('') }] });
      return [tabs.el];
    }),
    entry('code', 'the recovery code: six numbered words between two brushed lines', 540, 190, () => [
      h('div.kit-dialog', {}, h('p.account-code', {}, ...['lantern', 'willow', 'pond', 'heron', 'cedar', 'moss'].map((w) => h('span', {}, w)))),
    ]),
    entry('people', 'a part of a dialog: its name with a rule, then people', 560, 210, () => {
      const rows = ['Mika', 'Wilhelmina Featherstone'].map((name, i) => {
        const row = createRow('data-friend-id', `studio-${i}`);
        row.set(name, 'Friends since 3 December', { name, seed: `studio-${i * 5}` });
        row.actions.append(h('button.btn', {}, 'Visit'));
        return row.el;
      });
      return [h('section.friends-part', { style: { margin: '0' } }, h('h3', {}, 'Received'), h('ul.friends-list', {}, ...rows))];
    }),
    entry('confirm', 'a question in place, with a danger answer', 460, 180, () => [confirmRow({ text: "Remove Mika? You won't be able to visit each other. Mika won't be told.", yes: 'Remove', danger: true, onYes: () => undefined })]),
    entry('dialog-toast', 'a dialog’s paper (its head and a line) and a toast', 560, 370, () => [
      h(
        'div.sheet.kit-dialog',
        {},
        h('div.sheet-inner', {}, h('header.sheet-head', {}, h('h2.title', {}, 'Log out?')), h('p', {}, 'Your garden is saved to your account. It will be removed from this browser until you log in again.'), h('div.kit-actions', {}, h('button.btn.btn-main', {}, 'Log out'), h('button.btn', {}, 'Cancel'))),
      ),
      h('div.slip.kit-toast', { style: { position: 'static', transform: 'none', marginTop: '14px' } }, h('p', {}, 'Gardens combined: 54 plants.'), h('button.btn', {}, 'Download backup')),
    ]),
  ],
};

export default section;
