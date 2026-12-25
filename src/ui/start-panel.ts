import type { StartPrefill } from '../core/schedule';
import { planToOffer, type PlanBlock, type StudyPlan } from '../core/plans';
import type { SelectableSpecies } from '../core/rewards';
import { speciesWords } from '../plants/types';
import type { UIContext } from './context';
import { clear, h, setText } from './dom';
import { createDurationControl } from './duration';
import { lineOfPlant, placesPhrase } from './format';
import { cardPreview, PICTURE, previewPixels } from './previews';
import { createRecentNames } from './recent-names';
import { guessFrame, heightOf, plantScale, shelfScale, standIn } from './shelf';
import type { Layout } from './shell/layout';
import type { Panel, PanelDef } from './shell/panels';
import { createStartStand } from './start-stand';
import type { PlantingDraft } from './types';

/**
 * Starting a session: what, how long, which breaks, which plant (docs/systems/ui.md › Starting a
 * session). One panel on desk and rail; on a phone the plants are a view pushed in it.
 */
export interface StartPanel {
  readonly def: PanelDef;
  /** re-read plans and species (e.g. after the garden changed) */
  refill(): void;
  /** paint every preview ahead in the plant view's worker, at idle priority (ADR 0222) */
  prewarm(): void;
  /** resolves once every card shows its preview (tests, shots) */
  previewsReady(): Promise<void>;
  dispose(): void;
}

export interface StartActions {
  chooseSpot(): void;
  /** the panel was closed, also by `chooseSpot` */
  closed?(): void;
}

export const TASK_MAX = 40;
/** the view of the panel that Back from the garden returns to (phones; elsewhere it changes nothing) */
export const PLANT_VIEW = 'plant';

/**
 * Prefill the draft from a planned session (ADR 0173): the name always; the total and the plan only
 * when given and offered. Plant and spot are chosen now. `link` ties the session to its occurrence.
 */
export function applyPrefill(draft: PlantingDraft, p: StartPrefill, plansFor: (minutes: number) => readonly { id: string }[]): void {
  draft.taskName = p.taskName.slice(0, TASK_MAX);
  if (p.goalMinutes !== null) draft.goalMinutes = p.goalMinutes;
  const offered = plansFor(draft.goalMinutes);
  if (p.planId !== null && offered.some((x) => x.id === p.planId)) draft.planId = draft.chosenPlan = p.planId;
  else if (p.goalMinutes !== null || !offered.some((x) => x.id === draft.planId)) draft.planId = null;
  draft.speciesId = null;
  draft.slotId = null;
  draft.link = p.link;
}

/** A normal start after a prefilled one: drop the link, the planned name and its breaks. */
export function clearPrefill(draft: PlantingDraft): void {
  if (!draft.link) return;
  draft.link = null;
  draft.chosenPlan = null;
  draft.taskName = '';
}

/** "No breaks" · "35, break 5, 35" · "2 breaks of 5 min" */
export function breaksLine(blocks: readonly PlanBlock[]): string {
  const breaks = blocks.filter((b) => b.kind === 'break');
  if (breaks.length === 0) return 'No breaks';
  if (breaks.length === 1) return blocks.map((b) => (b.kind === 'break' ? `break ${b.minutes}` : b.minutes)).join(', ');
  return `${breaks.length} breaks of ${breaks[0]!.minutes} min`;
}

/** "Grows on the ledges or on the banks." from the garden's own words; empty without a place */
function growsLine(places: string): string {
  const parts = places.split(' · ').filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts.pop()!;
  return `Grows ${parts.length ? `${parts.join(', ')} or ${last}` : last}.`;
}

/** CSS px: the tallest shelf, and the widest a plant stands on one (three beside each other on a phone) */
const SHELF = { h: 92, w: 102 };

const FULL = 'All its spots are taken by growing plants.';

