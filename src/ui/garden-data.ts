import { APP_NAME } from '../core/app-name';
import { exportFileName, exportState, importState, type PersistError } from '../core/persistence';
import type { GardenState } from '../core/state';
import type { TipContext } from '../core/tips';
import type { UIContext } from './context';
import { h, setText } from './dom';
import { plantCount } from './session/timer-view';
import type { PanelHost } from './shell/panels';

/** What is lost and what comes instead, before an import replaces the garden. */
export function confirmLine(here: GardenState, file: GardenState, unknown: number): string {
  const count = (s: GardenState, none: string) => (s.plants.length > 0 ? plantCount(s.plants.length) : none);
  const n = file.pressed.length;
  const brings = `The file has ${count(file, 'no plants')}${n > 0 ? ` and ${n} pressed flower${n === 1 ? '' : 's'}` : ''}.`;
  const kept = unknown > 0 ? ` ${unknown} kind${unknown === 1 ? '' : 's'} of plant this version doesn’t know yet will be kept.` : '';
  return `Replace this garden? It has ${count(here, 'no plants yet')}. ${brings}${kept}`;
}

/**
 * Garden data: export the garden as `study-sprout-garden-YYYY-MM-DD.json`, import one back
 * (validated by core persistence; errors shown inline; the replacement is confirmed first).
 */

export function importErrorText(e: PersistError): string {
  switch (e.code) {
    case 'invalid-json':
      return 'That file could not be read as a garden — it isn’t valid JSON.';
    case 'not-a-garden':
      return `That file doesn’t look like a ${APP_NAME} garden.`;
    case 'unsupported-version':
      return `That garden was kept by a newer version of ${APP_NAME} than this one.`;
    case 'migration-failed':
      return 'That garden is from an older version and could not be brought up to date.';
    case 'invalid-state':
      return `That garden file is damaged${e.path ? ` (at ${e.path})` : ''}, so nothing was changed.`;
    default:
      return 'That file could not be imported.';
  }
}

interface DataRows {
  nodes: HTMLElement[];
  /** clears messages and a waiting import */
  reset(): void;
}

/** The two rows of Garden data; `changed` runs after an import was applied. */
function createDataRows(ctx: UIContext, changed: () => void): DataRows {
  const { store, clock } = ctx.deps;
  const exportBtn = h('button.btn.export', { type: 'button', onclick: () => doExport() }, 'Save a copy');
  const file = h('input.visually-hidden.import-file', { type: 'file', accept: '.json,application/json', tabindex: -1, 'aria-hidden': 'true' });
  const importBtn = h('button.btn.import', { type: 'button', onclick: () => file.click() }, 'Bring one back');
  const error = h('p.data-error', { role: 'alert' });
  const status = h('p.data-status', { role: 'status' });
  const confirmText = h('p.confirm-text');
  const replaceBtn = h('button.btn.btn-main.replace', { type: 'button', onclick: () => applyPending() }, 'Replace');
  const keepBtn = h('button.btn.keep-mine', { type: 'button', onclick: () => cancel() }, 'Cancel');
  const confirm = h('div.import-confirm', { role: 'group', 'aria-label': 'Replace this garden?', hidden: true }, confirmText, h('div.actions', {}, replaceBtn, keepBtn));
  let pending: GardenState | null = null;

  function reset(): void {
    pending = null;
    confirm.hidden = true;
    setText(error, '');
    setText(status, '');
    file.value = '';
  }

  function cancel(): void {
    reset();
    importBtn.focus({ preventScroll: true });
  }

  function doExport(): void {
    const now = clock.now();
    const blob = new Blob([exportState(store.get(), now)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: exportFileName(now) });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setText(status, `Saved as ${exportFileName(now)}.`);
  }

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    setText(error, '');
    setText(status, '');
    const r = importState(await f.text(), { isKnownSpecies: ctx.deps.isKnownSpecies, now: clock.now() });
    file.value = '';
    if (!r.ok) {
      pending = null;
      confirm.hidden = true;
      setText(error, importErrorText(r.error));
      return;
    }
    pending = r.state;
    setText(confirmText, confirmLine(store.get(), r.state, r.warnings.unknownSpecies.length));
    confirm.hidden = false;
    keepBtn.focus({ preventScroll: true });
  });

  function applyPending(): void {
    if (!pending) return;
    store.dispatch({ type: 'state/replace', state: pending });
    pending = null;
    confirm.hidden = true;
    setText(status, 'Your garden is back.');
    ctx.announce('Your garden is back.');
    importBtn.focus({ preventScroll: true });
    changed();
  }

  return {
    nodes: [
      h('section.data-row', {}, exportBtn, h('p', {}, 'A file you can keep or move to another browser.')),
      h('section.data-row', {}, importBtn, h('p', {}, 'It replaces the garden here.'), file),
      error,
      confirm,
      status,
    ],
    reset,
  };
}

