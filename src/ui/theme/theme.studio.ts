import type { StudioEntry, StudioSection } from '../../studio/types';
import type { Tone } from '../ambient-light';
import { fragment, h } from '../dom';
import { LINE_ICONS, type LineIconName } from '../icons';
import baseCss from './base.css?inline';
import controlsCss from './controls.css?inline';
import tokensCss from './tokens.css?inline';

/**
 * The theme (docs/systems/ui.md › Theme): the real elements and styles through an SVG `foreignObject`,
 * with hover, focus and press held by classes. Web fonts do not load there: judge shape and colour.
 */
const held = [tokensCss, baseCss, controlsCss]
  .join('\n')
  .replace(/\(hover:\s*hover\)/g, 'all')
  .replace(/:(hover|active|focus-visible)/g, '.is-$1');

type Layout = 'desk' | 'phone' | 'rail';

function draw(canvas: HTMLCanvasElement, w: number, hgt: number, tone: Tone, layout: Layout, nodes: Node[]): void {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = tone === 'night' ? '#1d2535' : '#f1e8d4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const root = h('div.ui.paper', { 'data-tone': tone, 'data-layout': layout, style: { padding: '16px', boxSizing: 'border-box', width: `${w}px`, height: `${hgt}px` } }, ...nodes);
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, held), root));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const icon = (name: LineIconName, cls = ''): Element => fragment(LINE_ICONS[name].replace('class="icon', `class="icon ${cls}`));
const row = (...nodes: Node[]): HTMLElement => h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center', marginBottom: '12px' } }, ...nodes);
const grid = (columns: string, ...nodes: Node[]): HTMLElement => h('div', { style: { display: 'grid', gridTemplateColumns: columns, gap: '12px 14px', alignItems: 'center', justifyItems: 'start' } }, ...nodes);
const note = (text: string): HTMLElement => h('span.t-small', { style: { color: 'var(--ink-2)' } }, text);

const STATES = ['rest', 'is-hover', 'is-focus-visible', 'is-active', 'disabled'] as const;
type State = (typeof STATES)[number];
const heads = (): Node[] => ['', 'rest', 'hover', 'focus', 'pressed', 'disabled'].map(note);
const cls = (s: State): string => (s.startsWith('is-') ? `.${s}` : '');
const off = (s: State): Record<string, unknown> => (s === 'disabled' ? { 'aria-disabled': 'true' } : {});
const inStates = (name: string, make: (s: State) => Node): Node[] => [note(name), ...STATES.map(make)];

const TOKENS: ReadonlyArray<[token: string, use: string]> = [
  ['surface', 'the paper'],
  ['well', 'a deeper tone of it: a chosen row'],
  ['line', 'fine rules'],
  ['edge', 'empty squares, thin tracks'],
  ['ink', 'text, marks, growth'],
  ['ink-2', 'secondary text'],
  ['seal', 'the main action, what is chosen'],
  ['on-seal', 'on the seal'],
  ['water', 'breaks'],
  ['break', 'a break as a ground: strip, widget'],
  ['on-break', 'on break'],
  ['stone', 'paused'],
  ['danger', 'delete account, field errors'],
];
const TYPE = ['digits', 'word', 'total', 'title-big', 'title', 'state', 'body', 'label', 'small', 'micro'] as const;

const swatch = (token: string, use: string, fill = `var(--${token})`): Node[] => [
  h('span', { style: { width: '44px', height: '28px', background: fill, border: '1px solid var(--edge)' } }),
  h('span.t-label', {}, `--${token}`),
  note(use),
];

const field = (label: string, attrs: Record<string, unknown>, foot: Node | null, state = ''): HTMLElement =>
  h('label.field', { style: { width: '210px' } }, h('span.field-label', {}, label), h(`input.field-input${state}`, { type: 'text', ...attrs }), foot);
const slider = (fill: number, state = '', attrs: Record<string, unknown> = {}): HTMLElement =>
  h(`input.slider${state}`, { type: 'range', min: '0', max: '100', value: String(fill * 100), 'aria-label': 'Time', style: { '--fill': String(fill), width: '110px' }, ...attrs });

