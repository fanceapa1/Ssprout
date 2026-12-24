import type { GardenState } from '../core/state';
import type { PlantStory } from './plant-card';
import type { PreviewCache } from './previews';
import type { Layout } from './shell/layout';
import type { PanelHost } from './shell/panels';
import type { UIDeps, UIMode } from './types';

/** A friend's garden on the stage (ADR 0419): what the stage's parts read and say meanwhile. */
export interface GuestGarden {
  state(): GardenState;
  /** what the plant card says of a plant, below its note */
  facts(plant: PlantStory): string[];
  /** your garden is back at once; resolves when it is painted */
  goHome(): Promise<void>;
}

/** The garden the stage shows: a friend's during a visit, else your own. */
export const viewedState = (ctx: UIContext): GardenState => ctx.guest?.state() ?? ctx.deps.store.get();

/**
 * State shared by the UI components (internal to src/ui). Components never talk to each other
 * directly: they change the mode or call `changed()`, and the composition in index.ts reacts.
 */
export interface UIContext {
  readonly deps: UIDeps;
  readonly previews: PreviewCache;
  /** the layout mode: the one switch for CSS and JS */
  readonly layout: Layout;
  readonly panels: PanelHost;
  /** polite screen-reader announcement (the shared live region) */
  announce(text: string): void;
  mode(): UIMode;
  setMode(mode: UIMode): void;
  /** something visible changed (tips re-layout, dev snapshot) */
  changed(): void;
  /** a UI delay in ms, scaled by `timeScale` (dev/tests) */
  delay(ms: number): number;
  /** open a modal <dialog> (the account's), closing any other dialog first, never a panel */
  openDialog(dialog: HTMLDialogElement, opener?: HTMLElement | null): void;
  closeDialog(dialog: HTMLDialogElement): void;
  /** names of open dialogs (data-dialog attribute) */
  openDialogs(): string[];
  /** set during a visit, by the visit UI only */
  readonly guest: GuestGarden | null;
  /** a visit begins, turns to another garden, or ends (null); an open plant card closes */
  setGuest(guest: GuestGarden | null): void;
}
