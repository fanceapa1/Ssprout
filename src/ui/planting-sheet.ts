import type { StartPrefill } from '../core/schedule';
import type { SpeciesData } from '../plants/species-data';
import { speciesWords } from '../plants/types';
import type { UIContext } from './context';
import { clear, h, setText } from './dom';
import { createDurationControl } from './duration';
import { placesPhrase, TIER_WORDS } from './format';
import { createPlanLineSvg, planSummary, renderPlanLine } from './plan-line';
import { previewPixels } from './previews';
import { createSheet, type Sheet } from './sheet';
import type { PlantingDraft } from './types';

/**
 * The planting sheet (SPEC §2 "Planting a session"): one calm scrolling <dialog> — name the task,
 * choose the total time, a recommended study plan and the plant — then "Choose a spot" hands
 * over to placement mode. Selections live in the shared draft so Back keeps them.
 */
export interface PlantingSheet extends Sheet {
  /** re-read plans/species (e.g. after the garden changed) */
  refill(): void;
  /**
   * Paint every species preview ahead in the plant view's worker, at idle priority (ADR 0222):
   * after the garden's first paint and when a Start control is pointed at or focused.
   */
  prewarm(): void;
  /** Resolves once every card on the sheet shows its preview (tests, shots). */
  previewsReady(): Promise<void>;
}

export interface PlantingActions {
  chooseSpot(): void;
}

export const TASK_MAX = 40;

/**
 * Prefill the shared draft from a scheduled session (the waiting card's one-tap Start, ADR 0173):
 * the name always; the total only when the schedule has one (else the remembered total stays);
 * the plan only when given and offered for that total (else the sheet's usual first plan). Plant
 * and spot are chosen now. `link` ties the session that begins to its occurrence.
 */
export function applyPrefill(draft: PlantingDraft, p: StartPrefill, plansFor: (minutes: number) => readonly { id: string }[]): void {
  draft.taskName = p.taskName.slice(0, TASK_MAX);
  if (p.goalMinutes !== null) draft.goalMinutes = p.goalMinutes;
  const offered = plansFor(draft.goalMinutes);
  if (p.planId !== null && offered.some((x) => x.id === p.planId)) draft.planId = p.planId;
  else if (p.goalMinutes !== null || !offered.some((x) => x.id === draft.planId)) draft.planId = null;
  draft.speciesId = null;
  draft.slotId = null;
  draft.link = p.link;
}

/** A normal start after a prefilled one: drop the link and the scheduled name. */
export function clearPrefill(draft: PlantingDraft): void {
  if (!draft.link) return;
  draft.link = null;
  draft.taskName = '';
}
const PREVIEW = { w: 96, h: 92 };
/** the preview options of a species card: its pixel size (DPR included) keys the prewarm */
const previewOptions = (id: string) => ({ ...PREVIEW, dpr: Math.min(2, window.devicePixelRatio || 1), seed: `preview:${id}` });

/** A card whose preview is on its way: the paper-toned plot shows until it lands. */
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
  habitat: HTMLElement;
  description: string;
  /** cannot be chosen: locked, or every spot taken */
  off: boolean;
  /** what the card shows, to skip one that did not change */
  shows: string;
}
const TASK_SUGGESTIONS = ['Biology, chapter 4', 'Essay draft', 'Japanese vocabulary', 'Problem set 3', 'Reading for seminar'];