const buttons = (): Node[] => [
  grid(
    '70px repeat(5, auto)',
    ...heads(),
    ...inStates('main', (s) => h(`button.btn.btn-main${cls(s)}`, off(s), 'Save plan')),
    ...inStates('square', (s) => h(`button.btn.btn-main.btn-square${cls(s)}`, off(s), 'Start studying')),
    ...inStates('in a line', (s) => h(`button.btn.btn-text${cls(s)}`, off(s), 'Rename')),
    ...inStates('button', (s) => h(`button.btn${cls(s)}`, off(s), 'Skip break')),
    ...inStates('with icon', (s) => h(`button.btn${cls(s)}`, off(s), icon('pause'), 'Pause')),
    ...inStates('danger', (s) => h(`button.btn.btn-danger${cls(s)}`, off(s), 'Remove')),
    ...inStates('icon', (s) => h(`button.btn.btn-icon${cls(s)}`, { 'aria-label': 'Pause', ...off(s) }, icon('pause'))),
    ...inStates('bare', (s) => h(`button.btn.btn-icon.btn-bare${cls(s)}`, { 'aria-label': 'Close', ...off(s) }, icon('close'))),
  ),
  h('div', { style: { margin: '18px 0 0 84px' } }, h('button.btn.btn-icon.is-hover', { 'aria-label': 'Floating timer', 'data-tooltip': 'Floating timer' }, icon('floating'))),
];

const choosing = (): Node[] => [
  grid(
    '70px repeat(5, auto)',
    ...heads(),
    ...inStates('segments', (s) =>
      h('div.seg', { role: 'group', style: { width: '136px' } }, h('button', { 'aria-pressed': 'true' }, 'Day'), h('button', { 'aria-pressed': 'false', class: s.startsWith('is-') ? s : undefined, ...off(s) }, 'Week')),
    ),
    ...inStates('shortcut', (s) => h(`button.shortcut${cls(s)}`, { 'aria-pressed': 'false', ...off(s) }, '25')),
    ...inStates('chosen', (s) => h(`button.shortcut${cls(s)}`, { 'aria-pressed': 'true', ...off(s) }, '50')),
    ...inStates('slider', (s) => slider(0.4, cls(s), off(s))),
    ...inStates('switch', (s) => h(`button.toggle${cls(s)}`, { role: 'switch', 'aria-checked': String(s !== 'rest'), ...off(s) }, h('span.toggle-track'), s === 'rest' ? 'Off' : 'On')),
    ...inStates('picture', (s) => plant(cls(s), { 'aria-checked': String(s === 'is-active' || s === 'rest'), ...off(s) })),
    ...inStates('line', (s) => plan(cls(s), { 'aria-checked': 'false', ...off(s) })),
    ...inStates('chosen', (s) => plan(cls(s), { 'aria-checked': 'true', ...off(s) })),
  ),
];
const plan = (state: string, attrs: Record<string, unknown>): HTMLElement =>
  h(`button.choice${state}`, { role: 'radio', style: { width: '136px' }, ...attrs }, h('span', {}, 'Pomodoro'), h('span.list-line', {}, '35, break 5, 35'));

const plant = (state: string, attrs: Record<string, unknown>): HTMLElement =>
  h(`button.choice.choice-ring${state}`, { role: 'radio', style: { width: '96px' }, ...attrs }, h('span.picture', { style: { height: '76px', marginBottom: '6px' } }), 'Azalea');

const fields = (): Node[] => [
  row(
    field('What are you studying?', { placeholder: 'Biology ch. 4' }, h('span.field-hint', {}, 'Up to 40 letters.')),
    field('Focus', { value: 'Biology ch. 4' }, null, '.is-focus-visible'),
  ),
  row(
    field('Wrong', { value: 'Biology', 'aria-invalid': 'true' }, h('span.field-error', {}, 'Use at least 8 characters.')),
    field('Disabled', { value: 'Biology ch. 4', disabled: '' }, null),
  ),
];

