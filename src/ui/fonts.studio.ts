import type { StudioEntry, StudioSection } from '../studio/types';
import antique from './fonts/zen-antique-latin-400-normal.woff2?inline';
import kakuBold from './fonts/zen-kaku-gothic-new-latin-700-normal.woff2?inline';
import kaku from './fonts/zen-kaku-gothic-new-latin-500-normal.woff2?inline';
import fontsCss from './fonts.css?inline';

/**
 * The typeface (ADR 0442, docs/systems/ui.md › Typeface) at the app's sizes, by day and at night.
 * Real CSS through an SVG `foreignObject`; it loads no files, so the faces are inlined here.
 */
const fallbacks = (fontsCss.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter((rule) => rule.includes('Fallback')).join('\n');
const css = `
@font-face { font-family: 'Zen Antique'; font-weight: 400; src: url('${antique}') format('woff2'); }
@font-face { font-family: 'Zen Kaku Gothic New'; font-weight: 500; src: url('${kaku}') format('woff2'); }
@font-face { font-family: 'Zen Kaku Gothic New'; font-weight: 700; src: url('${kakuBold}') format('woff2'); }
${fallbacks}
.s { box-sizing: border-box; height: 100%; padding: 24px; font: 500 15px/22px 'Zen Kaku Gothic New', 'Zen Kaku Gothic New Fallback', sans-serif;
  font-synthesis: none; -webkit-font-smoothing: antialiased; background: #fbfaf4; color: #1d2923; --soft: #4b5850; --leaf: #2e6143; --on: #fff; --edge: #7b877d; }
.night { background: #17212b; color: #eff3ee; --soft: #b6c2c4; --leaf: #a6d3a3; --on: #10211a; --edge: #8595a0; }
.d { font-family: 'Zen Antique', 'Zen Antique Fallback', serif; font-weight: 400; }
.n { font-variant-numeric: tabular-nums; line-height: 1; white-space: nowrap; }
.b { font-weight: 700; } .soft { color: var(--soft); }
.row { display: flex; gap: 14px; align-items: baseline; margin-top: 14px; white-space: nowrap; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
.btn { height: 44px; padding: 0 20px; border-radius: 12px; border: 1px solid var(--edge); display: inline-flex; align-items: center; }
.main { background: var(--leaf); border-color: var(--leaf); color: var(--on); font-weight: 700; }
.fb .d { font-family: 'Zen Antique Fallback'; } .fb { font-family: 'Zen Kaku Gothic New Fallback'; }
`;

const sheet = (id: string, label: string, w: number, h: number, tone: '' | 'night', body: string): StudioEntry => ({
  id,
  label,
  w,
  h,
  render(canvas) {
    const ctx = canvas.getContext('2d')!;
    const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="height:100%"><style><![CDATA[${css}]]></style><div class="s ${tone}">${body}</div></div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  },
});

const size = (px: number, line: number | string = `${Math.round(px * 1.4)}px`): string => `style="font-size:${px}px;line-height:${line}"`;

const PAIR = `<div class="two"><div>
  <div class="row" style="margin:0;gap:8px"><span class="d" ${size(16, '22px')}>Focus</span><span>Biology ch. 4</span></div>
  <div class="d n" style="font-size:88px;margin:4px 0 0 -3px">24:13</div><div class="d n" style="font-size:88px;margin-left:-3px">11:17</div>
  <div class="row"><span class="d n" ${size(64, 1)}>08:46</span><span class="d n" ${size(56, 1)}>19:05</span></div>
  <div class="row"><span class="d" ${size(63, 1)}>Done</span><span class="d" ${size(46, 1)}>Done</span></div>
  <div class="d" style="font-size:30px;line-height:36px;margin-top:14px">1 h 40 min</div>
</div><div>
  <div class="d" ${size(24, '32px')}>Study Sprout</div><div class="d" ${size(20, '28px')}>New session · Hanashōbu</div>
  <div class="b" style="font-size:14px;line-height:20px;margin-top:10px">What are you studying?</div>
  <div>Your Japanese iris has bloomed. 35, break 5, 35</div>
  <div class="soft" style="font-size:13.5px;line-height:18px">Break at 10:30, focus resumes at 10:35 · 2 h 5 min</div>
  <div class="soft" style="font-size:12.5px;line-height:16px">Hanashōbu · Shūmeigiku · Kikyō · Lḥdej</div>
  <div class="soft" style="font-size:11.5px;line-height:16px">Garden · Progress · Calendar · More · 09:00</div>
  <div class="row"><span class="btn main">Start studying</span><span class="btn">Choose a plant</span></div>
  <div class="row"><span class="btn">Pause</span><span class="btn">Skip break</span><span class="btn">End session</span></div>
</div></div>`;

const NAMES = 'Hanashōbu Shūmeigiku Kikyō';
const CAPS = 'Ōta Ūme ĀĒĪŌŪ āēīōū';
const MACRONS = [
  ['d', ''],
  ['', ''],
  ['b', ''],
]
  .map(([cls]) => `<div class="${cls}" style="margin-bottom:14px"><div ${size(44, '58px')}>${NAMES}</div><div ${size(44, '62px')}>${CAPS}</div><div ${size(14, '20px')}>${NAMES} · ${CAPS} · Lḥenna Naʿnaʿ</div></div>`)
  .join('');

const LINES = `<div class="d n" ${size(64, 1)}>24:13</div><div class="d" ${size(20, '28px')}>Your garden this week</div><div>Start studying, or choose a plant first.</div><div class="b">What are you studying?</div>`;
const LOADING = `<div class="two"><div>${LINES}</div><div class="fb">${LINES}</div></div>`;

const section: StudioSection = {
  id: 'ui-type',
  title: 'UI · typeface',
  order: 522,
  entries: [
    sheet('pair-day', 'Zen Antique and Zen Kaku Gothic New, by day', 760, 460, '', PAIR),
    sheet('pair-night', 'the same at night', 760, 460, 'night', PAIR),
    sheet('macrons-day', 'macrons at 44 px and 14 px', 760, 500, '', MACRONS),
    sheet('macrons-night', 'the same at night', 760, 500, 'night', MACRONS),
    sheet('loading', 'the faces (left) and what stands in while they load (right)', 760, 190, '', LOADING),
  ],
};

export default section;
