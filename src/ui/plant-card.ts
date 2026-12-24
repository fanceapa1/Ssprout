import { sessionTimeline, MINUTE_MS, MAX_TASK_NAME, normalizeTaskName } from '../core/session';
import { inProgressSessions, type GardenState } from '../core/state';
import { speciesNote } from '../plants/notes';
import { speciesWords, type SpeciesDef } from '../plants/types';
import { viewedState, type UIContext } from './context';
import { fragment, h, setText, show } from './dom';
import { formatDay, inSentence } from './format';
import { ICONS } from './icons';
import { durationText } from './session/timer-view';

/**
 * The plant card (SPEC §3a, ADR 0167): press a plant and the camera glides onto it while its card
 * opens beside it, on a phone as a sheet from the bottom: what it is, what it was grown for and
 * when, and its line and note. Esc, the close button or a press elsewhere closes it; the focus moves
 * into it and back. Taller than its room, it scrolls inside and takes keyboard focus for that
 * (docs/systems/camera.md › Plant card).
 */

export interface PlantStory {
  id: string;
  kind: 'finished' | 'growing';
  speciesId: string;
  name: string;
  nativeName: string | null;
  /** the native name's language (`lang`) */
  nativeLang: string;
  /** the species' poetic line */
  line: string;
  /** its place in Japanese gardens and culture */
  note: string | null;
  task: string;
  plantedAt: number;
  /** focused minutes (a seedling: so far) */
  minutes: number;
  /** finished plants: when it bloomed */
  completedAt: number | null;
  growing: { growth: number; remainingMs: number; paused: boolean; waiting: boolean } | null;
  /** the plant it took the place of (pressed), or that steps aside for this seedling */
  replaced: { name: string; task: string | null } | null;
}

/** Everything the card says about a plant (pure: state + time + species). */
export function plantStory(state: GardenState, id: string, now: number, getSpecies: (id: string) => SpeciesDef | undefined): PlantStory | null {
  const plant = state.plants.find((p) => p.id === id);
  if (plant) {
    const def = getSpecies(plant.speciesId);
    const words = def ? speciesWords(def, plant.sceneryId) : null;
    const logged = state.log?.find((e) => e.id === id && e.outcome === 'completed');
    // the flower pressed when this plant bloomed in its place (the same moment)
    const pressed = state.pressed.find((p) => p.removedAt === plant.completedAt);
    const pressedDef = pressed ? getSpecies(pressed.speciesId) : undefined;
    return {
      id,
      kind: 'finished',
      speciesId: plant.speciesId,
      name: def?.name ?? 'A plant',
      nativeName: words?.nativeName ?? null,
      nativeLang: words?.nativeLang ?? 'ja-Latn',
      line: words?.description ?? '',
      note: speciesNote(plant.speciesId, plant.sceneryId),
      task: plant.taskName?.trim() || 'Study session',
      plantedAt: plant.plantedAt,
      minutes: logged ? logged.focusedMinutes : plant.sessionMinutes,
      completedAt: plant.completedAt,
      growing: null,
      replaced: pressed ? { name: pressedDef?.name ?? 'a plant', task: pressed.taskName?.trim() || null } : null,
    };
  }
  const session = inProgressSessions(state).find((s) => s.id === id);
  if (!session || session.unplaced) return null;
  const def = getSpecies(session.speciesId);
  const words = def ? speciesWords(def, session.sceneryId) : null;
  const t = sessionTimeline(session, now);
  const displaced = session.displacedPlantId ? state.plants.find((p) => p.id === session.displacedPlantId) : undefined;
  const displacedDef = displaced ? getSpecies(displaced.speciesId) : undefined;
  return {
    id,
    kind: 'growing',
    speciesId: session.speciesId,
    name: def?.name ?? 'A plant',
    nativeName: words?.nativeName ?? null,
    nativeLang: words?.nativeLang ?? 'ja-Latn',
    line: words?.description ?? '',
    note: speciesNote(session.speciesId, session.sceneryId),
    task: session.taskName?.trim() || 'Study session',
    plantedAt: session.startedAt,
    minutes: Math.floor(t.focusDoneMs / MINUTE_MS),
    completedAt: null,
    growing: { growth: t.growth, remainingMs: t.totalRemainingMs, paused: session.pausedAt !== null, waiting: state.session?.id !== session.id },
    replaced: displaced ? { name: displacedDef?.name ?? 'a plant', task: displaced.taskName?.trim() || null } : null,
  };
}

