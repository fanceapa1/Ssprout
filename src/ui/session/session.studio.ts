import type { StudioEntry, StudioSection } from '../../studio/types';
import { dayKey } from '../../core/session-log';
import { h } from '../dom';
import { LINE_ICONS } from '../icons';
import type { LayoutMode } from '../shell/layout';
import { createNav, GARDEN } from '../shell/nav';
import shellCss from '../shell/shell.css?inline';
import baseCss from '../theme/base.css?inline';
import controlsCss from '../theme/controls.css?inline';
import tokensCss from '../theme/tokens.css?inline';
import sessionsCss from './sessions.css?inline';
import { createSessionPage, NOW, type SessionPage } from './testing-page';
import timerCss from './timer.css?inline';

/**
 * The timer block in every state at real window sizes (docs/systems/ui.md › The timer block): the real
 * elements on a real controller, through an SVG `foreignObject` over a plain wash. Web fonts do not load there.
 */
const css = [tokensCss, baseCss, controlsCss, shellCss, timerCss, sessionsCss, '*{transition:none!important;animation:none!important}'].join('\n');
const press = (p: SessionPage, act: string): void => p.timer.el.querySelector<HTMLElement>(`[data-act="${act}"]`)!.click();

const STATES = {
  first: () => undefined,
  idle(p) {
    for (const minutes of [50, 25, 25]) {
      p.begin('Reading', minutes);
      p.advance(minutes);
    }
    press(p, 'close');
    p.schedules.add({ name: 'Statistics ch. 5', date: '2026-12-25', time: '09:00' });
    p.render();
  },
  due(p) {
    p.schedules.add({ name: 'Organic chemistry', date: dayKey(NOW), time: '14:35', repeat: 'none', lengthMinutes: 50, planId: 'pomodoro' });
    p.render();
  },
  waiting(p) {
    p.begin('Essay draft', 50);
    p.advance(9);
    p.begin('Statistics', 25);
    p.advance(25);
    press(p, 'close');
  },
  focus(p) {
    p.begin();
    p.advance(50.8);
  },
  hour(p) {
    p.begin('Introduction to organic chemistry, ch. 12', 90);
    p.advance(10);
  },
  faded(p) {
    STATES.focus(p);
    p.root.dataset.quiet = 'faded';
  },
  break(p) {
    p.begin();
    p.advance(35.05);
  },
  paused(p) {
    STATES.focus(p);
    press(p, 'pause');
  },
  still(p) {
    STATES.paused(p);
    p.advance(30);
  },
  ending(p) {
    STATES.focus(p);
    press(p, 'end');
  },
  done(p) {
    p.begin();
    p.advance(75);
  },
  sessions(p) {
    p.begin('Biology ch. 4');
    p.advance(9);
    p.begin('Essay draft', 50);
    p.begin('Statistics', 25);
    p.panels.open('sessions');
  },
  strip(p) {
    STATES.focus(p);
    p.panels.open('progress');
  },
} satisfies Record<string, (p: SessionPage) => void>;

type State = keyof typeof STATES;
const SIZES: Record<LayoutMode, [number, number]> = { desk: [1440, 900], phone: [390, 844], rail: [844, 390] };

function markup(state: State, mode: LayoutMode, night: boolean): string {
  const widget = { supported: mode === 'desk', open: () => undefined, isOpen: () => false };
  const p = createSessionPage({ mode, widget, running: { get: () => null, set: () => undefined } });
  p.root.dataset.tone = night ? 'night' : 'day';
  if (mode === 'phone') p.root.style.setProperty('--safe-b', '22px');
  const nav = createNav({
    layout: p.layout,
    panels: p.panels,
    items: [
      { id: GARDEN, label: 'Garden', icon: LINE_ICONS.garden, in: ['phone'] },
      { id: 'progress', label: 'Progress', icon: LINE_ICONS.progress },
    ],
  });
  p.root.append(h('div.shell-top', {}, nav.el));
  STATES[state](p);
  const html = new XMLSerializer().serializeToString(h('div', {}, h('style', {}, css), p.root));
  nav.dispose();
  p.dispose();
  return html;
}

function draw(canvas: HTMLCanvasElement, state: State, mode: LayoutMode, night: boolean): void {
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [at, day, dark] of [[0, '#a9bcc4', '#3d4468'], [0.45, '#c3c897', '#59696c'], [0.7, '#5f8f78', '#2a4854'], [1, '#3e6f60', '#c9c4a8']] as const) g.addColorStop(at, night ? dark : day);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const [w, hgt] = SIZES[mode];
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject width="100%" height="100%">${markup(state, mode, night)}</foreignObject></svg>`;
  const img = new Image();
  img.onload = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`;
}

const entry = (state: State, mode: LayoutMode, night = false): StudioEntry => {
  const id = `${mode}-${state}${night ? '-night' : ''}`;
  return { id, label: `${mode}: ${state}${night ? ', night' : ''}`, w: SIZES[mode][0], h: SIZES[mode][1], render: (canvas) => draw(canvas, state, mode, night) };
};

const section: StudioSection = {
  id: 'ui-timer',
  title: 'UI · the timer block and the sessions',
  order: 522,
  entries: (['desk', 'phone', 'rail'] as const).flatMap((mode) => [
    ...(Object.keys(STATES) as State[]).filter((s) => s !== 'strip' || mode === 'phone').map((s) => entry(s, mode)),
    entry('focus', mode, true),
    entry('break', mode, true),
  ]),
};

export default section;