const listRow = (name: LineIconName, title: string, line: string, state = ''): HTMLElement =>
  h('li', {}, h(`button.list-row${state}`, {}, icon(name), h('span.list-text', {}, title, h('span.list-line', {}, line)), icon('forward')));
const rows = (): Node[] => [
  h('div.slip', { style: { display: 'inline-flex', gap: '12px', padding: '2px 14px', marginBottom: '18px' } }, h('button.btn.btn-bare', {}, icon('progress'), 'Progress'), h('button.btn.btn-bare.is-hover', {}, icon('calendar'), 'Calendar'), h('button.btn.btn-bare', {}, icon('more'), 'More')),
  h(
    'ul.list',
    {},
    listRow('bell', 'Notifications', 'On, for breaks and the end of a session'),
    listRow('book', 'Pressed flowers', '3 plants you replaced', '.is-hover'),
    listRow('save', 'Garden data', 'Save a copy, or bring one back', '.is-focus-visible'),
    h('li.list-row', {}, h('span.list-text', {}, 'Organic chemistry'), note('1 h 50 min')),
  ),
];

const icons = (): Node[] => [
  h(
    'div',
    { style: { display: 'grid', gridTemplateColumns: 'repeat(9, 1fr)', gap: '14px 6px' } },
    ...(Object.keys(LINE_ICONS) as LineIconName[]).map((n) => h('div', { style: { display: 'grid', justifyItems: 'center', gap: '4px' } }, icon(n), h('span.t-micro', {}, n))),
  ),
  h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '18px' } }, icon('sprout', 'icon-state'), h('span.t-state', {}, 'Focus'), note('22 px, stroke 2, beside the state word')),
];

const type = (): Node[] =>
  TYPE.map((t) => h('div', { style: { display: 'flex', gap: '16px', alignItems: 'baseline', marginBottom: '8px' } }, h('span.t-micro', { style: { width: '64px', flex: 'none' } }, t), h(`span.t-${t}`, { style: { whiteSpace: 'nowrap' } }, t === 'digits' ? '24:13' : t === 'word' ? 'Done' : t === 'total' ? '1 h 40 min' : 'Hanashōbu, 25 min')));

const entry = (id: string, label: string, w: number, hgt: number, nodes: () => Node[], tone: Tone = 'day', layout: Layout = 'desk'): StudioEntry => ({
  id,
  label,
  w,
  h: hgt,
  render: (canvas) => draw(canvas, w, hgt, tone, layout, nodes()),
});
const inTones = (id: string, label: string, w: number, hgt: number, nodes: () => Node[]): StudioEntry[] =>
  (['day', 'night'] as const).map((tone) => entry(`${id}-${tone}`, `${label}, ${tone}`, w, hgt, nodes, tone));

const section: StudioSection = {
  id: 'ui-theme',
  title: 'UI · theme',
  order: 519,
  entries: [
    ...inTones('colours', 'the colour tokens', 420, 700, () => [
      grid('44px 90px 1fr', ...TOKENS.flatMap(([t, use]) => swatch(t, use)), ...swatch('wash', 'behind the timer, the veil', 'rgb(var(--wash))')),
    ]),
    ...inTones('buttons', 'buttons in every state', 960, 660, buttons),
    ...inTones('choosing', 'what is chosen, in every state', 860, 700, choosing),
    ...inTones('fields', 'fields: hint, focus, error, disabled', 480, 230, fields),
    ...inTones('rows', 'a bar and list rows: rest, hover, focus, plain', 420, 330, rows),
    ...inTones('icons', 'the line icons at 20 px', 620, 260, icons),
    ...(['desk', 'phone', 'rail'] as const).map((l) => entry(`type-${l}`, `the type scale on ${l}`, 420, 480, type, 'day', l)),
    entry('type-phone-large', 'the phone scale beside the seal', 390, 130, () => [row(h('span.t-total', {}, '12 plants'), h('button.btn.btn-main.btn-square', {}, 'Start studying'))], 'day', 'phone'),
  ],
};

export default section;