/** The story, as the card shows it (also read by tests). */
export function storyLines(s: PlantStory): { task: string; time: string; state: [string, string]; replaced: string | null } {
  let time = durationText(s.minutes);
  let state: [string, string] = ['Planted', formatDay(s.plantedAt)];
  if (s.growing) {
    const { growth, remainingMs, paused, waiting } = s.growing;
    time = `${time} so far`;
    state = [`${Math.round(growth * 100)}% grown`, waiting ? 'Waiting' : paused ? 'Paused' : `${durationText(Math.ceil(remainingMs / MINUTE_MS))} to go`];
  }
  let replaced: string | null = null;
  if (s.replaced) {
    const what = `${inSentence(s.replaced.name)}${s.replaced.task ? ` (${s.replaced.task})` : ''}`;
    replaced = s.growing ? `It takes the place of your ${what}, which comes back if you end this session.` : `It replaced your ${what}, which was pressed and kept.`;
  }
  return { task: s.task, time, state, replaced };
}

export type CardPlacement = 'left' | 'right' | 'docked';

export interface PlantCard {
  readonly el: HTMLElement;
  /** open (or switch to) a plant's card on a side of the stage; false when the plant is unknown */
  open(id: string, placement: CardPlacement): boolean;
  close(opts?: { restoreFocus?: boolean }): void;
  isOpen(): boolean;
  current(): { id: string; kind: 'finished' | 'growing' } | null;
  /** re-read the plant (a seedling's progress) */
  refresh(): void;
  /** the stage CSS px the card covers on its side (the camera frames the plant in the rest) */
  inset(): { top?: number; right?: number; bottom?: number; left?: number };
  /** focus moved in with the card (returns to `returnTo` on close) */
  focus(returnTo?: HTMLElement | null): void;
  onClose(fn: () => void): () => void;
  dispose(): void;
}

let cardCount = 0;