export function createPlantingSheet(ctx: UIContext, draft: PlantingDraft, actions: PlantingActions): PlantingSheet {
  const { controller } = ctx.deps;
  const sheet = createSheet(ctx, {
    name: 'planting',
    title: 'Plant a session',
    subtitle: h('p.sheet-sub', {}, 'Name what you’ll study, give it time, and choose what will grow while you do.'),
    className: 'planting',
    onOpen: () => {
      task.value = draft.taskName;
      duration.set(draft.goalMinutes);
      opening = true;
      refill();
      opening = false;
    },
  });

  // ── task ──
  const suggestion = TASK_SUGGESTIONS[Math.abs(Math.floor(ctx.deps.clock.now() / 86_400_000)) % TASK_SUGGESTIONS.length]!;
  const task = h('input.task-input', {
    type: 'text',
    id: 'task-name',
    maxLength: TASK_MAX,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: suggestion,
    'data-anchor': 'task',
  });
  task.addEventListener('input', () => {
    draft.taskName = task.value.slice(0, TASK_MAX);
    // named it: the task tip has done its job, the next one (time) may speak
    if (draft.taskName.trim()) controller.retireTip('task');
    renderSummary();
  });
  task.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      duration.el.querySelector<HTMLInputElement>('input')?.focus();
    }
  });

  // ── time ──
  const duration = createDurationControl(draft.goalMinutes, (m, committed) => {
    draft.goalMinutes = m;
    refill();
    if (committed) {
      controller.updateSettings({ lastGoalMinutes: m });
      controller.retireTip('duration');
    }
  });

  // ── plan ──
  const plans = h('div.plans', { role: 'radiogroup', 'aria-labelledby': 'plan-heading', 'data-anchor': 'plan' });

  // ── plant ──
  const plants = h('ul.plants', { role: 'list', 'data-anchor': 'species' });
  const plantNote = h('p.step-note');

  // ── footer ──
  const summary = h('p.choice-summary', { 'aria-live': 'polite' });
  const spotBtn = h('button.seal.choose-spot', { type: 'button', disabled: true, onclick: () => actions.chooseSpot() }, 'Choose a spot');

  sheet.body.append(
    h(
      'section.step.step-task',
      {},
      h('label.step-title', { for: 'task-name' }, h('span.step-no', { 'aria-hidden': 'true' }, '一'), 'What are you studying?'),
      task,
    ),
    h('section.step.step-time', {}, h('h3.step-title', {}, h('span.step-no', { 'aria-hidden': 'true' }, '二'), 'How long'), duration.el),
    h('section.step.step-plan', {}, h('h3#plan-heading.step-title', {}, h('span.step-no', { 'aria-hidden': 'true' }, '三'), 'A plan for the time'), plans),
    h('section.step.step-plant', {}, h('h3.step-title', {}, h('span.step-no', { 'aria-hidden': 'true' }, '四'), 'What will grow'), plantNote, plants),
    h('div.sheet-foot.planting-foot', {}, summary, spotBtn),
  );

  let plansShown = '';
  function renderPlans(): void {
    const list = controller.recommendPlans(draft.goalMinutes);
    if (!list.some((p) => p.id === draft.planId)) draft.planId = list[0]?.id ?? null;
    const shows = JSON.stringify([draft.planId, list.map((p) => [p.id, p.name, p.blocks])]);
    if (shows === plansShown) return;
    plansShown = shows;
    clear(plans);
    for (const p of list) {
      const svg = createPlanLineSvg();
      renderPlanLine(svg, p.blocks, 220);
      const checked = p.id === draft.planId;
      const b = h(
        'button.plan-card',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(checked),
          tabindex: checked ? 0 : -1,
          'data-plan-id': p.id,
          onclick: () => selectPlan(p.id),
        },
        h('span.plan-name', {}, p.name),
        svg,
        h('span.plan-summary', {}, planSummary(p.blocks)),
      );
      plans.appendChild(b);
    }
  }
  // arrow keys move within the radio group
  plans.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    const cards = [...plans.querySelectorAll<HTMLButtonElement>('.plan-card')];
    const i = cards.findIndex((c) => c.dataset.planId === draft.planId);
    const next = cards[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : cards.length - 1)) % cards.length];
    if (next) {
      e.preventDefault();
      selectPlan(next.dataset.planId!);
      next.focus({ preventScroll: true });
    }
  });

  function selectPlan(id: string): void {
    draft.planId = id;
    plansShown = '';
    controller.retireTip('plan');
    for (const c of plans.querySelectorAll<HTMLElement>('.plan-card')) {
      const on = c.dataset.planId === id;
      c.setAttribute('aria-checked', String(on));
      c.tabIndex = on ? 0 : -1;
    }
    renderSummary();
  }

  // ── previews (ADR 0222): never painted in the click; each card fills in as its sprite lands ──
  const waiting = new Map<HTMLElement, WaitingPreview>();
  let watcher: IntersectionObserver | null = null;
  let generation = 0;

  /** the selectable species in card order: earned tier first, then lower tiers, then locked */
  function orderedSpecies(list = controller.selectableSpecies(draft.goalMinutes)) {
    return [...list].sort((a, b) => Number(a.locked) - Number(b.locked) || Number(b.earned) - Number(a.earned) || b.species.tier - a.species.tier);
  }

  function land(w: WaitingPreview): void {
    if (waiting.get(w.art) !== w) return;
    waiting.delete(w.art);
    const drawn = ctx.previews.paintReady(w.canvas, w.speciesId, previewOptions(w.speciesId));
    // `landed` fades the plant in over its plot (ui.css); a card with nothing to draw keeps the plot
    w.art.dataset.preview = drawn ? 'landed' : 'none';
  }

  /** bring a card's preview to the front of the worker's queue and fill the card when it lands */
  function hurry(w: WaitingPreview): Promise<void> {
    w.hurried ??= ctx.previews
      .whenReady(w.speciesId, previewOptions(w.speciesId))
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
        if (gen !== generation || !sheet.isOpen()) return;
        for (const w of waiting.values()) void hurry(w);
      });
    });
    for (const art of waiting.keys()) observer.observe(art);
    watcher = observer;
  }

  function prewarm(): void {
    // the cards too, so the click that opens the sheet only shows them (ADR 0428)
    if (cards.size === 0 && !sheet.isOpen()) renderPlants();
    for (const s of orderedSpecies()) void ctx.previews.prewarm(s.species.id, previewOptions(s.species.id));
  }

  async function previewsReady(): Promise<void> {
    while (waiting.size > 0) await Promise.all([...waiting.values()].map(hurry));
  }

  const cards = new Map<string, Card>();
  let cardsFor: { sceneryId: string | null; slots: unknown; width: number } = { sceneryId: null, slots: null, width: 0 };
  /** the sheet is being opened: previews that landed meanwhile are drawn, waiting ones watched */
  let opening = false;

  function createCard(def: SpeciesData, words: ReturnType<typeof speciesWords>, slots: ReturnType<UIContext['deps']['slots']>, width: number, height: number): Card {
    // sized once here: a canvas resized later is cleared and laid out again
    const canvas = h('canvas.plant-preview', { 'aria-hidden': 'true', width, height });
    canvas.style.width = `${PREVIEW.w}px`;
    canvas.style.height = `${PREVIEW.h}px`;
    const art = h('span.plant-art', {}, canvas);
    const desc = h('span.plant-desc', { id: `plant-desc-${def.id}` });
    const habitat = h('span.plant-habitat', {}, placesPhrase(def, slots, ctx.deps.habitatWords?.()));
    const button = h(
      'button.plant-card',
      { type: 'button', 'data-species-id': def.id, 'data-tier': def.tier, 'aria-pressed': 'false', 'aria-describedby': desc.id, onclick: () => choose(def.id) },
      art,
      h('span.plant-name', {}, def.name),
      words.nativeName ? h('span.plant-native', { lang: words.nativeLang }, words.nativeName) : null,
      desc,
    );
    return { li: h('li', {}, button), button, art, canvas, desc, habitat, description: words.description, off: false, shows: '' };
  }

  function choose(id: string): void {
    if (cards.get(id)?.off) return;
    if (draft.speciesId !== id) draft.slotId = null;
    draft.speciesId = id;
    markChosen();
    renderSummary();
  }

  function markChosen(): void {
    for (const [id, c] of cards) {
      const on = String(draft.speciesId === id);
      if (c.button.getAttribute('aria-pressed') !== on) c.button.setAttribute('aria-pressed', on);
    }
  }

  function renderPlants(): void {
    const list = controller.selectableSpecies(draft.goalMinutes);
    // a species whose every spot holds another session's seedling would lead to a placement
    // with nowhere to plant: show it, say why, and keep it out of reach (ADR 0205)
    const full = new Set(list.filter((s) => !s.locked && controller.placementOptions(s.species.id).length === 0).map((s) => s.species.id));
    const current = list.find((s) => s.species.id === draft.speciesId);
    if (!current || current.locked || full.has(current.species.id)) {
      if (draft.speciesId) draft.slotId = null;
      draft.speciesId = null;
    }
    const ordered = orderedSpecies(list);
    // the habitat line names only places this garden has, where the species' sites allow (ADRs 0383, 0386)
    const slots = ctx.deps.slots();
    const sceneryId = ctx.deps.store.get().scenery;
    const { width, height } = previewPixels(previewOptions(''));
    // another garden (its words, its places) or another pixel density: every card anew
    if (sceneryId !== cardsFor.sceneryId || slots !== cardsFor.slots || width !== cardsFor.width) {
      cardsFor = { sceneryId, slots, width };
      cards.clear();
      waiting.clear();
      clear(plants);
    }
    const offered = new Set(ordered.map((s) => s.species.id));
    for (const [id, c] of cards) {
      if (offered.has(id)) continue;
      cards.delete(id);
      waiting.delete(c.art);
      c.li.remove();
    }
    let added = false;
    ordered.forEach((s, i) => {
      const def = s.species;
      let c = cards.get(def.id);
      if (!c) {
        c = createCard(def, speciesWords(def, sceneryId), slots, width, height);
        cards.set(def.id, c);
      }
      if (plants.children[i] !== c.li) plants.insertBefore(c.li, plants.children[i] ?? null);
      // drawn now only if no sprite needs painting; else a quiet plot until it lands
      const state = c.art.dataset.preview;
      if (state === undefined || (opening && state !== 'painted')) {
        const drawn = state === 'landed' || ctx.previews.paintReady(c.canvas, def.id, previewOptions(def.id));
        c.art.dataset.preview = drawn ? 'painted' : 'pending';
        if (drawn) waiting.delete(c.art);
        else {
          ctx.previews.paintPlot(c.canvas, previewOptions(def.id));
          waiting.set(c.art, { art: c.art, canvas: c.canvas, speciesId: def.id });
          added = true;
        }
      }
      const noSpot = full.has(def.id);
      const shows = `${s.locked}|${s.earned}|${noSpot}`;
      if (shows !== c.shows) {
        c.shows = shows;
        c.off = s.locked || noSpot;
        Object.assign(c.button.dataset, { locked: String(s.locked), earned: String(s.earned), full: String(noSpot) });
        if (c.off) c.button.setAttribute('aria-disabled', 'true');
        else c.button.removeAttribute('aria-disabled');
        setText(c.desc, s.locked ? `Needs ${s.requiredMinutes} min+` : noSpot ? 'Its spots all hold growing seedlings just now' : c.description);
        if (s.locked) c.habitat.remove();
        else c.button.append(c.habitat);
      }
    });
    markChosen();
    const tierWord = TIER_WORDS[ordered.find((s) => s.earned)?.species.tier ?? 1];
    setText(plantNote, `${draft.goalMinutes} minutes can grow up to a ${tierWord}.`);
    if (added || opening) watchPreviews();
  }

  function renderSummary(): void {
    const plan = controller.recommendPlans(draft.goalMinutes).find((p) => p.id === draft.planId);
    const def = draft.speciesId ? ctx.deps.getSpecies(draft.speciesId) : undefined;
    const name = draft.taskName.trim() || 'Study session';
    setText(summary, def ? `${def.name} for “${name}” · ${draft.goalMinutes} min${plan ? ` · ${plan.name}` : ''}` : 'Choose a plant to continue.');
    spotBtn.disabled = !def || !plan;
  }

  function refill(): void {
    renderPlans();
    renderPlants();
    renderSummary();
    ctx.changed();
  }

  return { ...sheet, refill, prewarm, previewsReady };
}