interface WaitingPreview {
  art: HTMLElement;
  canvas: HTMLCanvasElement;
  speciesId: string;
  hurried?: Promise<void>;
}

/** A card stays for the life of the garden's list (ADR 0428): a refill changes only what differs. */
interface Card {
  li: HTMLLIElement;
  button: HTMLButtonElement;
  art: HTMLElement;
  canvas: HTMLCanvasElement;
  desc: HTMLElement;
  name: string;
  description: string;
  size: { w: number; h: number };
  required: number;
  locked: boolean;
  full: boolean;
  shows: string;
}

/** The plants that need the same time; a change of time moves whole groups, never a card. */
interface Group {
  el: HTMLElement;
  heading: HTMLElement;
  list: HTMLUListElement;
}

export function createStartPanel(ctx: UIContext, draft: PlantingDraft, layout: Layout, actions: StartActions): StartPanel {
  const { controller } = ctx.deps;
  let panel: Panel | null = null;
  let open = false;
  /** a plant was pressed that cannot be chosen: the footer says why */
  let asked: string | null = null;

  // ── what, how long, breaks ──
  const task = h('input.field-input.task-input', {
    type: 'text',
    maxLength: TASK_MAX,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'Biology ch. 4',
    'data-anchor': 'task',
  });
  task.addEventListener('input', () => {
    draft.taskName = task.value.slice(0, TASK_MAX);
    if (draft.taskName.trim()) controller.retireTip('task');
  });
  const toDuration = (): void => duration.el.querySelector('input')?.focus();
  task.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    toDuration();
  });
  const recent = createRecentNames(task, () => ctx.deps.store.get(), toDuration);
  const duration = createDurationControl(draft.goalMinutes, setMinutes);
  const plans = h('div.start-plans', { role: 'radiogroup', 'aria-labelledby': 'start-breaks', 'data-anchor': 'plan' });
  const length = h('section', {}, h('h3.t-state', {}, 'How long?'), duration.el);
  /** the note about notifications waits for a chosen time: picked here, planned, or left as it is */
  const settleLength = (settled = true): void => void (settled ? (length.dataset.anchor = 'length') : delete length.dataset.anchor);
  const what = h(
    'div.start-what',
    {},
    h('div', {}, h('label.field', {}, h('span.field-label', {}, 'What are you studying?'), task), recent.el),
    length,
    h('section', {}, h('h3#start-breaks.t-state', {}, 'Breaks'), plans),
  );
  const stand = createStartStand(ctx.previews, () => layout.mode() === 'phone' && showPlants());
  what.append(stand.el);

  // ── plants ──
  const plants = h('div.start-plants', { role: 'group', 'aria-label': 'Choose a plant', 'data-anchor': 'species' });
  const start = h('div.ui.start', {}, what, plants);
  /** the phone's second page; it holds the plants while it is open */
  const page = h('div.ui.start-page');
  let paged = false;

  // ── footers ──
  const footName = h('strong.start-foot-name');
  const footLine = h('span.start-foot-line');
  const main = h('button.btn.btn-main.choose-spot', { type: 'button', onclick: pressMain }, 'Choose a spot');
  const foot = h('div.ui.start-foot', {}, h('p.start-foot-text', { 'aria-live': 'polite' }, footName, footLine), main);
  const nextFoot = h('div.ui.start-foot', {}, h('button.btn.btn-main.choose-plant', { type: 'button', onclick: showPlants }, 'Choose a plant'));

  function setMinutes(minutes: number, committed: boolean): void {
    draft.goalMinutes = minutes;
    if (committed) settleLength();
    refill();
    if (!committed) return;
    controller.updateSettings({ lastGoalMinutes: minutes });
    controller.retireTip('duration');
  }

  // ── breaks ──
  let plansShown = '';
  function planCard(p: StudyPlan): HTMLElement {
    const checked = p.id === draft.planId;
    return h(
      'button.choice.start-plan',
      { type: 'button', role: 'radio', 'aria-checked': String(checked), tabindex: checked ? 0 : -1, 'data-plan-id': p.id, onclick: () => selectPlan(p.id) },
      h('span', {}, p.name),
      h('span.start-plan-line', {}, breaksLine(p.blocks)),
      blocksOf(p),
    );
  }
  const blocksOf = (p: StudyPlan): HTMLElement =>
    h('span.start-blocks', { 'aria-hidden': 'true' }, ...p.blocks.map((b) => h('i', { 'data-kind': b.kind, style: { flexGrow: String(b.minutes) } })));
  function renderPlans(): void {
    const list = controller.recommendPlans(draft.goalMinutes);
    draft.planId = (list.find((p) => p.id === draft.chosenPlan) ?? planToOffer(draft.goalMinutes, list))?.id ?? null;
    const shows = JSON.stringify([draft.planId, list.map((p) => [p.id, p.name, p.blocks])]);
    if (shows === plansShown) return;
    plansShown = shows;
    const only = list.length === 1 ? list[0]! : null;
    plans.setAttribute('role', only ? 'group' : 'radiogroup');
    plans.replaceChildren(...(only ? [h('p.start-only-plan', { 'data-plan-id': only.id }, `${only.name}, ${breaksLine(only.blocks).toLowerCase()}`, blocksOf(only))] : list.map(planCard)));
  }
  plans.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const all = [...plans.querySelectorAll<HTMLButtonElement>('.start-plan')];
    const next = all[(all.findIndex((c) => c.dataset.planId === draft.planId) + step + all.length) % all.length];
    if (!next) return;
    e.preventDefault();
    selectPlan(next.dataset.planId!);
    next.focus();
  });
  function selectPlan(id: string): void {
    draft.planId = draft.chosenPlan = id;
    plansShown = '';
    controller.retireTip('plan');
    for (const c of plans.querySelectorAll<HTMLElement>('.start-plan')) {
      const on = c.dataset.planId === id;
      c.setAttribute('aria-checked', String(on));
      c.tabIndex = on ? 0 : -1;
    }
  }

  // ── previews (ADR 0222): never painted in the click; each card fills in as its sprite lands ──
  const waiting = new Map<HTMLElement, WaitingPreview>();
  let watcher: IntersectionObserver | null = null;
  let generation = 0;

  function land(w: WaitingPreview): void {
    if (waiting.get(w.art) !== w) return;
    waiting.delete(w.art);
    const drawn = ctx.previews.paintReady(w.canvas, w.speciesId, cardPreview(w.speciesId));
    // `landed` fades the plant in over its plot; a card with nothing to draw keeps the plot
    w.art.dataset.preview = drawn ? 'landed' : 'none';
    layShelves();
    renderStand();
  }

  /** bring a card's preview to the front of the worker's queue and fill the card when it lands */
  function hurry(w: WaitingPreview): Promise<void> {
    w.hurried ??= ctx.previews
      .whenReady(w.speciesId, cardPreview(w.speciesId))
      .catch(() => false)
      .then(() => land(w));
    return w.hurried;
  }

  /** the cards on screen first; once those have landed, the rest */
  function watchPreviews(): void {
    const gen = ++generation;
    watcher?.disconnect();
    watcher = null;
    if (waiting.size === 0) return;
    if (typeof IntersectionObserver !== 'function') {
      for (const w of waiting.values()) void hurry(w);
      return;
    }
    let first = true;
    const observer = new IntersectionObserver((entries) => {
      const shown: Promise<void>[] = [];
      for (const e of entries) {
        const w = waiting.get(e.target as HTMLElement);
        if (w && e.isIntersecting) shown.push(hurry(w));
        if (!w) observer.unobserve(e.target);
      }
      if (!first) return;
      first = false;
      void Promise.all(shown).then(() => {
        if (gen !== generation || !open) return;
        for (const w of waiting.values()) void hurry(w);
      });
    });
    for (const art of waiting.keys()) observer.observe(art);
    watcher = observer;
  }

  function prewarm(): void {
    // the cards too, so the click that opens the panel only shows them (ADR 0428)
    if (cards.size === 0 && !open) renderPlants();
    for (const id of cards.keys()) void ctx.previews.prewarm(id, cardPreview(id));
  }

  async function previewsReady(): Promise<void> {
    while (waiting.size > 0) await Promise.all([...waiting.values()].map(hurry));
  }

  // ── plant cards ──
  /** in the order they stand on the panel */
  const cards = new Map<string, Card>();
  const groups = new Map<number, Group>();
  let cardsFor: { sceneryId: string | null; slots: unknown; width: number } = { sceneryId: null, slots: null, width: 0 };
  /** the panel is being opened: previews that landed meanwhile are drawn, waiting ones watched */
  let opening = false;

  function createCard(s: SelectableSpecies): Card {
    const def = s.species;
    const words = speciesWords(def, ctx.deps.store.get().scenery);
    const places = growsLine(placesPhrase(def, ctx.deps.slots(), ctx.deps.habitatWords?.()));
    // sized once here: a canvas resized later is cleared and laid out again
    const canvas = h('canvas.plant-preview', { 'aria-hidden': 'true', ...previewPixels(cardPreview(def.id)) });
    const art = h('span.picture.start-art', {}, canvas);
    const desc = h('span.visually-hidden', { id: `plant-desc-${def.id}` });
    const button = h(
      'button.choice.choice-ring.start-plant',
      { type: 'button', 'data-species-id': def.id, 'data-tier': def.tier, 'aria-pressed': 'false', 'aria-describedby': desc.id, onclick: () => choose(def.id) },
      art,
      h('span.start-plant-name', {}, def.name),
      words.nativeName ? h('span.start-plant-native', { lang: words.nativeLang }, words.nativeName) : null,
    );
    return {
      li: h('li', {}, button, desc),
      button,
      art,
      canvas,
      desc,
      name: def.name,
      size: def.size,
      description: [lineOfPlant(words.description), places].filter(Boolean).join(' '),
      required: s.requiredMinutes,
      locked: false,
      full: false,
      shows: '',
    };
  }

  function groupFor(required: number): Group {
    let g = groups.get(required);
    if (!g) {
      const heading = h('h3.t-state');
      const list = h('ul.start-grid', { role: 'list' });
      g = { el: h('section.start-group', { 'data-minutes': required }, heading, list), heading, list };
      groups.set(required, g);
    }
    return g;
  }

  /** Every plant on its shelf's line: one scale for a shelf, and a taller shelf for taller plants. */
  function layShelves(): void {
    const dpr = PICTURE.dpr;
    const frames = new Map([...cards].map(([id, c]) => [c, ctx.previews.frame(id, cardPreview(id)) ?? guessFrame(c.size, c.canvas.width, c.canvas.height)] as const));
    const tallest = Math.max(...[...frames.values()].map(heightOf));
    for (const [minutes, g] of groups) {
      const own = [...frames].filter(([c]) => c.required === minutes);
      if (own.length === 0) continue;
      const most = SHELF.h * (Math.max(...own.map(([, f]) => heightOf(f))) / tallest) ** 0.35;
      const scale = shelfScale(own.map(([, f]) => f), { w: SHELF.w, h: most });
      for (const [c, f] of own) standIn(c.art, c.canvas, f, plantScale(f, scale, dpr));
      g.list.style.setProperty('--shelf-h', `${Math.max(...own.map(([c]) => parseFloat(c.art.style.height)))}px`);
    }
  }

  function renderStand(): void {
    if (layout.mode() !== 'phone') return stand.portrait(asked ?? draft.speciesId);
    const painted = [...plants.querySelectorAll<HTMLElement>('.start-plant[data-locked="false"][data-full="false"]')].flatMap((b) => {
      const id = b.dataset.speciesId!;
      const c = cards.get(id)!;
      const frame = waiting.has(c.art) ? null : ctx.previews.frame(id, cardPreview(id));
      return frame ? [{ id, canvas: c.canvas, frame }] : [];
    });
    stand.plants(painted.sort((a, b) => Number(b.id === draft.speciesId) - Number(a.id === draft.speciesId)));
  }

  const needs = (c: Card): string => `${c.name} needs ${c.required} min or more.`;

  function choose(id: string): void {
    const c = cards.get(id);
    if (!c) return;
    asked = c.locked || c.full ? id : null;
    if (!asked) {
      if (draft.speciesId !== id) draft.slotId = null;
      draft.speciesId = id;
      markChosen();
      settleLength();
      ctx.changed();
    }
    renderFoot();
  }

  function markChosen(): void {
    for (const [id, c] of cards) {
      const on = String(draft.speciesId === id);
      if (c.button.getAttribute('aria-pressed') !== on) c.button.setAttribute('aria-pressed', on);
    }
  }

  function renderPlants(): void {
    const list = controller.selectableSpecies(draft.goalMinutes);
    // a species whose every spot holds another session's plant would lead to a garden with nowhere
    // to plant: it is shown, says why, and cannot be chosen (ADR 0205)
    const full = new Set(list.filter((s) => !s.locked && controller.placementOptions(s.species.id).length === 0).map((s) => s.species.id));
    const current = list.find((s) => s.species.id === draft.speciesId);
    if (!current || current.locked || full.has(current.species.id)) {
      // the time was made too short for it: say so, and offer the time back
      if (current?.locked) asked = current.species.id;
      draft.speciesId = null;
      draft.slotId = null;
    }
    const sceneryId = ctx.deps.store.get().scenery;
    const slots = ctx.deps.slots();
    const { width } = previewPixels(PICTURE);
    // another garden (its words, its places) or another pixel density: every card anew
    if (sceneryId !== cardsFor.sceneryId || slots !== cardsFor.slots || width !== cardsFor.width) {
      cardsFor = { sceneryId, slots, width };
      cards.clear();
      groups.clear();
      waiting.clear();
      clear(plants);
    }
    const offered = new Set(list.map((s) => s.species.id));
    for (const [id, c] of cards) {
      if (offered.has(id)) continue;
      cards.delete(id);
      waiting.delete(c.art);
      c.li.remove();
    }
    let added = false;
    let fresh = false;
    for (const s of list) {
      const def = s.species;
      let c = cards.get(def.id);
      if (!c) {
        c = createCard(s);
        cards.set(def.id, c);
        fresh = true;
        groupFor(s.requiredMinutes).list.append(c.li);
      }
      // drawn now only if no sprite needs painting; else a quiet plot until it lands
      const state = c.art.dataset.preview;
      if (state === undefined || (opening && state !== 'painted')) {
        const drawn = state === 'landed' || ctx.previews.paintReady(c.canvas, def.id, cardPreview(def.id));
        c.art.dataset.preview = drawn ? 'painted' : 'pending';
        if (drawn) waiting.delete(c.art);
        else {
          ctx.previews.paintPlot(c.canvas, cardPreview(def.id));
          waiting.set(c.art, { art: c.art, canvas: c.canvas, speciesId: def.id });
          added = true;
        }
      }
      const noSpot = full.has(def.id);
      const shows = `${s.locked}|${noSpot}`;
      if (shows === c.shows) continue;
      Object.assign(c, { shows, locked: s.locked, full: noSpot });
      Object.assign(c.button.dataset, { locked: String(s.locked), full: String(noSpot) });
      if (s.locked || noSpot) c.button.setAttribute('aria-disabled', 'true');
      else c.button.removeAttribute('aria-disabled');
      setText(c.desc, s.locked ? `Needs ${c.required} min or more.` : noSpot ? FULL : c.description);
    }
    // the best this session can grow first, then what needs longer, the nearest first
    const goal = draft.goalMinutes;
    const order = [...groups].sort(([a], [b]) => Number(a > goal) - Number(b > goal) || (a > goal ? a - b : b - a));
    order.forEach(([minutes, g], i) => {
      setText(g.heading, minutes > goal ? `Needs ${minutes} min or more` : `${minutes} min or more`);
      g.el.hidden = g.list.childElementCount === 0;
      if (plants.children[i] !== g.el) plants.insertBefore(g.el, plants.children[i] ?? null);
    });
    // the time is long enough now for the plant that was asked for
    if (asked && !cards.get(asked)?.locked && !cards.get(asked)?.full) {
      if (cards.has(asked)) draft.speciesId ??= asked;
      asked = null;
    }
    markChosen();
    if (fresh || opening) layShelves();
    if (added || opening) watchPreviews();
  }

  // ── the footer: the chosen plant and the next step ──
  function renderFoot(): void {
    const id = asked ?? draft.speciesId;
    const c = id ? cards.get(id) : undefined;
    const longer = !!asked && !!c?.locked;
    renderStand();
    setText(footName, c && !longer ? c.name : '');
    footName.hidden = !c || longer;
    setText(footLine, !c ? 'Choose a plant to go on' : longer ? needs(c) : asked ? FULL : c.description);
    setText(main, longer ? `Make it ${c!.required} min` : 'Choose a spot');
    if (longer || (c && !asked)) main.removeAttribute('aria-disabled');
    else main.setAttribute('aria-disabled', 'true');
  }

  function pressMain(): void {
    const c = asked ? cards.get(asked) : undefined;
    if (c?.locked) {
      const id = asked!;
      duration.set(c.required);
      setMinutes(c.required, true);
      choose(id);
    } else if (!asked && draft.speciesId && draft.planId) actions.chooseSpot();
  }

  function refill(): void {
    renderPlans();
    renderPlants();
    renderFoot();
    ctx.changed();
  }

  // ── one panel, or two pages on a phone ──
  function showPlants(): void {
    if (!panel || paged || layout.mode() !== 'phone') return;
    paged = true;
    // left as it was: the note stands here instead
    if (!length.dataset.anchor) plants.dataset.anchor = 'length';
    settleLength();
    page.append(plants);
    panel.push({
      id: PLANT_VIEW,
      title: 'Choose a plant',
      body: page,
      footer: foot,
      onBack() {
        paged = false;
        plants.dataset.anchor = 'species';
        start.append(plants);
      },
    });
  }
  function fit(): void {
    if (!panel) return;
    const phone = layout.mode() === 'phone';
    panel.setFooter(phone ? nextFoot : foot);
    if (!phone && paged) panel.pop();
    renderStand();
  }
  const offLayout = layout.onChange(fit);

  /** a finger's tap opens no keyboard by itself */
  const byTouch = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;

  return {
    def: {
      id: 'start',
      title: 'New session',
      size: 'start',
      phone: 'full',
      mount(body, p) {
        panel = p;
        body.classList.add('start-body');
        body.append(start);
        fit();
      },
      onOpen(view) {
        open = true;
        asked = null;
        task.value = draft.taskName;
        recent.open();
        duration.set(draft.goalMinutes);
        settleLength(view === PLANT_VIEW || !!draft.link);
        opening = true;
        refill();
        opening = false;
        if (view === PLANT_VIEW) showPlants();
        const chosen = view === PLANT_VIEW && draft.speciesId ? cards.get(draft.speciesId) : undefined;
        if (chosen) chosen.button.focus();
        else if (!byTouch()) task.focus({ preventScroll: true });
      },
      onClose() {
        open = false;
        actions.closed?.();
      },
    },
    refill,
    prewarm,
    previewsReady,
    dispose() {
      offLayout();
      stand.dispose();
      watcher?.disconnect();
    },
  };
}