export function createPlantCard(ctx: UIContext): PlantCard {
  const { store, getSpecies, clock } = ctx.deps;
  const story = (id: string) => plantStory(viewedState(ctx), id, clock.now(), getSpecies);
  const uid = `plant-card-${++cardCount}`;
  const title = h(`h2#${uid}-name.plant-story-name`);
  const native = h('p.plant-story-native');
  const line = h('p.plant-story-line');
  const note = h('p.plant-story-note');
  const taskName = h('span.plant-story-taskname');
  const time = h('span');
  const stateName = h('span');
  const stateValue = h('span');
  const rows = h('div.plant-story-rows', {}, h('p', {}, taskName, time), h('p', {}, stateName, stateValue));
  const renameBtn = h('button.btn.plant-story-rename', { type: 'button', 'aria-expanded': 'false', 'aria-controls': `${uid}-rename`, onclick: () => beginRename() }, 'Rename');
  const nameInput = h('input.field-input', { id: `${uid}-task`, type: 'text', autocomplete: 'off', maxlength: MAX_TASK_NAME, 'aria-describedby': `${uid}-hint` });
  const renameForm = h(
    'form.plant-story-edit.field',
    { id: `${uid}-rename`, hidden: true, onsubmit: (e: Event) => {
      e.preventDefault();
      if (!shown) return;
      ctx.deps.controller.rename(shown.id, normalizeTaskName(nameInput.value));
      endRename();
      render();
      ctx.announce('Renamed.');
    } },
    h('label.field-label', { for: nameInput.id }, 'Session name'),
    nameInput,
    h('span.field-hint', { id: `${uid}-hint` }, 'Up to 40 letters.'),
    h('div.plant-story-edit-actions', {}, h('button.btn', { type: 'submit' }, 'Save'), h('button.btn', { type: 'button', onclick: () => endRename() }, 'Cancel')),
  );
  /** what the owner of a visited garden shares of a plant */
  const facts = h('ul.plant-story-facts', { role: 'list' });
  const replaced = h('p.plant-story-replaced');
  const closeBtn = h('button.btn.btn-bare.btn-icon.plant-story-close', { type: 'button', 'aria-label': 'Close', onclick: () => api.close({ restoreFocus: true }) }, fragment(ICONS.close));
  const body = h('div.plant-story-body', { 'aria-labelledby': `${uid}-name` }, rows, facts, line, note, replaced, renameBtn, renameForm);
  const el = h(
    'section.ui.plant-story',
    { role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': `${uid}-name`, 'data-ui': 'plant-card', hidden: true, tabindex: '-1' },
    h('header.plant-story-head', {}, h('div.plant-story-titles', {}, title, native), closeBtn),
    body,
  );
  /** The scrolling part takes keyboard focus only while it scrolls (a region named after the plant). */
  function fit(): void {
    if (el.hidden) return;
    if (body.scrollHeight - body.clientHeight > 1) {
      body.tabIndex = 0;
      body.setAttribute('role', 'region');
    } else {
      body.removeAttribute('tabindex');
      body.removeAttribute('role');
    }
  }
  const onResize = () => fit();
  const fitSoon = () => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => fit()) : fit());
  let shown: { id: string; kind: 'finished' | 'growing' } | null = null;
  let placement: CardPlacement = 'right';
  let returnTo: HTMLElement | null = null;
  const closeListeners = new Set<() => void>();

  function beginRename(): void {
    if (!shown) return;
    const plant = story(shown.id);
    if (!plant) return;
    nameInput.value = plant.task;
    renameForm.hidden = false;
    renameBtn.hidden = true;
    renameBtn.setAttribute('aria-expanded', 'true');
    fit();
    nameInput.focus({ preventScroll: true });
    nameInput.select();
    renameForm.scrollIntoView({ block: 'nearest' });
    ctx.changed();
  }

  function endRename(restoreFocus = true): void {
    renameForm.hidden = true;
    renameBtn.hidden = false;
    renameBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) renameBtn.focus({ preventScroll: true });
    fit();
    ctx.changed();
  }

  function render(): boolean {
    if (!shown) return false;
    const plant = story(shown.id);
    if (!plant) return false;
    const guest = ctx.guest;
    shown.kind = plant.kind;
    el.dataset.kind = plant.kind;
    el.dataset.plantId = plant.id;
    el.dataset.speciesId = plant.speciesId;
    setText(title, plant.name);
    setText(native, plant.nativeName ?? '');
    native.lang = plant.nativeLang;
    native.hidden = !plant.nativeName;
    setText(line, plant.line);
    line.hidden = !plant.line;
    setText(note, plant.note ?? '');
    note.hidden = !plant.note;
    // a friend's plant says nothing of the study behind it (ADR 0419)
    const lines = storyLines(plant);
    show(rows, !guest);
    show(facts, !!guest);
    show(renameBtn, !guest && renameForm.hidden === true);
    setText(taskName, lines.task);
    setText(time, lines.time);
    setText(stateName, lines.state[0]);
    setText(stateValue, lines.state[1]);
    facts.replaceChildren(...(guest?.facts(plant) ?? []).map((f) => h('li', {}, f)));
    setText(replaced, lines.replaced ?? '');
    show(replaced, !guest && lines.replaced !== null);
    fit();
    return true;
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && shown && !e.defaultPrevented) {
      e.preventDefault();
      if (!renameForm.hidden) {
        e.stopPropagation();
        endRename();
        return;
      }
      api.close({ restoreFocus: true });
    }
  };

  const offTick = ctx.deps.controller.onTick(() => {
    if (shown?.kind === 'growing') render();
  });
  const offStore = store.subscribe(() => {
    if (!shown) return;
    queueMicrotask(() => {
      if (shown && !render()) api.close();
    });
  });

  const api: PlantCard = {
    el,
    open(id, where) {
      const fresh = el.hidden || shown?.id !== id;
      if (fresh) endRename(false);
      shown = { id, kind: 'finished' };
      if (!render()) {
        shown = null;
        return false;
      }
      placement = where;
      el.dataset.placement = where;
      el.hidden = false;
      if (fresh) body.scrollTop = 0;
      fit();
      fitSoon();
      ctx.deps.root.classList.add('has-plant-story');
      window.addEventListener('keydown', onKey);
      window.addEventListener('resize', onResize);
      ctx.changed();
      return true;
    },
    close(opts = {}) {
      if (!shown) return;
      const hadFocus = el.contains(document.activeElement);
      shown = null;
      endRename(false);
      el.hidden = true;
      ctx.deps.root.classList.remove('has-plant-story');
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      if (opts.restoreFocus !== false && hadFocus && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      returnTo = null;
      for (const fn of [...closeListeners]) fn();
      ctx.changed();
    },
    isOpen: () => shown !== null,
    current: () => (shown ? { ...shown } : null),
    refresh() {
      if (shown && !render()) api.close();
    },
    inset() {
      if (!shown) return {};
      const r = el.getBoundingClientRect();
      const stage = el.offsetParent?.getBoundingClientRect();
      if (!stage || r.width === 0) return {};
      if (placement === 'docked') return { bottom: stage.bottom - r.top + 8 };
      if (placement === 'right') return { right: stage.right - r.left + 12 };
      return { left: r.right - stage.left + 12 };
    },
    focus(to) {
      returnTo = to ?? (document.activeElement as HTMLElement | null);
      closeBtn.focus({ preventScroll: true });
    },
    onClose(fn) {
      closeListeners.add(fn);
      return () => {
        closeListeners.delete(fn);
      };
    },
    dispose() {
      offTick();
      offStore();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      closeListeners.clear();
    },
  };
  return api;
}