export interface GardenDataView {
  /** the rows; the account's backup row goes at its end (`AccountHost.dataBody`) */
  readonly el: HTMLElement;
  /** clears messages and a waiting import: on every opening */
  reset(): void;
}

/** More › Garden data. */
export function createGardenDataView(ctx: UIContext): GardenDataView {
  const imported = (): void => {
    if (import.meta.env.VITE_API_URL) for (const fn of [...importers]) fn();
  };
  const rows = createDataRows(ctx, imported);
  // for the account's Settings (ADR 0425); gone from the default build
  if (import.meta.env.VITE_API_URL) dataRowsCopy = () => h('div.data-rows.ui', {}, ...createDataRows(ctx, imported).nodes);
  // after the move (docs/systems/move.md): the old address hands its garden over when asked
  const old = __TAKES_GARDENS__ && __MOVED__ ? h('section.data-row', { 'data-part': 'old-address' }, h('a.btn', { href: `${__OLD_URL__}#again` }, 'Bring it from the old address'), h('p', {}, 'If you studied there before, in this browser.')) : null;
  return { el: h('div.data-view.ui', {}, ...rows.nodes, old), reset: () => rows.reset() };
}

// ── the host seam of the account UI (docs/research/accounts-ux.md §10, ADR 0425) ──────────────────

export interface AccountHost {
  ctx: UIContext;
  root: HTMLElement;
  panels: PanelHost;
  /** the end of the top row: where the account button goes */
  topEnd: HTMLElement;
  /** appends it and gives it the close and focus handling (ADR 0412's trap) */
  addDialog(el: HTMLDialogElement): void;
  /** the Garden data page's body: the backup row goes at its end */
  dataBody: HTMLElement;
  /** a second copy of the export and import rows, for Settings */
  dataRows(): HTMLElement;
  /** after a person's import was applied; returns the unsubscribe */
  onImport(fn: () => void): () => void;
}

const importers = new Set<() => void>();
let dataRowsCopy: (() => HTMLElement) | null = null;
let accountHost: AccountHost | null = null;
const hostWaiting: Array<(host: AccountHost) => void> = [];

/** Called by `ui/index.ts` behind a literal `VITE_API_URL` test. */
export function offerAccountHost(parts: Omit<AccountHost, 'dataRows' | 'onImport'>): void {
  accountHost = {
    ...parts,
    dataRows: () => dataRowsCopy!(),
    onImport: (fn) => (importers.add(fn), () => void importers.delete(fn)),
  };
  for (const fn of hostWaiting.splice(0)) fn(accountHost);
}

/** Resolves once the UI has offered its host (at once if it has). */
export const whenAccountHost = (): Promise<AccountHost> => new Promise((resolve) => (accountHost ? resolve(accountHost) : hostWaiting.push(resolve)));

let tipFacts: (() => TipContext) | null = null;

/** The account layer's facts for its tips (the naming tip, ADR 0414); none without it. */
export function offerTipFacts(fn: () => TipContext): void {
  tipFacts = fn;
}

export const accountTipFacts = (): TipContext => tipFacts?.() ?? {};