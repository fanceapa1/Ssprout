/**
 * Keeps the screen on while a session runs on a visible page (docs/systems/ui.md › The screen stays
 * on, ADR 0455). The choice belongs to this device, so it lives beside the garden, not in it.
 */
export interface KeepAwake {
  /** the browser has the Screen Wake Lock API */
  readonly supported: boolean;
  /** the person's choice; on until they turn it off */
  on(): boolean;
  set(on: boolean): void;
  /** take or give back the lock, as things are now; cheap enough for every tick */
  sync(): void;
  dispose(): void;
}

interface Sentinel {
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}
export interface WakeLockSource {
  request(type: 'screen'): Promise<Sentinel>;
}

export interface KeepAwakeDeps {
  /** a session is running: focus or a break, not paused */
  running(): boolean;
  /** default: `navigator.wakeLock` */
  source?: WakeLockSource | null;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

const KEY = 'studysprout:awake';

export function createKeepAwake({ running, source = (navigator as { wakeLock?: WakeLockSource }).wakeLock ?? null, storage }: KeepAwakeDeps): KeepAwake {
  let on = true;
  try {
    on = (storage ?? localStorage).getItem(KEY) !== 'off';
  } catch {
    // without storage the choice lasts as long as the page
  }
  let held: Sentinel | null = null;
  let asking = false;
  /** refused (a low battery, or no tap yet): asked again on the next tap or return, not every second */
  let refused = false;

  const wanted = (): boolean => on && running() && document.visibilityState === 'visible';

  function sync(): void {
    if (!source) return;
    if (!wanted()) {
      refused = false;
      const lock = held;
      held = null;
      void lock?.release().catch(() => undefined);
      return;
    }
    if (held || asking || refused) return;
    asking = true;
    source.request('screen').then(
      (lock) => {
        asking = false;
        held = lock;
        // the browser takes it back when the page is hidden
        lock.addEventListener('release', () => {
          if (held === lock) held = null;
        });
        sync();
      },
      () => {
        asking = false;
        refused = true;
      },
    );
  }
  const again = (): void => {
    refused = false;
    sync();
  };
  document.addEventListener('visibilitychange', again);
  document.addEventListener('click', again);

  return {
    supported: source !== null,
    on: () => on,
    set(next) {
      on = next;
      try {
        if (next) (storage ?? localStorage).removeItem(KEY);
        else (storage ?? localStorage).setItem(KEY, 'off');
      } catch {
        // see above
      }
      again();
    },
    sync,
    dispose() {
      on = false;
      sync();
      document.removeEventListener('visibilitychange', again);
      document.removeEventListener('click', again);
    },
  };
}
