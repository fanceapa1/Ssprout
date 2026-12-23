import { exportFileName, exportState, importState, type PersistError } from '../core/persistence';
import type { GardenState } from '../core/state';
import type { TipContext } from '../core/tips';
import type { UIContext } from './context';
import type { Dock } from './dock';
import { h, setText } from './dom';
import { spokenMinutes } from './format';
import { createSheet, type Sheet } from './sheet';

/**
 * Garden data: export the garden as `study-sprout-garden-YYYY-MM-DD.json`, import one back
 * (validated by core persistence; errors shown inline; the replacement is confirmed first).
 */

export function importErrorText(e: PersistError): string {
  switch (e.code) {
    case 'invalid-json':
      return 'That file could not be read as a garden — it isn’t valid JSON.';
    case 'not-a-garden':
      return 'That file doesn’t look like a Study Sprout garden.';
    case 'unsupported-version':
      return 'That garden was kept by a newer version of Study Sprout than this one.';
    case 'migration-failed':
      return 'That garden is from an older version and could not be brought up to date.';
    case 'invalid-state':
      return `That garden file is damaged${e.path ? ` (at ${e.path})` : ''}, so nothing was changed.`;
    default:
      return 'That file could not be imported.';
  }
}

export function summaryText(s: GardenState): string {
  const plants = s.plants.length;
  const parts = [
    plants === 0 ? 'no plants yet' : plants === 1 ? 'one plant growing' : `${plants} plants growing`,
    s.pressed.length === 1 ? 'one pressed flower' : `${s.pressed.length} pressed flowers`,
    `${spokenMinutes(s.stats.totalMinutes)} studied over ${s.stats.completed} session${s.stats.completed === 1 ? '' : 's'}`,
  ];
  return parts.join(' · ');
}

interface DataRows {
  nodes: HTMLElement[];
  /** clears messages and a waiting import */
  reset(): void;
}

/** The export and import rows; `changed` runs after an import was applied. */
function createDataRows(ctx: UIContext, changed: () => void): DataRows {
  const { store, clock } = ctx.deps;
  const exportBtn = h('button.quiet.ink.export', { type: 'button', onclick: () => doExport() }, 'Export garden');
  const file = h('input.visually-hidden.import-file', { type: 'file', accept: '.json,application/json', tabindex: -1, 'aria-hidden': 'true' });
  const importBtn = h('button.quiet.ink.import', { type: 'button', onclick: () => file.click() }, 'Import a garden…');
  const error = h('p.data-error', { role: 'alert' });
  const status = h('p.data-status', { role: 'status' });
  const confirmText = h('p.confirm-text');
  const keepBtn = h('button.quiet.keep-mine', { type: 'button', onclick: () => reset() }, 'Keep mine');
  const replaceBtn = h('button.seal.replace', { type: 'button', onclick: () => applyPending() }, 'Replace');
  const confirm = h('div.confirm.import-confirm', { role: 'group', hidden: true }, confirmText, h('div.actions', {}, keepBtn, replaceBtn));
  let pending: GardenState | null = null;

  function reset(): void {
    pending = null;
    confirm.hidden = true;
    setText(error, '');
    setText(status, '');
    file.value = '';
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
    const n = r.state.plants.length;
    const unknown = r.warnings.unknownSpecies.length;
    setText(
      confirmText,
      `Replace your garden with this one — ${n === 1 ? 'one plant' : `${n} plants`}, ${r.state.pressed.length} pressed?` +
        (unknown ? ` (${unknown} kind${unknown === 1 ? '' : 's'} of plant this version doesn’t know yet will be kept.)` : ''),
    );
    confirm.hidden = false;
    keepBtn.focus({ preventScroll: true });
  });

  function applyPending(): void {
    if (!pending) return;
    store.dispatch({ type: 'state/replace', state: pending });
    pending = null;
    confirm.hidden = true;
    setText(status, 'Your garden has been restored.');
    ctx.announce('Garden restored.');
    importBtn.focus({ preventScroll: true });
    changed();
  }

  return {
    nodes: [
      h('section.data-row', {}, h('p', {}, 'Keep a copy of your garden as a small file — to move it to another browser, or just to be safe.'), exportBtn),
      h('section.data-row', {}, h('p', {}, 'Restore a garden from a file. It takes the place of the one growing here.'), importBtn, file),
      error,
      confirm,
      status,
    ],
    reset,
  };
}

export function createGardenData(ctx: UIContext): Sheet {
  const { store } = ctx.deps;
  const summary = h('p.sheet-sub.data-summary');
  const summarise = (): void => setText(summary, summaryText(store.get()));
  const imported = (): void => {
    summarise();
    if (import.meta.env.VITE_API_URL) for (const fn of [...importers]) fn();
  };
  const reset = (): void => {
    rows.reset();
    summarise();
  };
  const rows = createDataRows(ctx, imported);
  const sheet = createSheet(ctx, { name: 'data', title: 'Garden data', subtitle: summary, onOpen: reset });
  sheet.body.append(...rows.nodes);

  // with accounts on, the account sheet grows inside this one (ADR 0412); gone from the default build
  if (import.meta.env.VITE_API_URL) {
    offerGardenData({ ctx, sheet, summary, reset });
    dataRowsCopy = () => h('div.data-rows', {}, ...createDataRows(ctx, imported).nodes);
  }

  return sheet;
}

// ── with accounts on: where the lazy account sheet meets this sheet and the tools entry (ADR 0412) ──
// Called only behind a literal `import.meta.env.VITE_API_URL` test, so the default build drops it.

export interface GardenDataHost {
  ctx: UIContext;
  /** the Garden data sheet: the account sheet grows inside it, so focus handling stays the UI's */
  sheet: Sheet;
  /** the sheet's subtitle (the garden summary) */
  summary: HTMLElement;
  /** clears the export and import rows' messages and refreshes the summary */
  reset(): void;
}

export interface DataEntry {
  name: string;
  note(): string;
  run(opener: HTMLButtonElement): void;
}

export interface DataEntryHost {
  /** replaces the Garden tools entry for garden data; null puts the original back */
  set(entry: DataEntry | null): void;
  render(): void;
}

let data: GardenDataHost | null = null;
let entry: DataEntryHost | null = null;
let waiting: Array<(data: GardenDataHost, entry: DataEntryHost) => void> = [];

function flush(): void {
  if (!data || !entry) return;
  const ready = waiting;
  waiting = [];
  for (const fn of ready) fn(data, entry);
}

export function offerGardenData(host: GardenDataHost): void {
  data = host;
  flush();
}

export function offerDataEntry(host: DataEntryHost): void {
  entry = host;
  flush();
}

/** Calls `fn` once both are offered (now, if they already are). */
export function whenHosts(fn: (data: GardenDataHost, entry: DataEntryHost) => void): void {
  waiting.push(fn);
  flush();
}

// ── the host seam of the account UI (docs/research/accounts-ux.md §10, ADR 0425) ──────────────────

export interface AccountHost {
  ctx: UIContext;
  root: HTMLElement;
  stageLayer: HTMLElement;
  dock: Dock;
  /** appends it and gives it the close, focus and page-lock handling (ADR 0412's trap) */
  addDialog(el: HTMLDialogElement): void;
  /** the Garden data dialog's body: the backup row goes at its end */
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
