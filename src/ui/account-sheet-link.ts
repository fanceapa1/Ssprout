import type { UIContext } from './context';
import type { Sheet } from './sheet';

/**
 * Where the lazy account sheet meets the UI that was built before it loaded (ADR 0412). The
 * Garden data sheet and the Garden tools entry offer themselves here, only in a build with an API
 * URL (their calls sit behind `import.meta.env.VITE_API_URL`, so the default build drops this file).
 */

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
const waiting = new Set<(data: GardenDataHost, entry: DataEntryHost) => void>();

function flush(): void {
  if (!data || !entry) return;
  for (const fn of [...waiting]) {
    waiting.delete(fn);
    fn(data, entry);
  }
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
export function whenHosts(fn: (data: GardenDataHost, entry: DataEntryHost) => void): () => void {
  waiting.add(fn);
  flush();
  return () => void waiting.delete(fn);
}
